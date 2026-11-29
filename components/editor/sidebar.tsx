"use client";

import * as React from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  RotateCcw,
  RotateCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Layers,
  Bookmark,
  X,
  FileQuestion,
  Loader2,
  GripVertical,
  FilePlus,
  Copy,
  FileOutput,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PDFPageInfo } from "@/types/pdf";
import { getPageUid } from "@/lib/pdf/page-operations";
import { renderPageThumbnail } from "@/lib/pdf/render-pdf";
import { extractPdfOutline, PdfOutlineItem } from "@/lib/pdf/outline";
import { OutlineTree } from "@/components/editor/outline-tree";

export interface EditorSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  pdfDocProxy: PDFDocumentProxy | null;
  pages: PDFPageInfo[];
  selectedPageIndex: number;
  onSelectPage: (index: number) => void;
  onRotatePage?: (index: number, delta: 90 | -90) => void;
  onDeletePage?: (index: number) => void;
  onMovePage?: (fromIndex: number, toIndex: number) => void;
  onInsertBlankPage?: (afterIndex: number) => void;
  onDuplicatePage?: (index: number) => void;
  onExtractPages?: (indices: number[]) => void;
  isExtractingPages?: boolean;
}

/**
 * Computes the set of 0-based page indices whose thumbnails should be retained/rendered
 * around currently visible items and `selectedPageIndex`.
 */
export function computeThumbnailWindow(
  visibleIndices: Set<number>,
  selectedPageIndex: number,
  totalPages: number,
  margin: number = 5
): Set<number> {
  const windowSet = new Set<number>();
  if (totalPages <= 0) return windowSet;

  const anchors = new Set<number>();
  visibleIndices.forEach((idx) => {
    if (idx >= 0 && idx < totalPages) anchors.add(idx);
  });
  if (selectedPageIndex >= 0 && selectedPageIndex < totalPages) {
    anchors.add(selectedPageIndex);
  } else if (anchors.size === 0) {
    anchors.add(0);
  }

  anchors.forEach((anchor) => {
    const start = Math.max(0, anchor - margin);
    const end = Math.min(totalPages - 1, anchor + margin);
    for (let i = start; i <= end; i++) {
      windowSet.add(i);
    }
  });

  return windowSet;
}

