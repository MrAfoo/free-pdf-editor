import { PDFPageInfo, PageRotation } from "@/types/pdf";

/**
 * Normalizes rotation degrees to 0, 90, 180, or 270.
 */
export function normalizeRotation(degrees: number): PageRotation {
  const mod = ((degrees % 360) + 360) % 360;
  if (mod === 90) return 90;
  if (mod === 180) return 180;
  if (mod === 270) return 270;
  return 0;
}

/**
 * Rotates a specific page by a given delta angle (e.g. +90 or -90).
 */
export function rotatePage(
  pages: PDFPageInfo[],
  targetIndex: number,
  delta: 90 | -90 | 180 | 270
): PDFPageInfo[] {
  return pages.map((page, index) => {
    if (index !== targetIndex) return page;
    const newRotation = normalizeRotation(page.rotation + delta);
    return {
      ...page,
      rotation: newRotation,
    };
  });
}

/**
 * Reorders a page from one index to another in the pages list.
 */
export function reorderPages(
  pages: PDFPageInfo[],
  fromIndex: number,
  toIndex: number
): PDFPageInfo[] {
  if (
    fromIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex < 0 ||
    toIndex >= pages.length ||
    fromIndex === toIndex
  ) {
    return pages;
  }

  const result = [...pages];
  const [movedItem] = result.splice(fromIndex, 1);
  result.splice(toIndex, 0, movedItem);

  // Re-number 1-based display page numbers
  return result.map((item, index) => ({
    ...item,
    pageNumber: index + 1,
  }));
}

/**
 * Marks a page as deleted (or removes it from active display).
 */
export function deletePage(
  pages: PDFPageInfo[],
  targetIndex: number
): PDFPageInfo[] {
  if (targetIndex < 0 || targetIndex >= pages.length) {
    return pages;
  }

  return pages
    .filter((_, index) => index !== targetIndex)
    .map((item, index) => ({
      ...item,
      pageNumber: index + 1,
    }));
}
