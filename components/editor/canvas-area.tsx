"use client";

import * as React from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  FileText,
  ShieldCheck,
  RotateCcw,
  Scissors,
  Type,
  PenTool,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { Dropzone } from "@/components/upload/dropzone";
import {
  Annotation,
  EditorTool,
  PDFDocumentMetadata,
  PDFPageInfo,
  PDFTextBlock,
  ToolSettings,
} from "@/types/pdf";
import { renderPDFPageToCanvas } from "@/lib/pdf/render-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { Button } from "@/components/ui/button";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";

export interface EditorCanvasAreaProps {
  document: PDFDocumentMetadata | null;
  pdfDocProxy: PDFDocumentProxy | null;
  pages: PDFPageInfo[];
  selectedPageIndex: number;
  zoom: number;
  fitToWidth: boolean;
  activeTool: EditorTool;
  toolSettings: ToolSettings;
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  selectedTextBlock?: PDFTextBlock | null;
  onSelectTextBlock?: (block: PDFTextBlock | null) => void;
  onAddAnnotation: (annotation: Annotation) => void;
  onUpdateAnnotation: (annotation: Annotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onPageChange: (newIndex: number) => void;
  onFileSelect: (file: File) => void;
  imageInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function EditorCanvasArea({
  document,
  pdfDocProxy,
  pages,
  selectedPageIndex,
  zoom,
  activeTool,
  toolSettings,
  annotations,
  selectedAnnotationId,
  onSelectAnnotation,
  selectedTextBlock: controlledSelectedBlock,
  onSelectTextBlock: controlledOnSelectBlock,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onPageChange,
  onFileSelect,
  imageInputRef,
}: EditorCanvasAreaProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [isRendering, setIsRendering] = React.useState(false);
  const [renderError, setRenderError] = React.useState<string | null>(null);

  const [internalSelectedBlock, setInternalSelectedBlock] = React.useState<PDFTextBlock | null>(null);
  const selectedTextBlock = controlledSelectedBlock !== undefined ? controlledSelectedBlock : internalSelectedBlock;
  const handleSelectBlock = controlledOnSelectBlock || setInternalSelectedBlock;

  const [pageTextBlocks, setPageTextBlocks] = React.useState<PDFTextBlock[]>([]);

  const isDocumentLoaded = !!document && pages.length > 0 && !!pdfDocProxy;
  const currentPage = pages[selectedPageIndex] || pages[0];

  // Extract text items & blocks for the current page
  React.useEffect(() => {
    let isMounted = true;
    const fetchText = async () => {
      if (!pdfDocProxy || !currentPage) {
        if (isMounted) setPageTextBlocks([]);
        return;
      }

      try {
        const pageProxy = await pdfDocProxy.getPage(currentPage.pageNumber);
        const result = await extractPageText(pageProxy, currentPage.pageIndex);
        if (isMounted) {
          setPageTextBlocks(result.blocks);
        }
      } catch (err) {
        console.warn("Text extraction notice:", err);
        if (isMounted) {
          setPageTextBlocks([]);
        }
      }
    };

    fetchText();

    return () => {
      isMounted = false;
    };
  }, [pdfDocProxy, currentPage]);

  // Deselect text block when page index changes
  React.useEffect(() => {
    setTimeout(() => {
      handleSelectBlock(null);
    }, 0);
  }, [selectedPageIndex, handleSelectBlock]);

  // Render current page whenever document, page index, rotation, or zoom changes
  React.useEffect(() => {
    if (!isDocumentLoaded || !pdfDocProxy || !canvasRef.current || !currentPage) {
      return;
    }

    let isMounted = true;
    setIsRendering(true);
    setRenderError(null);

    const render = async () => {
      try {
        if (!canvasRef.current) return;
        await renderPDFPageToCanvas(
          pdfDocProxy,
          currentPage.pageNumber,
          canvasRef.current,
          {
            scale: zoom,
            rotation: currentPage.rotation,
          }
        );
        if (isMounted) {
          setIsRendering(false);
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        const e = err as { name?: string; message?: string };
        if (e?.name !== "RenderingCancelledException") {
          setRenderError(e?.message || "Failed to render PDF page.");
        }
        setIsRendering(false);
      }
    };

    render();

    return () => {
      isMounted = false;
    };
  }, [isDocumentLoaded, pdfDocProxy, currentPage, zoom]);

  // Keyboard navigation for pages
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isDocumentLoaded) return;
      // Ignore if user is typing in an input or textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === "ArrowLeft" || e.key === "PageUp") {
        if (selectedPageIndex > 0) {
          e.preventDefault();
          onPageChange(selectedPageIndex - 1);
        }
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        if (selectedPageIndex < pages.length - 1) {
          e.preventDefault();
          onPageChange(selectedPageIndex + 1);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDocumentLoaded, selectedPageIndex, pages.length, onPageChange]);

  // If no document is open, display empty state
  if (!isDocumentLoaded) {
    return (
      <main
        id="main-content"
        className="flex-1 overflow-y-auto bg-neutral-100/70 dark:bg-neutral-900/40 p-4 sm:p-8 flex flex-col items-center"
      >
        <div className="w-full max-w-xl mx-auto my-auto py-6 sm:py-8 space-y-6 sm:space-y-8 animate-in fade-in duration-300">
          <div className="text-center space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              Welcome to the PDF Editor
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
              Open a PDF file to view, navigate pages, zoom, and organize. All
              processing runs locally in your browser.
            </p>
          </div>

          <div className="bg-white dark:bg-neutral-900 rounded-2xl shadow-xs border border-neutral-200 dark:border-neutral-800 p-2 sm:p-4">
            <Dropzone onFileSelect={onFileSelect} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="flex flex-col items-center text-center p-3 rounded-xl bg-white/60 dark:bg-neutral-900/60 border border-neutral-200/60 dark:border-neutral-800/60">
              <RotateCcw className="w-4 h-4 text-blue-600 dark:text-blue-400 mb-1.5" />
              <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                Rotate Pages
              </span>
              <span className="text-[10px] text-neutral-500">90°, 180°, 270°</span>
            </div>

            <div className="flex flex-col items-center text-center p-3 rounded-xl bg-white/60 dark:bg-neutral-900/60 border border-neutral-200/60 dark:border-neutral-800/60">
              <Scissors className="w-4 h-4 text-amber-600 dark:text-amber-400 mb-1.5" />
              <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                Reorder & Delete
              </span>
              <span className="text-[10px] text-neutral-500">Organize pages</span>
            </div>

            <div className="flex flex-col items-center text-center p-3 rounded-xl bg-white/60 dark:bg-neutral-900/60 border border-neutral-200/60 dark:border-neutral-800/60">
              <Type className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mb-1.5" />
              <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                Text Overlay
              </span>
              <span className="text-[10px] text-neutral-500">Add text on page</span>
            </div>

            <div className="flex flex-col items-center text-center p-3 rounded-xl bg-white/60 dark:bg-neutral-900/60 border border-neutral-200/60 dark:border-neutral-800/60">
              <PenTool className="w-4 h-4 text-purple-600 dark:text-purple-400 mb-1.5" />
              <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                Freehand Pen
              </span>
              <span className="text-[10px] text-neutral-500">Draw & highlight</span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            <ShieldCheck className="w-4 h-4" />
            <span>Privacy First: Document contents never leave your device</span>
          </div>
        </div>
      </main>
    );
  }

  // Active Document View
  return (
    <main
      id="main-content"
      ref={containerRef}
      className="flex-1 overflow-auto bg-neutral-200/70 dark:bg-neutral-950 p-4 sm:p-8 flex flex-col items-center relative select-none"
    >
      {/* Floating Page Navigation Bar */}
      <div className="sticky top-2 z-20 mb-4 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md shadow-md border border-neutral-200 dark:border-neutral-800 text-xs">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={selectedPageIndex <= 0}
          onClick={() => onPageChange(selectedPageIndex - 1)}
          aria-label="Previous Page"
          className="h-7 w-7 p-0 rounded-full"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        <span className="font-medium text-neutral-700 dark:text-neutral-300 px-2 min-w-[90px] text-center">
          Page {currentPage.pageNumber} of {pages.length}
        </span>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={selectedPageIndex >= pages.length - 1}
          onClick={() => onPageChange(selectedPageIndex + 1)}
          aria-label="Next Page"
          className="h-7 w-7 p-0 rounded-full"
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {/* Render Error */}
      {renderError && (
        <div className="mb-4 flex items-center gap-2 p-3 text-xs text-red-700 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{renderError}</span>
        </div>
      )}

      {/* Document Page Canvas Container with Interactive Annotation Layer */}
      <div className="relative shadow-2xl bg-white dark:bg-neutral-900 rounded-xs border border-neutral-300 dark:border-neutral-800 transition-all duration-75">
        {/* Loading Spinner */}
        {isRendering && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-white/60 dark:bg-neutral-950/60 backdrop-blur-2xs rounded-xs pointer-events-none">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white dark:bg-neutral-900 shadow-md border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-300">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Rendering page...</span>
            </div>
          </div>
        )}

        {/* PDF Render Canvas */}
        <canvas
          ref={canvasRef}
          className="block max-w-none shadow-sm rounded-xs"
          role="img"
          aria-label={`PDF page ${currentPage.pageNumber}`}
        />

        {/* Existing PDF Text Detection Layer (Phase 7.1) */}
        {currentPage && (
          <TextLayer
            pageIndex={currentPage.pageIndex}
            rotation={currentPage.rotation}
            dimensions={currentPage.dimensions}
            zoom={zoom}
            activeTool={activeTool}
            blocks={pageTextBlocks}
            selectedBlockId={selectedTextBlock?.id || null}
            onSelectBlock={(block) => {
              handleSelectBlock(block);
              if (block) {
                onSelectAnnotation(null);
              }
            }}
          />
        )}

        {/* Interactive Annotation Overlay Layer */}
        {currentPage && (
          <AnnotationLayer
            pageIndex={currentPage.pageIndex}
            rotation={currentPage.rotation}
            dimensions={currentPage.dimensions}
            zoom={zoom}
            activeTool={activeTool}
            toolSettings={toolSettings}
            annotations={annotations}
            selectedAnnotationId={selectedAnnotationId}
            onSelectAnnotation={(id) => {
              onSelectAnnotation(id);
              if (id) {
                handleSelectBlock(null);
              }
            }}
            onAddAnnotation={onAddAnnotation}
            onUpdateAnnotation={onUpdateAnnotation}
            onDeleteAnnotation={onDeleteAnnotation}
            imageInputRef={imageInputRef}
          />
        )}
      </div>

      {/* Selected Text Properties Panel (Phase 7.1) */}
      {selectedTextBlock && (
        <div className="mt-4 w-full max-w-xl z-20">
          <TextPropertiesPanel
            selectedBlock={selectedTextBlock}
            onDeselect={() => handleSelectBlock(null)}
          />
        </div>
      )}

      <div className="mt-4 text-[11px] text-neutral-500 flex items-center gap-2">
        <FileText className="w-3.5 h-3.5" />
        <span>
          Page {currentPage.pageNumber} ({Math.round(currentPage.dimensions.width)} ×{" "}
          {Math.round(currentPage.dimensions.height)} pt)
          {currentPage.rotation > 0 && ` • Rotated ${currentPage.rotation}°`}
        </span>
      </div>
    </main>
  );
}