export function EditorSidebar({
  isOpen,
  onClose,
  pdfDocProxy,
  pages,
  selectedPageIndex,
  onSelectPage,
  onRotatePage,
  onDeletePage,
  onMovePage,
  onInsertBlankPage,
  onDuplicatePage,
  onExtractPages,
  isExtractingPages = false,
}: EditorSidebarProps) {
  const hasPages = pages.length > 0;
  const isTargetSelected = hasPages && selectedPageIndex >= 0;

  const [activeTab, setActiveTab] = React.useState<"thumbnails" | "bookmarks">("thumbnails");
  const [checkedPageUids, setCheckedPageUids] = React.useState<Set<string>>(() => new Set());
  const [outlineItems, setOutlineItems] = React.useState<PdfOutlineItem[]>([]);
  const [outlineLoadedForProxy, setOutlineLoadedForProxy] =
    React.useState<PDFDocumentProxy | null>(null);

  // Cache thumbnail URLs by pageNumber and rotation
  const [thumbnails, setThumbnails] = React.useState<Record<string, string>>({});
  const thumbnailsRef = React.useRef(thumbnails);
  React.useEffect(() => {
    thumbnailsRef.current = thumbnails;
  });

  const [prevDocProxy, setPrevDocProxy] = React.useState<PDFDocumentProxy | null>(pdfDocProxy);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const itemRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const [visibleIndices, setVisibleIndices] = React.useState<Set<number>>(
    () => new Set()
  );

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = React.useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = React.useState<number | null>(null);

  // Clear document-scoped caches when document proxy changes
  if (prevDocProxy !== pdfDocProxy) {
    setPrevDocProxy(pdfDocProxy);
    setThumbnails({});
    setVisibleIndices(new Set());
    setCheckedPageUids(new Set());
    setOutlineItems([]);
    setOutlineLoadedForProxy(null);
  }

  const togglePageChecked = React.useCallback((uid: string) => {
    setCheckedPageUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  }, []);

  const selectedExtractionIndices = React.useMemo(() => {
    if (pages.length === 0) return [];
    const checked = pages
      .map((p, idx) => (checkedPageUids.has(getPageUid(p)) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (checked.length > 0) return checked;
    if (selectedPageIndex >= 0 && selectedPageIndex < pages.length) {
      return [selectedPageIndex];
    }
    return [];
  }, [pages, checkedPageUids, selectedPageIndex]);

  // Extract PDF outline lazily when the Bookmarks tab is opened for the current document
  React.useEffect(() => {
    if (!pdfDocProxy || activeTab !== "bookmarks" || outlineLoadedForProxy === pdfDocProxy) {
      return;
    }

    let cancelled = false;
    extractPdfOutline(pdfDocProxy)
      .then((items) => {
        if (!cancelled) {
          setOutlineItems(items);
          setOutlineLoadedForProxy(pdfDocProxy);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOutlineItems([]);
          setOutlineLoadedForProxy(pdfDocProxy);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfDocProxy, activeTab, outlineLoadedForProxy]);

  const isLoadingOutline = Boolean(
    pdfDocProxy && activeTab === "bookmarks" && outlineLoadedForProxy !== pdfDocProxy
  );

  // Track visible thumbnail cards via IntersectionObserver (rootMargin 200px)
  React.useEffect(() => {
    if (
      typeof IntersectionObserver === "undefined" ||
      !scrollContainerRef.current ||
      pages.length === 0
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleIndices((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const entry of entries) {
            const rawIdx = (entry.target as HTMLElement).dataset.pageIndex;
            if (rawIdx === undefined) continue;
            const idx = Number(rawIdx);
            if (Number.isNaN(idx)) continue;
            if (entry.isIntersecting) {
              if (!next.has(idx)) {
                next.add(idx);
                changed = true;
              }
            } else if (next.has(idx)) {
              next.delete(idx);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      {
        root: scrollContainerRef.current,
        rootMargin: "200px",
      }
    );

    itemRefs.current.forEach((el) => {
      observer.observe(el);
    });

    return () => {
      observer.disconnect();
    };
  }, [pages.length, isOpen]);

  // Lazily render only visible +/- 5 thumbnails and evict far thumbnails above 100 pages
  React.useEffect(() => {
    if (!pdfDocProxy || pages.length === 0) {
      return;
    }

    let isMounted = true;
    const renderWindow = computeThumbnailWindow(
      visibleIndices,
      selectedPageIndex,
      pages.length,
      5
    );

    const generateMissingThumbnails = async () => {
      if (pages.length > 100) {
        await Promise.resolve();
        if (!isMounted) return;
        const keepWindow = computeThumbnailWindow(
          visibleIndices,
          selectedPageIndex,
          pages.length,
          15
        );
        const allowedKeys = new Set<string>();
        keepWindow.forEach((idx) => {
          const p = pages[idx];
          if (p && p.sourceType !== "blank" && p.pageIndex >= 0) {
            allowedKeys.add(`${p.pageIndex}-${p.rotation}`);
          }
        });

        setThumbnails((prev) => {
          const entries = Object.entries(prev);
          let evicted = false;
          const next: Record<string, string> = {};
          for (const [k, v] of entries) {
            if (allowedKeys.has(k)) {
              next[k] = v;
            } else {
              evicted = true;
            }
          }
          return evicted ? next : prev;
        });
      }

      const indicesToRender = Array.from(renderWindow).sort((a, b) => a - b);

      for (const idx of indicesToRender) {
        if (!isMounted) break;
        const page = pages[idx];
        if (!page || page.sourceType === "blank" || page.pageIndex < 0) continue;

        const key = `${page.pageIndex}-${page.rotation}`;
        if (!thumbnailsRef.current[key]) {
          try {
            const dataUrl = await renderPageThumbnail(
              pdfDocProxy,
              page.pageIndex + 1,
              360,
              page.rotation
            );
            if (isMounted && dataUrl) {
              setThumbnails((prev) => {
                if (prev[key] === dataUrl) return prev;
                return {
                  ...prev,
                  [key]: dataUrl,
                };
              });
            }
          } catch {
            // Safe fallback if thumbnail render fails
          }
        }
      }
    };

    generateMissingThumbnails();

    return () => {
      isMounted = false;
    };
  }, [pdfDocProxy, pages, visibleIndices, selectedPageIndex]);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.dataTransfer.setData("text/plain", String(index));
    e.dataTransfer.effectAllowed = "move";
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = (index: number) => {
    setDragOverIndex((prev) => (prev === index ? null : prev));
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetIndex: number) => {
    e.preventDefault();
    const sourceIndexStr = e.dataTransfer.getData("text/plain");
    const sourceIndex = Number(sourceIndexStr);

    if (!isNaN(sourceIndex) && sourceIndex !== targetIndex && onMovePage) {
      onMovePage(sourceIndex, targetIndex);
    }

    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-20 bg-neutral-900/50 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        aria-label="Pages and Thumbnails Sidebar"
        className={cn(
          "fixed md:static top-[104px] bottom-0 left-0 z-20 w-64 sm:w-72 border-r border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 flex flex-col shrink-0 transition-transform duration-200 ease-in-out md:translate-x-0 select-none",
          isOpen ? "translate-x-0" : "-translate-x-full md:hidden"
        )}
      >
        {/* Sidebar Header */}
        <div className="h-12 border-b border-neutral-200 dark:border-neutral-800 px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {activeTab === "bookmarks" ? (
              <Bookmark className="w-4 h-4 text-neutral-500" />
            ) : (
              <Layers className="w-4 h-4 text-neutral-500" />
            )}
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
              {activeTab === "bookmarks"
                ? isLoadingOutline
                  ? "Bookmarks"
                  : `Bookmarks (${outlineItems.length})`
                : `Pages (${pages.length})`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="md:hidden text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* View Switch Tabs (Thumbnails | Bookmarks) */}
        <div
          role="tablist"
          aria-label="Sidebar Views"
          className="px-3 py-1.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-100/70 dark:bg-neutral-900/60 grid grid-cols-2 gap-1 shrink-0"
        >
          <button
            type="button"
            role="tab"
            id="sidebar-tab-thumbnails"
            aria-controls="sidebar-panel-thumbnails"
            aria-selected={activeTab === "thumbnails"}
            onClick={() => setActiveTab("thumbnails")}
            className={cn(
              "flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-xs font-medium transition-colors",
              activeTab === "thumbnails"
                ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            )}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Thumbnails</span>
          </button>
          <button
            type="button"
            role="tab"
            id="sidebar-tab-bookmarks"
            aria-controls="sidebar-panel-bookmarks"
            aria-selected={activeTab === "bookmarks"}
            onClick={() => setActiveTab("bookmarks")}
            className={cn(
              "flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-xs font-medium transition-colors",
              activeTab === "bookmarks"
                ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            )}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Bookmarks</span>
          </button>
        </div>

        {/* Page Actions Toolbar (hidden when Bookmarks tab is active) */}
        <div
          className={cn(
            "px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white/50 dark:bg-neutral-900/50 flex flex-col gap-1.5",
            activeTab !== "thumbnails" && "hidden"
          )}
        >
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              disabled={!isTargetSelected}
              onClick={() => onRotatePage && onRotatePage(selectedPageIndex, -90)}
              title={
                isTargetSelected
                  ? "Rotate Counter-Clockwise 90°"
                  : "Select a page to rotate"
              }
              aria-label="Rotate Counter-Clockwise"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!isTargetSelected}
              onClick={() => onRotatePage && onRotatePage(selectedPageIndex, 90)}
              title={
                isTargetSelected
                  ? "Rotate Clockwise 90°"
                  : "Select a page to rotate"
              }
              aria-label="Rotate Clockwise"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!isTargetSelected || selectedPageIndex <= 0}
              onClick={() =>
                onMovePage && onMovePage(selectedPageIndex, selectedPageIndex - 1)
              }
              title={
                isTargetSelected && selectedPageIndex > 0
                  ? "Move Page Up"
                  : "Cannot move up"
              }
              aria-label="Move Page Up"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={
                !isTargetSelected || selectedPageIndex >= pages.length - 1
              }
              onClick={() =>
                onMovePage && onMovePage(selectedPageIndex, selectedPageIndex + 1)
              }
              title={
                isTargetSelected && selectedPageIndex < pages.length - 1
                  ? "Move Page Down"
                  : "Cannot move down"
              }
              aria-label="Move Page Down"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!isTargetSelected || pages.length <= 1}
              onClick={() => onDeletePage && onDeletePage(selectedPageIndex)}
              title={
                isTargetSelected
                  ? "Delete Selected Page"
                  : "Select a page to delete"
              }
              aria-label="Delete Page"
              className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {(onInsertBlankPage || onDuplicatePage || onExtractPages) && (
            <div className="flex items-center gap-1 pt-1 border-t border-neutral-100 dark:border-neutral-800/80">
              {onInsertBlankPage && (
                <button
                  type="button"
                  disabled={!hasPages}
                  onClick={() => onInsertBlankPage(selectedPageIndex)}
                  title="Insert blank page after current page"
                  aria-label="Insert Blank Page"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium text-neutral-600 hover:bg-neutral-200/80 dark:text-neutral-300 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FilePlus className="w-3 h-3 shrink-0" />
                  <span>Insert</span>
                </button>
              )}

              {onDuplicatePage && (
                <button
                  type="button"
                  disabled={!isTargetSelected}
                  onClick={() => onDuplicatePage(selectedPageIndex)}
                  title="Duplicate selected page"
                  aria-label="Duplicate Page"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium text-neutral-600 hover:bg-neutral-200/80 dark:text-neutral-300 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Copy className="w-3 h-3 shrink-0" />
                  <span>Duplicate</span>
                </button>
              )}

              {onExtractPages && (
                <button
                  type="button"
                  disabled={
                    !hasPages ||
                    selectedExtractionIndices.length === 0 ||
                    isExtractingPages
                  }
                  onClick={() => onExtractPages(selectedExtractionIndices)}
                  title="Extract checked pages (or active page) to a new PDF"
                  aria-label="Extract Selected Pages"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 dark:text-blue-300 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FileOutput className="w-3 h-3 shrink-0" />
                  <span>
                    Extract
                    {checkedPageUids.size > 0
                      ? ` (${selectedExtractionIndices.length})`
                      : ""}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Thumbnail List or Empty State (kept mounted so cached thumbnails are never discarded) */}
        <div
          ref={scrollContainerRef}
          role="tabpanel"
          id="sidebar-panel-thumbnails"
          aria-labelledby="sidebar-tab-thumbnails"
          hidden={activeTab !== "thumbnails"}
          className={cn(
            "flex-1 overflow-y-auto p-4 space-y-3",
            activeTab !== "thumbnails" && "hidden"
          )}
        >
          {!hasPages ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-4">
              <div className="w-10 h-10 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/80 flex items-center justify-center text-neutral-400 mb-3">
                <FileQuestion className="w-5 h-5" />
              </div>
              <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                No Pages Loaded
              </h3>
              <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[180px]">
                Upload a PDF file to preview page thumbnails and manage page order.
              </p>
            </div>
          ) : (
            pages.map((page, index) => {
              const pageUid = getPageUid(page);
              const isSelected = index === selectedPageIndex;
              const isChecked = checkedPageUids.has(pageUid);
              const isBeingDragged = draggedIndex === index;
              const isDragTarget = dragOverIndex === index;
              const isBlankPage =
                page.sourceType === "blank" || page.pageIndex < 0;
              const key = `${page.pageIndex}-${page.rotation}`;
              const thumbnailSrc = isBlankPage ? undefined : thumbnails[key];

              return (
                <div
                  key={`${pageUid}-${index}`}
                  ref={(el) => {
                    if (el) {
                      itemRefs.current.set(index, el);
                    } else {
                      itemRefs.current.delete(index);
                    }
                  }}
                  data-page-index={index}
                  role="button"
                  tabIndex={0}
                  draggable={hasPages}
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragLeave={() => handleDragLeave(index)}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragEnd={handleDragEnd}
                  onClick={() => onSelectPage(index)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      onSelectPage(index);
                    }
                  }}
                  title="Click to select, drag to reorder"
                  className={cn(
                    "group relative flex flex-col items-center p-2 rounded-xl border transition-all cursor-grab active:cursor-grabbing",
                    isSelected
                      ? "border-blue-500 bg-blue-50/60 dark:bg-blue-950/40 ring-2 ring-blue-500/20 shadow-xs"
                      : "border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 hover:border-neutral-300 dark:hover:border-neutral-700",
                    isBeingDragged && "opacity-40 scale-95",
                    isDragTarget && "ring-2 ring-blue-500 border-blue-500 bg-blue-50/30 scale-[1.02]"
                  )}
                >
                  {/* Drag Handle Grip Icon */}
                  <div className="absolute top-2 left-2 p-1 rounded text-neutral-400 opacity-0 group-hover:opacity-100 transition-opacity bg-white/80 dark:bg-neutral-900/80 shadow-2xs">
                    <GripVertical className="w-3 h-3" />
                  </div>

                  {/* Multi-select checkbox for Extract action */}
                  {onExtractPages && (
                    <input
                      type="checkbox"
                      aria-label={`Select page ${page.pageNumber} for extraction`}
                      checked={isChecked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => togglePageChecked(pageUid)}
                      className="absolute top-2.5 right-2.5 z-10 h-3.5 w-3.5 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  )}

                  <div className="w-full aspect-[3/4] bg-neutral-100 dark:bg-neutral-800 rounded-md flex items-center justify-center mb-1.5 overflow-hidden relative shadow-2xs">
                    {isBlankPage ? (
                      <div
                        data-testid={`blank-thumbnail-${page.pageNumber}`}
                        className="w-full h-full bg-white border border-neutral-200 rounded-md flex items-center justify-center text-[10px] text-neutral-400 font-medium"
                      >
                        Blank Page
                      </div>
                    ) : thumbnailSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbnailSrc}
                        alt={`Page ${page.pageNumber} thumbnail`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1 text-neutral-400">
                        <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
                        <span className="text-[10px]">Loading...</span>
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                    Page {page.pageNumber}
                    {isBlankPage && " (Blank)"}
                    {page.rotation > 0 && ` (${page.rotation}°)`}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Bookmarks / Outline Tab Panel */}
        {activeTab === "bookmarks" && (
          <div
            role="tabpanel"
            id="sidebar-panel-bookmarks"
            aria-labelledby="sidebar-tab-bookmarks"
            className="flex-1 overflow-y-auto p-3"
          >
            {!pdfDocProxy || !hasPages ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-4">
                <div className="w-10 h-10 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/80 flex items-center justify-center text-neutral-400 mb-3">
                  <Bookmark className="w-5 h-5" />
                </div>
                <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  No Pages Loaded
                </h3>
                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[180px]">
                  Upload a PDF file to view its document outline and bookmarks.
                </p>
              </div>
            ) : isLoadingOutline ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-neutral-400 p-4">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-xs">Loading bookmarks...</span>
              </div>
            ) : outlineItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-4">
                <div className="w-10 h-10 rounded-xl bg-neutral-200/60 dark:bg-neutral-800/80 flex items-center justify-center text-neutral-400 mb-3">
                  <Bookmark className="w-5 h-5" />
                </div>
                <h3 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  No Bookmarks
                </h3>
                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[180px]">
                  This document does not contain an outline or bookmark tree.
                </p>
              </div>
            ) : (
              <OutlineTree
                items={outlineItems}
                pages={pages}
                selectedPageIndex={selectedPageIndex}
                onSelectPage={onSelectPage}
              />
            )}
          </div>
        )}
      </aside>
    </>
  );
}
