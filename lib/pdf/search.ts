import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Rect } from "@/lib/pdf/annotations";
import { extractPageText } from "@/lib/pdf/text-extraction";
import type {
  ExistingTextEdit,
  PDFPageInfo,
  PDFTextBlock,
} from "@/types/pdf";

export interface SearchDocumentOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  signal?: AbortSignal;
  /** Optional current document page sequence (respects reordering & deletions). */
  pagesOrder?: PDFPageInfo[];
}

export interface PdfSearchMatch {
  id: string;
  /** 0-based index in the current document sequence (or original pageIndex if pagesOrder not given). */
  viewPageIndex: number;
  /** 0-based original PDF page index matching `textEdits`. */
  pageIndex: number;
  /** 1-based page number displayed to user. */
  pageNumber: number;
  blockId: string;
  rect: Rect;
  text: string;
  context: string;
  matchIndex: number;
}

export interface PdfSearchResult {
  matches: PdfSearchMatch[];
  matchesByPage: Map<number, PdfSearchMatch[]>;
  totalCount: number;
  aborted: boolean;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegex(
  query: string,
  caseSensitive: boolean,
  wholeWord: boolean
): RegExp {
  const escaped = escapeRegExp(query);
  const pattern = wholeWord
    ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`
    : escaped;
  const flags = caseSensitive ? "gu" : "giu";
  return new RegExp(pattern, flags);
}

/**
 * Maps a character slice `[startOffset, endOffset)` within a `PDFTextBlock` onto
 * a tight PDF-space bounding rectangle across multi-item runs or edited text.
 */
function computeMatchRectInBlock(
  block: PDFTextBlock,
  edit: ExistingTextEdit | undefined,
  startOffset: number,
  endOffset: number
): Rect {
  const baseBounds = edit ? edit.currentBounds : block.bounds;
  const deltaX = edit ? edit.deltaX : 0;
  const deltaY = edit ? edit.deltaY : 0;
  const isTextUnchanged = !edit || edit.currentText === block.text;

  if (isTextUnchanged && block.items.length > 0) {
    // Reconstruct character ranges for each item identically to buildBlockFromItems
    let cursor = 0;
    let combined = "";
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxTop = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < block.items.length; i++) {
      const item = block.items[i];
      if (i > 0) {
        const prev = block.items[i - 1];
        const prevEnd = prev.bounds.x + prev.bounds.width;
        const gap = item.bounds.x - prevEnd;
        const needsSpace =
          gap > Math.max(2, prev.style.fontSize * 0.2) &&
          !combined.endsWith(" ") &&
          !item.text.startsWith(" ");
        if (needsSpace) {
          combined += " ";
          cursor += 1;
        }
      }

      const itemStart = cursor;
      const itemLen = item.text.length;
      const itemEnd = itemStart + itemLen;
      combined += item.text;
      cursor = itemEnd;

      const overlapStart = Math.max(startOffset, itemStart);
      const overlapEnd = Math.min(endOffset, itemEnd);
      if (overlapStart < overlapEnd && itemLen > 0) {
        const startRatio = (overlapStart - itemStart) / itemLen;
        const endRatio = (overlapEnd - itemStart) / itemLen;
        const itemX = item.bounds.x + deltaX;
        const itemY = item.bounds.y + deltaY;
        const itemW = Math.max(1, item.bounds.width);
        const itemH = Math.max(1, item.bounds.height);

        const sliceLeft = itemX + startRatio * itemW;
        const sliceRight = itemX + endRatio * itemW;
        minX = Math.min(minX, sliceLeft);
        maxX = Math.max(maxX, sliceRight);
        minY = Math.min(minY, itemY);
        maxTop = Math.max(maxTop, itemY + itemH);
      }
    }

    if (Number.isFinite(minX) && maxX > minX) {
      return {
        x: minX,
        y: minY,
        width: Math.max(2, maxX - minX),
        height: Math.max(2, maxTop - minY),
      };
    }
  }

  // Fallback / edited text: interpolate proportionally across block bounds
  const totalText = edit ? edit.currentText : block.text;
  const totalLen = Math.max(1, totalText.length);
  const startRatio = Math.max(0, Math.min(1, startOffset / totalLen));
  const endRatio = Math.max(startRatio, Math.min(1, endOffset / totalLen));

  return {
    x: baseBounds.x + startRatio * baseBounds.width,
    y: baseBounds.y,
    width: Math.max(4, (endRatio - startRatio) * baseBounds.width),
    height: Math.max(4, baseBounds.height),
  };
}

function buildContextSnippet(text: string, start: number, end: number): string {
  const snippetStart = Math.max(0, start - 24);
  const snippetEnd = Math.min(text.length, end + 24);
  const prefix = snippetStart > 0 ? "…" : "";
  const suffix = snippetEnd < text.length ? "…" : "";
  return `${prefix}${text.slice(snippetStart, snippetEnd)}${suffix}`;
}

/**
 * Searches all pages in `pdfDocProxy` lazily, respecting `textEdits` (deleted/edited
 * text blocks), regex-literal escaping, case/whole-word options, cooperative yielding
 * every ~10 pages, and AbortSignal cancellation.
 */
export async function searchDocumentText(
  pdfDocProxy: PDFDocumentProxy | null,
  query: string,
  textEdits: ExistingTextEdit[] = [],
  options: SearchDocumentOptions = {}
): Promise<PdfSearchResult> {
  const matches: PdfSearchMatch[] = [];
  const matchesByPage = new Map<number, PdfSearchMatch[]>();

  if (!pdfDocProxy || !query || query.length === 0) {
    return { matches, matchesByPage, totalCount: 0, aborted: false };
  }

  const {
    caseSensitive = false,
    wholeWord = false,
    signal,
    pagesOrder,
  } = options;

  if (signal?.aborted) {
    return { matches, matchesByPage, totalCount: 0, aborted: true };
  }

  const editsByUidAndBlock = new Map<string, ExistingTextEdit>();
  const editsByPageAndBlock = new Map<string, ExistingTextEdit>();
  for (const edit of textEdits) {
    if (edit.pageUid) {
      editsByUidAndBlock.set(`${edit.pageUid}:${edit.blockId}`, edit);
    } else {
      editsByPageAndBlock.set(`${edit.pageIndex}:${edit.blockId}`, edit);
    }
  }

  const targetPages: Array<{
    viewIndex: number;
    pageIndex: number;
    pageNumber: number;
    uid?: string;
    isBlank: boolean;
  }> = pagesOrder
    ? pagesOrder
        .filter((p) => !p.isDeleted)
        .map((p, viewIdx) => ({
          viewIndex: viewIdx,
          pageIndex: p.pageIndex,
          pageNumber: viewIdx + 1,
          uid: p.uid,
          isBlank: p.sourceType === "blank" || p.pageIndex < 0,
        }))
    : Array.from({ length: pdfDocProxy.numPages }, (_, idx) => ({
        viewIndex: idx,
        pageIndex: idx,
        pageNumber: idx + 1,
        uid: undefined,
        isBlank: false,
      }));

  const regex = buildSearchRegex(query, caseSensitive, wholeWord);

  for (let i = 0; i < targetPages.length; i++) {
    if (signal?.aborted) {
      return { matches, matchesByPage, totalCount: matches.length, aborted: true };
    }

    // Yield periodically so large (e.g. 300+ page) searches keep UI responsive
    if (i > 0 && i % 10 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (signal?.aborted) {
        return {
          matches,
          matchesByPage,
          totalCount: matches.length,
          aborted: true,
        };
      }
    }

    const target = targetPages[i];
    if (target.isBlank || target.pageIndex < 0) {
      continue;
    }

    const pageProxy = await pdfDocProxy.getPage(target.pageIndex + 1);
    let pageMatches: PdfSearchMatch[] = [];

    try {
      const extracted = await extractPageText(pageProxy, target.pageIndex);
      if (signal?.aborted) {
        return {
          matches,
          matchesByPage,
          totalCount: matches.length,
          aborted: true,
        };
      }

      for (const block of extracted.blocks) {
        const edit =
          (target.uid
            ? editsByUidAndBlock.get(`${target.uid}:${block.id}`)
            : undefined) ??
          editsByPageAndBlock.get(`${target.pageIndex}:${block.id}`);
        if (edit?.isDeleted) {
          continue;
        }

        const effectiveText = edit ? edit.currentText : block.text;
        if (!effectiveText) continue;

        regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(effectiveText)) !== null) {
          if (m[0].length === 0) {
            regex.lastIndex += 1;
            continue;
          }

          const startOffset = m.index;
          const endOffset = startOffset + m[0].length;
          const rect = computeMatchRectInBlock(
            block,
            edit,
            startOffset,
            endOffset
          );

          const matchIdx = matches.length;
          const entry: PdfSearchMatch = {
            id: `search-${target.pageIndex}-${block.id}-${startOffset}-${matchIdx}`,
            viewPageIndex: target.viewIndex,
            pageIndex: target.pageIndex,
            pageNumber: target.pageNumber,
            blockId: block.id,
            rect,
            text: m[0],
            context: buildContextSnippet(effectiveText, startOffset, endOffset),
            matchIndex: matchIdx,
          };

          matches.push(entry);
          pageMatches.push(entry);
        }
      }
    } finally {
      pageProxy.cleanup();
    }

    if (pageMatches.length > 0) {
      const prev = matchesByPage.get(target.pageIndex);
      matchesByPage.set(
        target.pageIndex,
        prev ? [...prev, ...pageMatches] : pageMatches
      );
      pageMatches = [];
    }
  }

  return {
    matches,
    matchesByPage,
    totalCount: matches.length,
    aborted: false,
  };
}
