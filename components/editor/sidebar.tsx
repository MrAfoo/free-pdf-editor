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
  X,
  FileQuestion,
  Loader2,
  GripVertical,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PDFPageInfo } from "@/types/pdf";
import { renderPageThumbnail } from "@/lib/pdf/render-pdf";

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
}: EditorSidebarProps) {
  const hasPages = pages.length > 0;
  const isTargetSelected = hasPages && selectedPageIndex >= 0;

  // Cache thumbnail URLs by pageNumber and rotation
  const [thumbnails, setThumbnails] = React.useState<Record<string, string>>({});
  const [prevDocProxy, setPrevDocProxy] = React.useState<PDFDocumentProxy | null>(pdfDocProxy);
  const isGeneratingRef = React.useRef(false);

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = React.useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = React.useState<number | null>(null);

  // Clear thumbnails when document proxy changes
  if (prevDocProxy !== pdfDocProxy) {
    setPrevDocProxy(pdfDocProxy);
    setThumbnails({});
  }

  // Sequentially generate thumbnails for pages that don't have one yet
  React.useEffect(() => {
    if (!pdfDocProxy || pages.length === 0 || isGeneratingRef.current) {
      return;
    }

    let isMounted = true;

    const generateMissingThumbnails = async () => {
      isGeneratingRef.current = true;

      for (const page of pages) {
        if (!isMounted) break;
        const key = `${page.pageNumber}-${page.rotation}`;
        if (!thumbnails[key]) {
          try {
            const dataUrl = await renderPageThumbnail(
              pdfDocProxy,
              page.pageNumber,
              360,
              page.rotation
            );
            if (isMounted && dataUrl) {
              setThumbnails((prev) => ({
                ...prev,
                [key]: dataUrl,
              }));
            }
          } catch {
            // Safe fallback if thumbnail render fails
          }
        }
      }

      isGeneratingRef.current = false;
    };

    generateMissingThumbnails();

    return () => {
      isMounted = false;
    };
  }, [pdfDocProxy, pages, thumbnails]);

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
            <Layers className="w-4 h-4 text-neutral-500" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
              Pages ({pages.length})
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

        {/* Page Actions Toolbar */}
        <div className="px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white/50 dark:bg-neutral-900/50 flex items-center justify-between gap-1">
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

        {/* Thumbnail List or Empty State */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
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
              const isSelected = index === selectedPageIndex;
              const isBeingDragged = draggedIndex === index;
              const isDragTarget = dragOverIndex === index;
              const key = `${page.pageNumber}-${page.rotation}`;
              const thumbnailSrc = thumbnails[key];

              return (
                <div
                  key={`${page.pageIndex}-${index}`}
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

                  <div className="w-full aspect-[3/4] bg-neutral-100 dark:bg-neutral-800 rounded-md flex items-center justify-center mb-1.5 overflow-hidden relative shadow-2xs">
                    {thumbnailSrc ? (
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
                    {page.rotation > 0 && ` (${page.rotation}°)`}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
