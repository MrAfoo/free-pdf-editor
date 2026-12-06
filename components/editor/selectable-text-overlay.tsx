"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import type {
  ExistingTextEdit,
  PageDimensions,
  PageRotation,
  PageSourceType,
  PDFTextBlock,
} from "@/types/pdf";
import { hasStyleChanges } from "@/lib/pdf/editing-engine";
import { matchesPageKey } from "@/lib/pdf/page-operations";
import { copyTextToClipboard } from "@/lib/pdf/clipboard";

export interface SelectableTextOverlayProps {
  active: boolean;
  pageUid?: string;
  pageSourceType?: PageSourceType;
  pageIndex: number;
  dimensions: PageDimensions;
  rotation: PageRotation;
  zoom: number;
  blocks: PDFTextBlock[];
  textEdits?: ExistingTextEdit[];
  viewportTransform?: number[] | null;
}

export interface TextMeasureContextLike {
  font: string;
  measureText: (text: string) => { width: number };
}

export interface PositionedSelectableSpan {
  key: string;
  blockId: string;
  text: string;
  left: number;
  top: number;
  fontSize: number;
  angleDeg: number;
  scaleX: number;
  fontFamily: string;
}

let cachedMeasureContext: TextMeasureContextLike | null | undefined;

function getBrowserMeasureContext(): TextMeasureContextLike | null {
  if (cachedMeasureContext !== undefined) {
    return cachedMeasureContext;
  }
  if (typeof document === "undefined") {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    cachedMeasureContext = ctx ?? null;
  } catch {
    cachedMeasureContext = null;
  }
  return cachedMeasureContext;
}

/**
 * Computes per-span horizontal CSS scaleX using offscreen canvas measureText so
 * selectable spans match custom/embedded PDF glyph advance widths accurately.
 */
export function computeSpanScaleX(
  text: string,
  fontSize: number,
  fontFamily: string,
  targetWidthPx: number | undefined,
  measureCtx?: TextMeasureContextLike | null
): number {
  if (!text.trim() || !targetWidthPx || targetWidthPx <= 0 || fontSize <= 0) {
    return 1;
  }
  const ctx = measureCtx === undefined ? getBrowserMeasureContext() : measureCtx;
  if (!ctx) return 1;

  try {
    ctx.font = `${fontSize}px ${fontFamily || "sans-serif"}`;
    const measured = ctx.measureText(text).width;
    if (!Number.isFinite(measured) || measured <= 0) return 1;
    const ratio = targetWidthPx / measured;
    const clamped = Math.max(0.5, Math.min(2.0, ratio));
    return Math.abs(clamped - 1) < 0.01 ? 1 : Number(clamped.toFixed(4));
  } catch {
    return 1;
  }
}

