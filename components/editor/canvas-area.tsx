"use client";

import * as React from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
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
  ExistingImageEdit,
  ExistingTextEdit,
  ExistingTextStyleEdit,
  PDFDocumentMetadata,
  PDFImageBounds,
  PDFImageItem,
  PDFPageInfo,
  PDFTextBlock,
  ToolSettings,
} from "@/types/pdf";
import { ensurePdfWorker } from "@/lib/pdf/load-pdf";
import { renderPDFPageToCanvas } from "@/lib/pdf/render-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import {
  analyzePageContent,
  buildSinglePagePreviewPdf,
  hasStyleChanges,
  type EditingCapability,
} from "@/lib/pdf/editing-engine";
import { Button } from "@/components/ui/button";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { ImageLayer } from "@/components/editor/image-layer";
import { ImagePropertiesPanel } from "@/components/editor/image-properties-panel";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";

export interface EditorCanvasAreaProps {
  document: PDFDocumentMetadata | null;
  pdfDocProxy: PDFDocumentProxy | null;
  rawBytes?: Uint8Array | null;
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
  textEdits?: ExistingTextEdit[];
  onEditTextBlock?: (block: PDFTextBlock, newText: string) => void;
  onDeleteTextBlock?: (block: PDFTextBlock) => void;
  onMoveTextBlock?: (block: PDFTextBlock, deltaX: number, deltaY: number) => void;
  onStyleTextBlock?: (
    block: PDFTextBlock,
    styleUpdate: ExistingTextStyleEdit
  ) => void;
  onRevertTextBlock?: (block: PDFTextBlock) => void;
  selectedImageItem?: PDFImageItem | null;
  onSelectImageItem?: (image: PDFImageItem | null) => void;
  imageEdits?: ExistingImageEdit[];
  onMoveOrResizeImage?: (image: PDFImageItem, nextBounds: PDFImageBounds) => void;
  onToggleImageAspectLock?: (image: PDFImageItem, locked: boolean) => void;
  onRequestReplaceImage?: (image: PDFImageItem) => void;
  onDeleteExistingImage?: (image: PDFImageItem) => void;
  onRevertExistingImage?: (image: PDFImageItem) => void;
  onAddAnnotation: (annotation: Annotation) => void;
  onUpdateAnnotation: (annotation: Annotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onPageChange: (newIndex: number) => void;
  onFileSelect: (file: File) => void;
  imageInputRef?: React.RefObject<HTMLInputElement | null>;
}

const EMPTY_TEXT_EDITS: ExistingTextEdit[] = [];
const EMPTY_IMAGE_EDITS: ExistingImageEdit[] = [];

export function EditorCanvasArea({
  document,
  pdfDocProxy,
  rawBytes,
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
  textEdits = EMPTY_TEXT_EDITS,
  onEditTextBlock,
  onDeleteTextBlock,
  onMoveTextBlock,
  onStyleTextBlock,
  onRevertTextBlock,
  selectedImageItem: controlledSelectedImage,
  onSelectImageItem: controlledOnSelectImage,
  imageEdits = EMPTY_IMAGE_EDITS,
  onMoveOrResizeImage,
  onToggleImageAspectLock,
  onRequestReplaceImage,
  onDeleteExistingImage,
  onRevertExistingImage,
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

  const [internalSelectedBlock, setInternalSelectedBlock] =
    React.useState<PDFTextBlock | null>(null);
  const selectedTextBlock =
    controlledSelectedBlock !== undefined
      ? controlledSelectedBlock
      : internalSelectedBlock;
  const handleSelectBlock = controlledOnSelectBlock || setInternalSelectedBlock;

  const [internalSelectedImage, setInternalSelectedImage] =
    React.useState<PDFImageItem | null>(null);
  const selectedImageItem =
    controlledSelectedImage !== undefined
      ? controlledSelectedImage
      : internalSelectedImage;
  const handleSelectImage = controlledOnSelectImage || setInternalSelectedImage;

  const handleSelectBlockRef = React.useRef(handleSelectBlock);
  const handleSelectImageRef = React.useRef(handleSelectImage);
  React.useEffect(() => {
    handleSelectBlockRef.current = handleSelectBlock;
    handleSelectImageRef.current = handleSelectImage;
  });
  const prevPageIndexRef = React.useRef(selectedPageIndex);

  const [openEditTrigger, setOpenEditTrigger] = React.useState(0);
  const [openStyleTrigger, setOpenStyleTrigger] = React.useState(0);
  const [pageTextBlocks, setPageTextBlocks] = React.useState<PDFTextBlock[]>([]);
  const [pageImages, setPageImages] = React.useState<PDFImageItem[]>([]);
  const [capabilitiesByBlockId, setCapabilitiesByBlockId] = React.useState<
    Record<string, EditingCapability>
  >({});

  const isDocumentLoaded = !!document && pages.length > 0 && !!pdfDocProxy;
  const currentPage = pages[selectedPageIndex] || pages[0];

  const currentPageEdits = React.useMemo(() => {
    if (!currentPage) return [];
    return textEdits.filter(
      (e) =>
        e.pageIndex === currentPage.pageIndex &&
        (e.isDeleted ||
          e.currentText !== e.originalBlock.text ||
          Math.abs(e.deltaX) > 1e-3 ||
          Math.abs(e.deltaY) > 1e-3 ||
          hasStyleChanges(e.style, e.originalBlock.style.fontSize))
    );
  }, [textEdits, currentPage]);

  const currentPageImageEdits = React.useMemo(() => {
    if (!currentPage) return [];
    return imageEdits.filter((e) => {
      if (e.pageIndex !== currentPage.pageIndex) return false;
      if (e.isDeleted || e.replacementDataUrl) return true;
      const orig = e.originalImage.bounds;
      const curr = e.currentBounds;
      return (
        Math.abs(curr.x - orig.x) > 0.05 ||
        Math.abs(curr.y - orig.y) > 0.05 ||
        Math.abs(curr.width - orig.width) > 0.05 ||
        Math.abs(curr.height - orig.height) > 0.05
      );
    });
  }, [imageEdits, currentPage]);

  // Extract text items/blocks + embedded images + content-stream capabilities for the current page
  React.useEffect(() => {
    let isMounted = true;
    const fetchPageContent = async () => {
      if (!pdfDocProxy || !currentPage) {
        if (isMounted) {
          setPageTextBlocks([]);
          setPageImages([]);
          setCapabilitiesByBlockId({});
        }
        return;
      }

      try {
        const pageProxy = await pdfDocProxy.getPage(currentPage.pageNumber);
        const result = await extractPageText(pageProxy, currentPage.pageIndex);
        if (!isMounted) return;
        setPageTextBlocks(result.blocks);

        if (rawBytes && rawBytes.byteLength > 0) {
          const analysis = await analyzePageContent(
            rawBytes,
            currentPage.pageIndex,
            result.blocks
          );
          if (isMounted) {
            setCapabilitiesByBlockId(analysis.capabilitiesByBlockId);
            setPageImages(analysis.images);
          }
        } else {
          setCapabilitiesByBlockId({});
          setPageImages([]);
        }
      } catch (err) {
        console.warn("Content extraction notice:", err);
        if (isMounted) {
          setPageTextBlocks([]);
          setPageImages([]);
          setCapabilitiesByBlockId({});
        }
      }
    };

    fetchPageContent();

    return () => {
      isMounted = false;
    };
  }, [pdfDocProxy, rawBytes, currentPage]);

  // Deselect text/image selections ONLY when selectedPageIndex actually changes
  React.useEffect(() => {
    if (prevPageIndexRef.current === selectedPageIndex) {
      return;
    }
    prevPageIndexRef.current = selectedPageIndex;
    handleSelectBlockRef.current(null);
    handleSelectImageRef.current(null);
    setOpenEditTrigger(0);
    setOpenStyleTrigger(0);
  }, [selectedPageIndex]);

  // Render current page (live mutated preview PDF when textEdits or imageEdits exist)
  React.useEffect(() => {
    if (!isDocumentLoaded || !pdfDocProxy || !canvasRef.current || !currentPage) {
      return;
    }

    let isMounted = true;
    let previewDocProxy: PDFDocumentProxy | null = null;
    setIsRendering(true);
    setRenderError(null);

    const render = async () => {
      try {
        if (!canvasRef.current) return;

        if (
          (currentPageEdits.length > 0 || currentPageImageEdits.length > 0) &&
          rawBytes &&
          rawBytes.byteLength > 0
        ) {
          ensurePdfWorker();
          const previewBytes = await buildSinglePagePreviewPdf(
            rawBytes,
            currentPage.pageIndex,
            currentPageEdits,
            currentPage.rotation,
            currentPageImageEdits
          );
          if (!isMounted || !canvasRef.current) return;

          const loadingTask = pdfjsLib.getDocument({
            data: previewBytes.slice(),
            isEvalSupported: false,
            useSystemFonts: true,
            stopAtErrors: false,
          });
          previewDocProxy = await loadingTask.promise;
          if (!isMounted || !canvasRef.current) {
            await previewDocProxy.destroy().catch(() => {});
            previewDocProxy = null;
            return;
          }

          await renderPDFPageToCanvas(previewDocProxy, 1, canvasRef.current, {
            scale: zoom,
            rotation: currentPage.rotation,
          });
        } else {
          await renderPDFPageToCanvas(
            pdfDocProxy,
            currentPage.pageNumber,
            canvasRef.current,
            {
              scale: zoom,
              rotation: currentPage.rotation,
            }
          );
        }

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
      } finally {
        if (previewDocProxy) {
          await previewDocProxy.destroy().catch(() => {});
          previewDocProxy = null;
        }
      }
    };

    render();

    return () => {
      isMounted = false;
      if (previewDocProxy) {
        previewDocProxy.destroy().catch(() => {});
      }
    };
  }, [
    isDocumentLoaded,
    pdfDocProxy,
    rawBytes,
    currentPage,
    currentPageEdits,
    currentPageImageEdits,
    zoom,
  ]);

  // Keyboard navigation for pages
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isDocumentLoaded) return;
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
              Open a PDF file to view, navigate pages, edit existing text, and
              organize. All processing runs locally in your browser.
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
                Edit Text
              </span>
              <span className="text-[10px] text-neutral-500">Content & overlays</span>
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

  const activeBlockEdit =
    selectedTextBlock && currentPage
      ? textEdits.find(
          (e) =>
            e.pageIndex === currentPage.pageIndex &&
            e.blockId === selectedTextBlock.id
        ) ?? null
      : null;

  const activeImageEdit =
    selectedImageItem && currentPage
      ? imageEdits.find(
          (e) =>
            e.pageIndex === currentPage.pageIndex &&
            e.imageId === selectedImageItem.id
        ) ?? null
      : null;

  const pendingPageStreamEditCount =
    currentPageEdits.length + currentPageImageEdits.length;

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

      {/* Document Page Canvas Container with Interactive Text & Annotation Layers */}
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

        {/* Existing PDF Embedded Image Detection & Editing Layer */}
        {currentPage && (
          <ImageLayer
            pageIndex={currentPage.pageIndex}
            rotation={currentPage.rotation}
            dimensions={currentPage.dimensions}
            zoom={zoom}
            activeTool={activeTool}
            images={pageImages}
            imageEdits={imageEdits}
            selectedImageId={selectedImageItem?.id || null}
            onSelectImage={(img) => {
              handleSelectImage(img);
              if (img) {
                handleSelectBlock(null);
                onSelectAnnotation(null);
                setOpenEditTrigger(0);
                setOpenStyleTrigger(0);
              }
            }}
            onMoveOrResizeImage={onMoveOrResizeImage}
            onRequestReplaceImage={onRequestReplaceImage}
            onDeleteImage={onDeleteExistingImage}
          />
        )}

        {/* Existing PDF Text Detection & Editing Layer (Phase 7.1 & 7.2) */}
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
              setOpenEditTrigger(0);
              setOpenStyleTrigger(0);
              if (block) {
                handleSelectImage(null);
                onSelectAnnotation(null);
              }
            }}
            textEdits={textEdits}
            capabilitiesByBlockId={capabilitiesByBlockId}
            onMoveTextBlock={onMoveTextBlock}
            onDeleteTextBlock={onDeleteTextBlock}
            onRequestEditBlock={(block) => {
              handleSelectBlock(block);
              handleSelectImage(null);
              onSelectAnnotation(null);
              setOpenStyleTrigger(0);
              setOpenEditTrigger((n) => n + 1);
            }}
            onRequestStyleBlock={(block) => {
              handleSelectBlock(block);
              handleSelectImage(null);
              onSelectAnnotation(null);
              setOpenEditTrigger(0);
              setOpenStyleTrigger((n) => n + 1);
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
                handleSelectImage(null);
                setOpenEditTrigger(0);
                setOpenStyleTrigger(0);
              }
            }}
            onAddAnnotation={onAddAnnotation}
            onUpdateAnnotation={onUpdateAnnotation}
            onDeleteAnnotation={onDeleteAnnotation}
            imageInputRef={imageInputRef}
          />
        )}
      </div>

      {/* Selected Text Properties & Editing Panel (Phase 7.1 & 7.2) */}
      {selectedTextBlock && !activeBlockEdit?.isDeleted && (
        <div className="sticky bottom-4 z-30 mt-4 w-full max-w-2xl px-2">
          <TextPropertiesPanel
            selectedBlock={selectedTextBlock}
            onDeselect={() => {
              handleSelectBlock(null);
              setOpenEditTrigger(0);
              setOpenStyleTrigger(0);
            }}
            activeEdit={activeBlockEdit}
            capability={capabilitiesByBlockId[selectedTextBlock.id] ?? null}
            openEditTrigger={openEditTrigger}
            openStyleTrigger={openStyleTrigger}
            onEditText={onEditTextBlock}
            onDeleteBlock={onDeleteTextBlock}
            onMoveBlock={onMoveTextBlock}
            onStyleBlock={onStyleTextBlock}
            onRevertBlock={onRevertTextBlock}
            className="shadow-2xl max-h-[45vh] overflow-y-auto"
          />
        </div>
      )}

      {/* Selected Existing PDF Image Properties Panel */}
      {selectedImageItem && !activeImageEdit?.isDeleted && (
        <div className="sticky bottom-4 z-30 mt-4 w-full max-w-2xl px-2">
          <ImagePropertiesPanel
            selectedImage={selectedImageItem}
            onDeselect={() => handleSelectImage(null)}
            activeEdit={activeImageEdit}
            onMoveOrResize={onMoveOrResizeImage}
            onToggleAspectLock={onToggleImageAspectLock}
            onRequestReplace={onRequestReplaceImage}
            onDelete={onDeleteExistingImage}
            onRevert={onRevertExistingImage}
            className="shadow-2xl max-h-[45vh] overflow-y-auto"
          />
        </div>
      )}

      <div className="mt-4 text-[11px] text-neutral-500 flex items-center gap-2">
        <FileText className="w-3.5 h-3.5" />
        <span>
          Page {currentPage.pageNumber} ({Math.round(currentPage.dimensions.width)} ×{" "}
          {Math.round(currentPage.dimensions.height)} pt)
          {currentPage.rotation > 0 && ` • Rotated ${currentPage.rotation}°`}
          {pendingPageStreamEditCount > 0 &&
            ` • ${pendingPageStreamEditCount} stream ${
              pendingPageStreamEditCount === 1 ? "edit" : "edits"
            } pending`}
        </span>
      </div>
    </main>
  );
}
