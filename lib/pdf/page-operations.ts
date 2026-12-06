import type {
  Annotation,
  ExistingImageEdit,
  ExistingTextEdit,
  PageDimensions,
  PageRotation,
  PDFPageInfo,
} from "@/types/pdf";

let pageUidCounter = 0;

/**
 * Generates a guaranteed-unique page instance identifier.
 */
export function generatePageUid(): string {
  pageUidCounter += 1;
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `page_${crypto.randomUUID()}`;
  }
  return `page_${Date.now()}_${pageUidCounter}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Resolves the stable unique key for a page entry.
 */
export function getPageUid(page: Pick<PDFPageInfo, "uid" | "pageIndex">): string {
  return page.uid || `orig-${page.pageIndex}`;
}

/**
 * Returns true if an annotation or stream edit belongs to the specified page instance.
 * Keys strictly by `pageUid` when present and never falls back to `pageIndex` for blank pages.
 */
export function matchesPageKey(
  item: { pageUid?: string; pageIndex: number },
  page: Pick<PDFPageInfo, "uid" | "pageIndex" | "sourceType">
): boolean {
  if (item.pageUid !== undefined) {
    return item.pageUid === getPageUid(page);
  }
  return page.sourceType !== "blank" && item.pageIndex === page.pageIndex;
}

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
 * Removes a page from active display and re-numbers remaining pages.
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

/**
 * Inserts a new blank page immediately after `afterIndex` (or at 0 if `afterIndex < 0`).
 * Defaults page dimensions to the neighbor page at `afterIndex` (or US Letter 612x792 if empty).
 */
export function insertBlankPage(
  pages: PDFPageInfo[],
  afterIndex: number,
  dims?: PageDimensions
): PDFPageInfo[] {
  const clampedNeighborIdx =
    pages.length > 0 ? Math.max(0, Math.min(pages.length - 1, afterIndex)) : -1;
  const neighborDims =
    clampedNeighborIdx >= 0 ? pages[clampedNeighborIdx].dimensions : undefined;
  const targetDims: PageDimensions = {
    width: dims?.width ?? neighborDims?.width ?? 612,
    height: dims?.height ?? neighborDims?.height ?? 792,
  };

  const insertAt =
    pages.length === 0
      ? 0
      : Math.max(0, Math.min(pages.length, afterIndex + 1));

  const blankPage: PDFPageInfo = {
    uid: generatePageUid(),
    sourceType: "blank",
    pageIndex: -1,
    pageNumber: insertAt + 1,
    rotation: 0,
    dimensions: targetDims,
    isDeleted: false,
  };

  const result = [...pages];
  result.splice(insertAt, 0, blankPage);

  return result.map((item, idx) => ({
    ...item,
    pageNumber: idx + 1,
  }));
}

/**
 * Duplicates the page at `index`, inserting the copy with a fresh `uid` at `index + 1`.
 */
export function duplicatePage(
  pages: PDFPageInfo[],
  index: number
): PDFPageInfo[] {
  if (index < 0 || index >= pages.length) {
    return pages;
  }

  const source = pages[index];
  const copy: PDFPageInfo = {
    ...source,
    uid: generatePageUid(),
    sourceType: source.sourceType ?? (source.pageIndex < 0 ? "blank" : "original"),
    dimensions: { ...source.dimensions },
    pageNumber: index + 2,
  };

  const result = [...pages];
  result.splice(index + 1, 0, copy);

  return result.map((item, idx) => ({
    ...item,
    pageNumber: idx + 1,
  }));
}

export interface PageEditBundle {
  pages: PDFPageInfo[];
  annotations: Annotation[];
  textEdits: ExistingTextEdit[];
  imageEdits: ExistingImageEdit[];
}

function cloneUniqueId(prefix: string): string {
  pageUidCounter += 1;
  return `${prefix}_dup_${Date.now()}_${pageUidCounter}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/**
 * Duplicates the page at `index` along with independent clones of all annotations,
 * textEdits, and imageEdits belonging to the source page (isolated by unique page `uid`).
 */
export function duplicatePageBundle(
  bundle: PageEditBundle,
  index: number
): PageEditBundle & { newPageUid: string | null } {
  if (index < 0 || index >= bundle.pages.length) {
    return { ...bundle, newPageUid: null };
  }

  const sourcePage = bundle.pages[index];
  const sourceUid = getPageUid(sourcePage);
  const ensuredPages = bundle.pages.map((p, i) =>
    i === index && !p.uid ? { ...p, uid: sourceUid } : p
  );
  const nextPages = duplicatePage(ensuredPages, index);
  const newPage = nextPages[index + 1];
  const newPageUid = getPageUid(newPage);

  // Stamp sourceUid on legacy un-keyed items so source and duplicate never cross-contaminate
  const normalizedAnnotations = bundle.annotations.map((a) =>
    matchesPageKey(a, sourcePage) && !a.pageUid ? { ...a, pageUid: sourceUid } : a
  );
  const clonedAnnotations: Annotation[] = normalizedAnnotations
    .filter((a) => matchesPageKey(a, { ...sourcePage, uid: sourceUid }))
    .map((a) => ({
      ...a,
      id: cloneUniqueId(a.type),
      pageUid: newPageUid,
    }));

  const normalizedTextEdits = bundle.textEdits.map((e) =>
    matchesPageKey(e, sourcePage) && !e.pageUid ? { ...e, pageUid: sourceUid } : e
  );
  const clonedTextEdits: ExistingTextEdit[] = normalizedTextEdits
    .filter((e) => matchesPageKey(e, { ...sourcePage, uid: sourceUid }))
    .map((e) => ({
      ...e,
      id: cloneUniqueId("txtedit"),
      pageUid: newPageUid,
      currentBounds: { ...e.currentBounds },
      style: e.style ? { ...e.style } : undefined,
    }));

  const normalizedImageEdits = bundle.imageEdits.map((e) =>
    matchesPageKey(e, sourcePage) && !e.pageUid ? { ...e, pageUid: sourceUid } : e
  );
  const clonedImageEdits: ExistingImageEdit[] = normalizedImageEdits
    .filter((e) => matchesPageKey(e, { ...sourcePage, uid: sourceUid }))
    .map((e) => ({
      ...e,
      id: cloneUniqueId("imgedit"),
      pageUid: newPageUid,
      currentBounds: { ...e.currentBounds },
    }));

  return {
    pages: nextPages,
    annotations: [...normalizedAnnotations, ...clonedAnnotations],
    textEdits: [...normalizedTextEdits, ...clonedTextEdits],
    imageEdits: [...normalizedImageEdits, ...clonedImageEdits],
    newPageUid,
  };
}
