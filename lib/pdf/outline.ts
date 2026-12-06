import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PDFPageInfo } from "@/types/pdf";

export const MAX_OUTLINE_DEPTH = 12;
const MAX_OUTLINE_NODES = 5000;

const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export interface PdfOutlineItem {
  id: string;
  title: string;
  bold: boolean;
  italic: boolean;
  /**
   * 0-based original PDF page index resolved from destination, or null if unresolved / external URL.
   */
  originalPageIndex: number | null;
  /**
   * Safe external URI (http, https, mailto only), or null.
   */
  url: string | null;
  isExternalUrl: boolean;
  /**
   * True when the bookmark carried an external URI with a disallowed scheme (e.g. javascript:).
   */
  unsafeExternalUrl: boolean;
  children: PdfOutlineItem[];
}

interface RawOutlineNode {
  title?: unknown;
  bold?: unknown;
  italic?: unknown;
  dest?: unknown;
  url?: unknown;
  unsafeUrl?: unknown;
  items?: unknown;
}

/**
 * Validates an external bookmark URL, allowing only http, https, and mailto schemes.
 */
export function sanitizeBookmarkUrl(
  url?: string | null,
  unsafeUrl?: string | null
): { safeUrl: string | null; isExternal: boolean; isUnsafe: boolean } {
  const candidate = typeof url === "string" ? url.trim() : "";
  const rawUnsafe = typeof unsafeUrl === "string" ? unsafeUrl.trim() : "";

  if (!candidate) {
    if (rawUnsafe) {
      return { safeUrl: null, isExternal: true, isUnsafe: true };
    }
    return { safeUrl: null, isExternal: false, isUnsafe: false };
  }

  try {
    const parsed = new URL(candidate);
    if (ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return { safeUrl: candidate, isExternal: true, isUnsafe: false };
    }
  } catch {
    // Disallow relative, malformed, or control-char obfuscated URLs
  }

  return { safeUrl: null, isExternal: true, isUnsafe: true };
}

/**
 * Maps an outline's 0-based original page index to the current position in `pages`
 * (which may have been reordered or had pages deleted). Returns null if deleted or unmapped.
 */
export function resolveOutlineTargetPageIndex(
  originalPageIndex: number | null,
  pages: PDFPageInfo[]
): number | null {
  if (originalPageIndex === null || !Number.isInteger(originalPageIndex) || originalPageIndex < 0) {
    return null;
  }
  const currentIdx = pages.findIndex(
    (p) => !p.isDeleted && p.sourceType !== "blank" && p.pageIndex === originalPageIndex
  );
  return currentIdx >= 0 ? currentIdx : null;
}

/**
 * Extracts a safe, depth-capped, cycle-guarded outline tree from a pdfjs document proxy.
 */
export async function extractPdfOutline(
  pdfDocProxy: PDFDocumentProxy | null
): Promise<PdfOutlineItem[]> {
  if (!pdfDocProxy || typeof pdfDocProxy.getOutline !== "function") {
    return [];
  }

  let rawOutline: unknown;
  try {
    rawOutline = await pdfDocProxy.getOutline();
  } catch {
    return [];
  }

  if (!Array.isArray(rawOutline) || rawOutline.length === 0) {
    return [];
  }

  const destCache = new Map<string, number | null>();
  const refCache = new WeakMap<object, number | null>();
  let nodeCounter = 0;

  async function resolveDestToPageIndex(dest: unknown): Promise<number | null> {
    if (!dest) return null;

    let destArray: unknown = dest;
    if (typeof dest === "string") {
      if (destCache.has(dest)) {
        return destCache.get(dest) ?? null;
      }
      if (typeof pdfDocProxy!.getDestination !== "function") {
        destCache.set(dest, null);
        return null;
      }
      try {
        destArray = await pdfDocProxy!.getDestination(dest);
      } catch {
        destCache.set(dest, null);
        return null;
      }
    }

    if (!Array.isArray(destArray) || destArray.length === 0) {
      if (typeof dest === "string") destCache.set(dest, null);
      return null;
    }

    const first = destArray[0];
    let resolved: number | null = null;

    if (typeof first === "number") {
      resolved = Number.isInteger(first) && first >= 0 ? first : null;
    } else if (first && typeof first === "object") {
      if (refCache.has(first)) {
        resolved = refCache.get(first) ?? null;
      } else if (typeof pdfDocProxy!.getPageIndex === "function") {
        try {
          const idx = await pdfDocProxy!.getPageIndex(
            first as Parameters<PDFDocumentProxy["getPageIndex"]>[0]
          );
          resolved = typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
        } catch {
          resolved = null;
        }
        refCache.set(first, resolved);
      }
    }

    if (typeof dest === "string") {
      destCache.set(dest, resolved);
    }
    return resolved;
  }

  async function walkNodes(
    nodes: unknown[],
    depth: number,
    ancestors: Set<object>
  ): Promise<PdfOutlineItem[]> {
    if (depth > MAX_OUTLINE_DEPTH || nodeCounter >= MAX_OUTLINE_NODES) {
      return [];
    }

    const result: PdfOutlineItem[] = [];

    for (let i = 0; i < nodes.length; i++) {
      if (nodeCounter >= MAX_OUTLINE_NODES) break;

      const raw = nodes[i];
      if (!raw || typeof raw !== "object") continue;
      if (ancestors.has(raw)) continue; // Break cycles

      nodeCounter += 1;
      const item = raw as RawOutlineNode;
      const id = `outline-${nodeCounter}-${depth}-${i}`;
      const titleText =
        typeof item.title === "string" && item.title.trim().length > 0
          ? item.title.trim()
          : "(Untitled Bookmark)";

      const { safeUrl, isExternal, isUnsafe } = sanitizeBookmarkUrl(
        typeof item.url === "string" ? item.url : null,
        typeof item.unsafeUrl === "string" ? item.unsafeUrl : null
      );

      const originalPageIndex = safeUrl
        ? null
        : await resolveDestToPageIndex(item.dest);

      ancestors.add(raw);
      let children: PdfOutlineItem[] = [];
      if (depth < MAX_OUTLINE_DEPTH && Array.isArray(item.items) && item.items.length > 0) {
        children = await walkNodes(item.items, depth + 1, ancestors);
      }
      ancestors.delete(raw);

      result.push({
        id,
        title: titleText,
        bold: Boolean(item.bold),
        italic: Boolean(item.italic),
        originalPageIndex,
        url: safeUrl,
        isExternalUrl: isExternal,
        unsafeExternalUrl: isUnsafe,
        children,
      });
    }

    return result;
  }

  return walkNodes(rawOutline, 1, new Set<object>());
}