export function formatSpanTransform(angleDeg: number, scaleX: number): string | undefined {
  const parts: string[] = [];
  if (Math.abs(angleDeg) > 0.01) {
    parts.push(`rotate(${angleDeg}deg)`);
  }
  if (Math.abs(scaleX - 1) >= 0.01) {
    parts.push(`scaleX(${scaleX})`);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Computes the standard 6-element PDF.js viewport affine transform [a, b, c, d, e, f]
 * mapping PDF user-space points (bottom-left origin) into CSS viewport pixels (top-left origin).
 */
export function computeViewportTransform(
  pdfWidth: number,
  pdfHeight: number,
  zoom: number,
  rotation: PageRotation
): [number, number, number, number, number, number] {
  const s = zoom || 1;
  switch (rotation) {
    case 90:
      return [0, s, s, 0, 0, 0];
    case 180:
      return [-s, 0, 0, s, pdfWidth * s, 0];
    case 270:
      return [0, -s, -s, 0, pdfHeight * s, pdfWidth * s];
    case 0:
    default:
      return [s, 0, 0, -s, 0, pdfHeight * s];
  }
}

/**
 * Composes two 2D affine matrices [a, b, c, d, e, f] (same convention as pdfjs Util.transform).
 */
export function multiplyAffineMatrices(
  m1: readonly number[],
  m2: readonly number[]
): [number, number, number, number, number, number] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function positionSpanFromMatrix(
  vt: readonly number[],
  itemTransform: readonly number[],
  fallbackFontSize: number,
  zoom: number,
  ascentRatio?: number
): Pick<PositionedSelectableSpan, "left" | "top" | "fontSize" | "angleDeg"> {
  const tx = multiplyAffineMatrices(vt, itemTransform);
  const rawFontHeight = Math.hypot(tx[2], tx[3]);
  const fontSize = Math.max(4, rawFontHeight || fallbackFontSize * (zoom || 1));
  const resolvedAscent =
    typeof ascentRatio === "number" && ascentRatio > 0 && ascentRatio <= 1.2
      ? ascentRatio
      : 0.85;
  const ascentPx = fontSize * resolvedAscent;
  const angleRad = Math.atan2(tx[1], tx[0]);
  const angleDeg = Number(((angleRad * 180) / Math.PI).toFixed(3));

  return {
    left: Number((tx[4] + ascentPx * Math.sin(angleRad)).toFixed(2)),
    top: Number((tx[5] - ascentPx * Math.cos(angleRad)).toFixed(2)),
    fontSize: Number(fontSize.toFixed(2)),
    angleDeg,
  };
}

/**
 * Builds positioned selectable text spans grouped per line block using viewport.transform math
 * so native text drag-selection aligns accurately across any zoom and 0/90/180/270 rotation.
 */
export function buildSelectableLines(
  blocks: PDFTextBlock[],
  pageIndex: number,
  dimensions: PageDimensions,
  rotation: PageRotation,
  zoom: number,
  textEdits: ExistingTextEdit[] = [],
  viewportTransform?: number[] | null,
  measureCtx?: TextMeasureContextLike | null,
  pageUid?: string,
  pageSourceType?: PageSourceType
): Array<{ blockId: string; spans: PositionedSelectableSpan[] }> {
  const vt =
    viewportTransform && viewportTransform.length >= 6
      ? viewportTransform
      : computeViewportTransform(dimensions.width, dimensions.height, zoom, rotation);

  const editsByBlockId = new Map<string, ExistingTextEdit>();
  for (const edit of textEdits) {
    if (
      matchesPageKey(edit, {
        uid: pageUid,
        pageIndex,
        sourceType: pageSourceType,
      })
    ) {
      editsByBlockId.set(edit.blockId, edit);
    }
  }

  const lines: Array<{ blockId: string; spans: PositionedSelectableSpan[] }> = [];

  for (const block of blocks) {
    const edit = editsByBlockId.get(block.id);
    if (edit?.isDeleted) {
      continue;
    }

    const isEdited = Boolean(
      edit &&
        (edit.currentText !== block.text ||
          Math.abs(edit.deltaX) > 0.1 ||
          Math.abs(edit.deltaY) > 0.1 ||
          hasStyleChanges(edit.style, block.style.fontSize))
    );

    if (isEdited || block.items.length === 0) {
      const displayText = edit ? edit.currentText : block.text;
      if (!displayText) continue;

      const fs = edit?.style?.fontSize ?? block.style.fontSize ?? 12;
      const dx = edit ? edit.deltaX : 0;
      const dy = edit ? edit.deltaY : 0;
      const baseX = block.bounds.x + dx;
      const baseY = block.bounds.y + dy + fs * 0.2;
      const pos = positionSpanFromMatrix(
        vt,
        [fs, 0, 0, fs, baseX, baseY],
        fs,
        zoom,
        block.style.ascent
      );

      const fontFamily = edit?.style?.fontFamily || block.style.fontFamily || "sans-serif";
      const targetWidthPx = !isEdited
        ? (block.bounds.width || 0) * (zoom || 1)
        : undefined;
      const scaleX = computeSpanScaleX(
        displayText,
        pos.fontSize,
        fontFamily,
        targetWidthPx,
        measureCtx
      );

      lines.push({
        blockId: block.id,
        spans: [
          {
            key: `${block.id}-line`,
            blockId: block.id,
            text: displayText,
            fontFamily,
            scaleX,
            ...pos,
          },
        ],
      });
      continue;
    }

    const spans: PositionedSelectableSpan[] = [];
    for (let i = 0; i < block.items.length; i++) {
      const item = block.items[i];
      if (!item.text) continue;

      const matrix =
        item.transform && item.transform.length >= 6
          ? item.transform
          : [
              item.style.fontSize || 12,
              0,
              0,
              item.style.fontSize || 12,
              item.bounds.x,
              item.bounds.y + (item.style.fontSize || 12) * 0.2,
            ];

      const pos = positionSpanFromMatrix(
        vt,
        matrix,
        item.style.fontSize || 12,
        zoom,
        item.style.ascent
      );

      const fontFamily = item.style.fontFamily || "sans-serif";
      const targetWidthPx = (item.width || item.bounds.width || 0) * (zoom || 1);
      const scaleX = computeSpanScaleX(
        item.text,
        pos.fontSize,
        fontFamily,
        targetWidthPx,
        measureCtx
      );

      spans.push({
        key: `${block.id}-${item.id || i}`,
        blockId: block.id,
        text: item.text,
        fontFamily,
        scaleX,
        ...pos,
      });
    }

    if (spans.length > 0) {
      lines.push({ blockId: block.id, spans });
    }
  }

  return lines;
}

export function SelectableTextOverlay({
  active,
  pageUid,
  pageSourceType,
  pageIndex,
  dimensions,
  rotation,
  zoom,
  blocks,
  textEdits = [],
  viewportTransform,
}: SelectableTextOverlayProps) {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const [selectionInfo, setSelectionInfo] = React.useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [prevActive, setPrevActive] = React.useState(active);
  const copiedTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  if (prevActive !== active) {
    setPrevActive(active);
    if (!active) {
      setSelectionInfo(null);
      setCopied(false);
    }
  }

  const lines = React.useMemo(
    () =>
      active
        ? buildSelectableLines(
            blocks,
            pageIndex,
            dimensions,
            rotation,
            zoom,
            textEdits,
            viewportTransform,
            undefined,
            pageUid,
            pageSourceType
          )
        : [],
    [
      active,
      blocks,
      pageIndex,
      dimensions,
      rotation,
      zoom,
      textEdits,
      viewportTransform,
      pageUid,
      pageSourceType,
    ]
  );

  const readSelectionState = React.useCallback(() => {
    const overlay = overlayRef.current;
    if (!active || !overlay || typeof window === "undefined") {
      setSelectionInfo(null);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionInfo(null);
      return;
    }

    const selectedText = sel.toString();
    if (!selectedText) {
      setSelectionInfo(null);
      return;
    }

    const anchorInside = sel.anchorNode ? overlay.contains(sel.anchorNode) : false;
    const focusInside = sel.focusNode ? overlay.contains(sel.focusNode) : false;
    const rangeContains =
      typeof sel.containsNode === "function" ? sel.containsNode(overlay, true) : false;

    if (!anchorInside && !focusInside && !rangeContains) {
      setSelectionInfo(null);
      return;
    }

    let top = 12;
    let left = 12;
    try {
      const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
      const overlayRect = overlay.getBoundingClientRect();
      if ((rangeRect.width > 0 || rangeRect.height > 0) && overlayRect.width > 0) {
        left = Math.max(
          8,
          Math.min(
            overlayRect.width - 80,
            rangeRect.left - overlayRect.left + rangeRect.width / 2 - 36
          )
        );
        top = Math.max(8, rangeRect.top - overlayRect.top - 36);
      }
    } catch {
      // Safe fallback coordinates when DOM range geometry is unavailable
    }

    setSelectionInfo({ text: selectedText, top, left });
  }, [active]);

  React.useEffect(() => {
    if (!active) {
      return;
    }

    const handleSelectionChange = () => {
      readSelectionState();
    };

    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [active, readSelectionState]);

  React.useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  if (!active) {
    return null;
  }

  const handleCopySelection = async () => {
    if (!selectionInfo?.text) return;
    const ok = await copyTextToClipboard(selectionInfo.text);
    if (ok) {
      setCopied(true);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 1500);
    }
  };

  return (
    <div
      ref={overlayRef}
      data-testid="selectable-text-overlay"
      aria-label={`Selectable Text Page ${pageIndex + 1}`}
      onMouseUp={readSelectionState}
      onKeyUp={readSelectionState}
      className="absolute inset-0 z-20 overflow-hidden select-text cursor-text"
    >
      {lines.map((line) => (
        <React.Fragment key={line.blockId}>
          {line.spans.map((span) => (
            <span
              key={span.key}
              data-testid={`selectable-span-${span.blockId}`}
              style={{
                position: "absolute",
                left: `${span.left}px`,
                top: `${span.top}px`,
                fontSize: `${span.fontSize}px`,
                lineHeight: 1,
                fontFamily: span.fontFamily,
                whiteSpace: "pre",
                color: "transparent",
                transformOrigin: "0% 0%",
                transform: formatSpanTransform(span.angleDeg, span.scaleX),
                userSelect: "text",
                WebkitUserSelect: "text",
              }}
              className="selection:bg-blue-500/35 selection:text-transparent"
            >
              {span.text}
            </span>
          ))}
          {"\n"}
        </React.Fragment>
      ))}

      {selectionInfo && (
        <button
          type="button"
          aria-label="Copy selected text"
          onMouseDown={(e) => {
            // Preserve current browser text selection until click fires
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onClick={handleCopySelection}
          style={{
            top: `${selectionInfo.top}px`,
            left: `${selectionInfo.left}px`,
          }}
          className="absolute z-30 inline-flex items-center gap-1 px-2.5 py-1 rounded-md shadow-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 text-xs font-medium hover:opacity-95 transition-opacity cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400 dark:text-emerald-600" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
