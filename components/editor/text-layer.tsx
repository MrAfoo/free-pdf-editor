"use client";

import * as React from "react";
import { Edit3, Palette, Trash2 } from "lucide-react";
import {
  EditorTool,
  ExistingTextEdit,
  PageDimensions,
  PageRotation,
  PageSourceType,
  PDFTextBlock,
} from "@/types/pdf";
import { matchesPageKey } from "@/lib/pdf/page-operations";
import {
  pdfRectToScreenRect,
  screenToPdfCoordinates,
  CoordinateTransformOptions,
} from "@/lib/pdf/annotations";
import {
  hasStyleChanges,
  type EditingCapability,
} from "@/lib/pdf/editing-engine";

export interface TextLayerProps {
  pageUid?: string;
  pageSourceType?: PageSourceType;
  pageIndex: number;
  rotation: PageRotation;
  dimensions: PageDimensions;
  zoom: number;
  activeTool: EditorTool;
  blocks: PDFTextBlock[];
  selectedBlockId: string | null;
  onSelectBlock: (block: PDFTextBlock | null) => void;
  textEdits?: ExistingTextEdit[];
  capabilitiesByBlockId?: Record<string, EditingCapability>;
  onMoveTextBlock?: (block: PDFTextBlock, deltaX: number, deltaY: number) => void;
  onDeleteTextBlock?: (block: PDFTextBlock) => void;
  onRequestEditBlock?: (block: PDFTextBlock) => void;
  onRequestStyleBlock?: (block: PDFTextBlock) => void;
}

interface DragSession {
  block: PDFTextBlock;
  startClientX: number;
  startClientY: number;
  hasDragged: boolean;
}

/**
 * Interactive TextLayer for Phase 7.1 & 7.2.
 * Renders selectable and draggable bounding outlines over existing PDF text blocks,
 * synchronized with canvas zoom and page rotation.
 */
export function TextLayer({
  pageUid,
  pageSourceType,
  pageIndex,
  rotation,
  dimensions,
  zoom,
  activeTool,
  blocks,
  selectedBlockId,
  onSelectBlock,
  textEdits = [],
  capabilitiesByBlockId,
  onMoveTextBlock,
  onDeleteTextBlock,
  onRequestEditBlock,
  onRequestStyleBlock,
}: TextLayerProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const dragSessionRef = React.useRef<DragSession | null>(null);
  const suppressNextClickRef = React.useRef<boolean>(false);
  const [draggingBlockId, setDraggingBlockId] = React.useState<string | null>(null);
  const [draggingOffset, setDraggingOffset] = React.useState<{
    blockId: string;
    dx: number;
    dy: number;
  } | null>(null);

  const transformOpts: CoordinateTransformOptions = React.useMemo(
    () => ({
      width: dimensions.width,
      height: dimensions.height,
      zoom,
      rotation,
    }),
    [dimensions.width, dimensions.height, zoom, rotation]
  );

  // Build quick lookup of pending edits for this page instance
  const editsByBlockId = React.useMemo(() => {
    const map = new Map<string, ExistingTextEdit>();
    for (const edit of textEdits) {
      if (
        matchesPageKey(edit, {
          uid: pageUid,
          pageIndex,
          sourceType: pageSourceType,
        })
      ) {
        map.set(edit.blockId, edit);
      }
    }
    return map;
  }, [textEdits, pageUid, pageIndex, pageSourceType]);

  // Keyboard shortcuts: Escape to deselect, Delete/Backspace to remove selected editable block
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedBlockId) return;

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === "Escape") {
        onSelectBlock(null);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        onDeleteTextBlock
      ) {
        const activeBlock = blocks.find((b) => b.id === selectedBlockId);
        if (!activeBlock) return;
        const cap = capabilitiesByBlockId?.[activeBlock.id];
        if (cap && !cap.canDelete) return;

        e.preventDefault();
        onDeleteTextBlock(activeBlock);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedBlockId,
    onSelectBlock,
    onDeleteTextBlock,
    blocks,
    capabilitiesByBlockId,
  ]);

  // Global pointer listeners during active text-block drag
  React.useEffect(() => {
    const handleWindowMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = ev.clientX - session.startClientX;
      const dy = ev.clientY - session.startClientY;

      if (!session.hasDragged && Math.hypot(dx, dy) > 4) {
        session.hasDragged = true;
      }

      if (session.hasDragged) {
        setDraggingOffset({ blockId: session.block.id, dx, dy });
      }
    };

    const handleWindowUp = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = ev.clientX - session.startClientX;
      const dy = ev.clientY - session.startClientY;
      const didDrag = session.hasDragged;
      dragSessionRef.current = null;
      setDraggingBlockId(null);
      setDraggingOffset(null);

      if (didDrag && onMoveTextBlock) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);

        const originPdf = screenToPdfCoordinates({ x: 0, y: 0 }, transformOpts);
        const targetPdf = screenToPdfCoordinates(
          { x: dx, y: dy },
          transformOpts
        );
        const deltaPdfX = targetPdf.x - originPdf.x;
        const deltaPdfY = targetPdf.y - originPdf.y;

        if (Math.abs(deltaPdfX) > 0.1 || Math.abs(deltaPdfY) > 0.1) {
          onSelectBlock(session.block);
          onMoveTextBlock(session.block, deltaPdfX, deltaPdfY);
        }
      }
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", handleWindowUp);

    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", handleWindowUp);
    };
  }, [onMoveTextBlock, onSelectBlock, transformOpts]);

  // If active tool is not 'select', disable text interaction completely so
  // drawing, panning, or annotation placement are not intercepted.
  const isSelectMode = activeTool === "select";

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={`Existing Text Layer Page ${pageIndex + 1}`}
      className="absolute inset-0 z-10 overflow-hidden pointer-events-none select-none"
    >
      {blocks.map((block) => {
        const edit = editsByBlockId.get(block.id);
        if (edit?.isDeleted) {
          return null;
        }

        const isSelected = selectedBlockId === block.id;
        const cap = capabilitiesByBlockId?.[block.id];
        // Require the block to be selected before drag-moving so initial click/swipe
        // selects cleanly instead of accidentally offsetting lines.
        const canDragMove =
          isSelectMode &&
          isSelected &&
          Boolean(onMoveTextBlock) &&
          (cap ? cap.canMove : true);

        const displayText = edit ? edit.currentText : block.text;
        const effectiveFontSize = edit?.style?.fontSize ?? block.style.fontSize;
        const fontSizeScale =
          block.style.fontSize > 0
            ? effectiveFontSize / block.style.fontSize
            : 1;

        const baseScaledWidth =
          edit &&
          edit.currentText !== block.text &&
          block.text.length > 0
            ? Math.max(
                16,
                block.bounds.width *
                  (Math.max(1, edit.currentText.length) / block.text.length)
              )
            : block.bounds.width;

        const effectiveBounds = edit
          ? {
              x: block.bounds.x + edit.deltaX,
              y: block.bounds.y + edit.deltaY,
              width: Math.max(12, baseScaledWidth * fontSizeScale),
              height: Math.max(8, block.bounds.height * fontSizeScale),
            }
          : block.bounds;

        const screenRect = pdfRectToScreenRect(effectiveBounds, transformOpts);

        // Guard against zero-dimension boxes
        if (screenRect.width <= 0 || screenRect.height <= 0) {
          return null;
        }

        const isDraggingThis = draggingOffset?.blockId === block.id;
        const dragDx = isDraggingThis ? draggingOffset.dx : 0;
        const dragDy = isDraggingThis ? draggingOffset.dy : 0;

        const isStyled = Boolean(
          edit && !edit.isDeleted && hasStyleChanges(edit.style, block.style.fontSize)
        );
        const isModified = Boolean(
          edit &&
            !edit.isDeleted &&
            (edit.currentText !== block.text ||
              Math.abs(edit.deltaX) > 0.1 ||
              Math.abs(edit.deltaY) > 0.1 ||
              isStyled)
        );

        return (
          <div
            key={block.id}
            data-testid={`text-block-${block.id}`}
            role="button"
            tabIndex={isSelectMode ? 0 : -1}
            aria-label={`Select text: "${displayText}"`}
            aria-pressed={isSelected}
            onPointerDown={(e) => {
              if (!canDragMove || e.button !== 0) return;
              e.stopPropagation();
              dragSessionRef.current = {
                block,
                startClientX: e.clientX,
                startClientY: e.clientY,
                hasDragged: false,
              };
              setDraggingBlockId(block.id);
            }}
            onClick={(e) => {
              if (!isSelectMode) return;
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                return;
              }
              e.stopPropagation();
              onSelectBlock(isSelected ? null : block);
            }}
            onDoubleClick={(e) => {
              if (!isSelectMode) return;
              e.stopPropagation();
              onSelectBlock(block);
              onRequestEditBlock?.(block);
            }}
            onKeyDown={(e) => {
              if (!isSelectMode || e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onSelectBlock(isSelected ? null : block);
              }
            }}
            style={{
              left: `${screenRect.x + dragDx}px`,
              top: `${screenRect.y + dragDy}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
              pointerEvents: isSelectMode ? "auto" : "none",
              touchAction: draggingBlockId === block.id ? "none" : undefined,
            }}
            title={
              isSelectMode
                ? `Click to select${onMoveTextBlock ? " or drag to move" : ""}: "${displayText.slice(0, 40)}${
                    displayText.length > 40 ? "..." : ""
                  }"`
                : undefined
            }
            className={`absolute group transition-colors duration-100 ${
              isSelectMode
                ? isSelected && canDragMove
                  ? "cursor-move"
                  : "cursor-pointer"
                : "pointer-events-none"
            } ${
              isSelected
                ? "border-2 border-blue-600 bg-blue-500/15 shadow-sm ring-2 ring-blue-400/40 rounded-xs z-20"
                : isModified
                ? "border border-emerald-500/60 bg-emerald-500/5 hover:border-blue-500 hover:bg-blue-500/10 rounded-xs z-10"
                : "border border-transparent hover:border-blue-400/80 hover:bg-blue-500/10 rounded-xs z-10"
            }`}
          >
            {/* Corner resize/selection indicators when selected */}
            {isSelected && (
              <>
                <span className="absolute -top-1 -left-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -top-1 -right-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -bottom-1 -left-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -bottom-1 -right-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />

                {/* Interactive quick-action pill positioned safely inside canvas viewport */}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className={`absolute left-0 ${
                    screenRect.y < 36 ? "top-full mt-1.5" : "-top-8"
                  } z-30 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-medium shadow-md whitespace-nowrap pointer-events-auto`}
                >
                  <span>Text: {effectiveFontSize}pt</span>
                  {isModified && (
                    <span className="px-1 rounded-xs bg-emerald-500 text-[9px] font-semibold">
                      {isStyled && edit?.currentText === block.text ? "Styled" : "Edited"}
                    </span>
                  )}
                  {onRequestEditBlock && (!cap || cap.canEditText || cap.canStyle) && (
                    <button
                      type="button"
                      aria-label="Quick edit selected text"
                      title="Edit text (or double-click)"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestEditBlock(block);
                      }}
                      className="ml-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                    >
                      <Edit3 className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                  {onRequestStyleBlock && (!cap || cap.canStyle) && (
                    <button
                      type="button"
                      aria-label="Quick style selected text"
                      title="Change font, size, or color"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestStyleBlock(block);
                      }}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                    >
                      <Palette className="w-2.5 h-2.5" />
                      <span>Font</span>
                    </button>
                  )}
                  {onDeleteTextBlock && (!cap || cap.canDelete) && (
                    <button
                      type="button"
                      aria-label="Quick delete selected text"
                      title="Delete text block (Del)"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteTextBlock(block);
                      }}
                      className="inline-flex items-center justify-center p-0.5 rounded-sm bg-red-600/90 hover:bg-red-700 text-white transition-colors"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
