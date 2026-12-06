"use client";

import * as React from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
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
  PageRotation,
  ToolSettings,
} from "@/types/pdf";
import { isEditableTarget } from "@/lib/pdf/shortcuts";
import { getPageUid, matchesPageKey } from "@/lib/pdf/page-operations";
import { ensurePdfWorker } from "@/lib/pdf/load-pdf";
import { renderPDFPageToCanvas } from "@/lib/pdf/render-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import {
  hasStyleChanges,
  type EditingCapability,
} from "@/lib/pdf/editing-engine";
import {
  runAnalyzePageContent,
  runBuildSinglePagePreviewPdf,
  runExportModifiedPDF,
} from "@/lib/pdf/worker-client";
import { Button } from "@/components/ui/button";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { FormFieldsPanel } from "@/components/editor/form-fields-panel";
import type { EditorFormField, FormEdits, FormFieldValue } from "@/lib/pdf/form-fields";
import { ImageLayer } from "@/components/editor/image-layer";
import { ImagePropertiesPanel } from "@/components/editor/image-properties-panel";
import { SearchHighlightLayer } from "@/components/editor/search-highlight-layer";
import { SelectableTextOverlay } from "@/components/editor/selectable-text-overlay";
import type { PdfSearchMatch } from "@/lib/pdf/search";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";

export type CanvasFitMode = "none" | "width" | "page";

/**
 * Computes container-aware zoom for Fit Width or Fit Page, respecting page rotation
 * (90°/270° swaps visual width and height) and canvas horizontal/vertical padding.
 */
export function computeFitZoom(
  mode: Exclude<CanvasFitMode, "none">,
  containerWidth: number,
  containerHeight: number,
  pageWidth: number,
  pageHeight: number,
  rotation: PageRotation = 0,
  paddingPx: number = 64
): number {
  const effectiveWidth =
    rotation === 90 || rotation === 270 ? pageHeight : pageWidth;
  const effectiveHeight =
    rotation === 90 || rotation === 270 ? pageWidth : pageHeight;

  if (containerWidth <= 0 || effectiveWidth <= 0 || effectiveHeight <= 0) {
    return 1;
  }

  const availW = Math.max(80, containerWidth - paddingPx);
  const availH = Math.max(80, containerHeight - paddingPx);

  const rawScale =
    mode === "width"
      ? availW / effectiveWidth
      : Math.min(availW / effectiveWidth, availH / effectiveHeight);

  const clamped = Math.max(0.25, Math.min(3.0, rawScale));
  return Math.round(clamped * 100) / 100;
}

/**
 * Validates user input in the "Page [X] of N" jump input.
 */
export function validatePageJumpInput(
  rawValue: string,
  totalPages: number
): { valid: boolean; pageIndex?: number; error?: string } {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, error: "Enter a valid page number." };
  }
  const pageNumber = Number.parseInt(trimmed, 10);
  if (Number.isNaN(pageNumber) || pageNumber < 1 || pageNumber > totalPages) {
    return {
      valid: false,
      error: `Page must be between 1 and ${totalPages}.`,
    };
  }
  return { valid: true, pageIndex: pageNumber - 1 };
}

export interface EditorCanvasAreaProps {
  document: PDFDocumentMetadata | null;
  pdfDocProxy: PDFDocumentProxy | null;
  rawBytes?: Uint8Array | null;
  pages: PDFPageInfo[];
  selectedPageIndex: number;
  zoom: number;
  fitToWidth: boolean;
  fitMode?: CanvasFitMode;
  onComputedZoomChange?: (zoom: number) => void;
  activeTool: EditorTool;
  toolSettings: ToolSettings;
  annotations: Annotation[];
  formFields?: EditorFormField[];
  formEdits?: FormEdits;
  onFormFieldChange?: (name: string, value: FormFieldValue) => void;
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  selectedTextBlock?: PDFTextBlock | null;
  onSelectTextBlock?: (block: PDFTextBlock | null) => void;
  textEdits?: ExistingTextEdit[];
  onEditTextBlock?: (block: PDFTextBlock, newText: string, styleUpdate?: ExistingTextStyleEdit) => void;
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
  searchMatches?: PdfSearchMatch[];
  activeSearchMatchId?: string | null;
}

const EMPTY_TEXT_EDITS: ExistingTextEdit[] = [];
const EMPTY_IMAGE_EDITS: ExistingImageEdit[] = [];
const EMPTY_SEARCH_MATCHES: PdfSearchMatch[] = [];
const EMPTY_FORM_FIELDS: EditorFormField[] = [];

export function EditorCanvasArea({
  document,
  pdfDocProxy,
  rawBytes,
  pages,
  selectedPageIndex,
  zoom,
  fitToWidth,
  fitMode,
  onComputedZoomChange,
  activeTool,
  toolSettings,
  annotations,
  formFields = EMPTY_FORM_FIELDS,
  formEdits,
  onFormFieldChange,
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
  searchMatches = EMPTY_SEARCH_MATCHES,
  activeSearchMatchId = null,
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
  const previousToolRef = React.useRef(activeTool);

  const [openEditTrigger, setOpenEditTrigger] = React.useState(0);
  const [openStyleTrigger, setOpenStyleTrigger] = React.useState(0);
  const [currentPageProxy, setCurrentPageProxy] = React.useState<PDFPageProxy | null>(null);
  const [pageTextBlocks, setPageTextBlocks] = React.useState<PDFTextBlock[]>([]);
  const [pageImages, setPageImages] = React.useState<PDFImageItem[]>([]);
  const [capabilitiesByBlockId, setCapabilitiesByBlockId] = React.useState<
    Record<string, EditingCapability>
  >({});

  const isDocumentLoaded = !!document && pages.length > 0 && !!pdfDocProxy;
  const currentPage = pages[selectedPageIndex] || pages[0];
  const currentPageFields = React.useMemo(
    () => formFields.filter((field) => field.pages.includes(currentPage?.pageIndex)),
    [formFields, currentPage?.pageIndex]
  );
  const currentPageFormEdits = React.useMemo(() => {
    if (!formEdits?.size) return undefined;
    const edits = new Map<string, FormFieldValue>();
    for (const field of currentPageFields) {
      const value = formEdits.get(field.name);
      if (value !== undefined) edits.set(field.name, value);
    }
    return edits.size ? edits : undefined;
  }, [formEdits, currentPageFields]);

  const effectiveFitMode: CanvasFitMode =
    fitMode ?? (fitToWidth ? "width" : "none");

  const latestZoomRef = React.useRef(zoom);
  const onComputedZoomChangeRef = React.useRef(onComputedZoomChange);
  React.useEffect(() => {
    latestZoomRef.current = zoom;
    onComputedZoomChangeRef.current = onComputedZoomChange;
  });

  // Track Hand tool mouse drag-to-pan (native touch scroll remains enabled via touch-action: pan-x pan-y)
  const [isPanning, setIsPanning] = React.useState(false);

  // Page jump box draft & validation error
  const [pageDraftState, setPageDraftState] = React.useState<{
    pageNumber: number;
    value: string;
  } | null>(null);
  const [pageJumpError, setPageJumpError] = React.useState<string | null>(null);

  const pageJumpValue =
    currentPage &&
    pageDraftState &&
    pageDraftState.pageNumber === currentPage.pageNumber
      ? pageDraftState.value
      : String(currentPage?.pageNumber ?? 1);

  // Fit-to-width & Fit-to-page ResizeObserver with debounce + threshold to prevent scrollbar feedback loops
  React.useEffect(() => {
    if (
      !isDocumentLoaded ||
      !currentPage ||
      effectiveFitMode === "none" ||
      !containerRef.current
    ) {
      return;
    }

    const el = containerRef.current;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const applyMeasuredFit = () => {
      if (disposed) return;
      const { clientWidth, clientHeight } = el;
      if (clientWidth <= 0 || clientHeight <= 0) return;

      const { paddingLeft, paddingRight } = window.getComputedStyle(el);
      const paddingPx = (parseFloat(paddingLeft) || 0) + (parseFloat(paddingRight) || 0) + 2;
      const computed = computeFitZoom(
        effectiveFitMode,
        clientWidth,
        clientHeight,
        currentPage.dimensions.width,
        currentPage.dimensions.height,
        currentPage.rotation,
        paddingPx
      );

      if (Math.abs(computed - latestZoomRef.current) >= 0.01) {
        onComputedZoomChangeRef.current?.(computed);
      }
    };

    applyMeasuredFit();

    if (typeof ResizeObserver === "undefined") {
      return () => {
        disposed = true;
      };
    }

    const observer = new ResizeObserver(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applyMeasuredFit, 50);
    });
    observer.observe(el);

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [
    isDocumentLoaded,
    currentPage,
    effectiveFitMode,
  ]);

  const selectableViewportTransform = React.useMemo(() => {
    if (
      !currentPage ||
      !currentPageProxy ||
      typeof currentPageProxy.getViewport !== "function"
    ) {
      return null;
    }
    try {
      const vp = currentPageProxy.getViewport({
        scale: zoom,
        rotation: currentPage.rotation,
      });
      return Array.isArray(vp?.transform) ? vp.transform : null;
    } catch {
      return null;
    }
  }, [currentPageProxy, currentPage, zoom]);

  const handlePanPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (activeTool !== "hand" || !containerRef.current) return;
    // Allow native touch gestures to scroll naturally on touch devices
    if (e.pointerType === "touch" || e.button !== 0) return;

    const scrollContainer = containerRef.current;
    const startX = e.clientX;
    const startY = e.clientY;
    const startScrollLeft = scrollContainer.scrollLeft;
    const startScrollTop = scrollContainer.scrollTop;

    setIsPanning(true);

    const handleWindowMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      scrollContainer.scrollLeft = startScrollLeft - dx;
      scrollContainer.scrollTop = startScrollTop - dy;
    };

    const handleWindowUp = () => {
      setIsPanning(false);
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", handleWindowUp);
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", handleWindowUp);
  };

  const currentPageEdits = React.useMemo(() => {
    if (!currentPage) return [];
    return textEdits.filter(
      (e) =>
        matchesPageKey(e, currentPage) &&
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
      if (!matchesPageKey(e, currentPage)) return false;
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
      if (
        !pdfDocProxy ||
        !currentPage ||
        currentPage.sourceType === "blank" ||
        currentPage.pageIndex < 0
      ) {
        if (isMounted) {
          setCurrentPageProxy(null);
          setPageTextBlocks([]);
          setPageImages([]);
          setCapabilitiesByBlockId({});
        }
        return;
      }

      try {
        const pageProxy = await pdfDocProxy.getPage(currentPage.pageIndex + 1);
        const result = await extractPageText(pageProxy, currentPage.pageIndex);
        if (!isMounted) return;
        setCurrentPageProxy(pageProxy);
        setPageTextBlocks(result.blocks);

        if (rawBytes && rawBytes.byteLength > 0) {
          const analysis = await runAnalyzePageContent(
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

  // End the selection when leaving the page or the Select tool.
  React.useEffect(() => {
    const pageChanged = prevPageIndexRef.current !== selectedPageIndex;
    const leftSelectTool = previousToolRef.current === "select" && activeTool !== "select";
    prevPageIndexRef.current = selectedPageIndex;
    previousToolRef.current = activeTool;
    if (!pageChanged && !leftSelectTool) return;
    handleSelectBlockRef.current(null);
    handleSelectImageRef.current(null);
    setOpenEditTrigger(0);
    setOpenStyleTrigger(0);
  }, [activeTool, selectedPageIndex]);

  const renderGenerationRef = React.useRef(0);
  const lastRenderContextRef = React.useRef<string>("");
  const latestPreviewInputsRef = React.useRef({
    rawBytes,
    currentPage,
    currentPageEdits,
    currentPageImageEdits,
    currentPageFormEdits,
    zoom,
  });
  React.useEffect(() => {
    latestPreviewInputsRef.current = {
      rawBytes,
      currentPage,
      currentPageEdits,
      currentPageImageEdits,
      currentPageFormEdits,
      zoom,
    };
  });

  // Render current page (debounced live preview rebuilds when stream edits change; cancels stale builds)
  React.useEffect(() => {
    if (!isDocumentLoaded || !pdfDocProxy || !canvasRef.current || !currentPage) {
      return;
    }

    let isMounted = true;
    let previewDocProxy: PDFDocumentProxy | null = null;
    let activeLoadingTask: { destroy?: () => Promise<void> } | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const pageContextKey = `${getPageUid(currentPage)}:${currentPage.rotation}:${zoom}`;
    const hasStreamEdits =
      currentPage.sourceType !== "blank" &&
      currentPage.pageIndex >= 0 &&
      (currentPageEdits.length > 0 || currentPageImageEdits.length > 0 || !!currentPageFormEdits) &&
      !!rawBytes &&
      rawBytes.byteLength > 0;
    const shouldDebounce =
      hasStreamEdits && lastRenderContextRef.current === pageContextKey;
    lastRenderContextRef.current = pageContextKey;

    const myGen = ++renderGenerationRef.current;

    const runRender = async () => {
      if (!isMounted || renderGenerationRef.current !== myGen || !canvasRef.current) {
        return;
      }

      const latest = latestPreviewInputsRef.current;
      const latestPage = latest.currentPage;
      if (!latestPage || !canvasRef.current) return;

      setIsRendering(true);
      setRenderError(null);

      try {
        const isBlankPage =
          latestPage.sourceType === "blank" || latestPage.pageIndex < 0;

        if (isBlankPage) {
          const canvas = canvasRef.current;
          const isRotated =
            latestPage.rotation === 90 || latestPage.rotation === 270;
          const baseW = isRotated
            ? latestPage.dimensions.height
            : latestPage.dimensions.width;
          const baseH = isRotated
            ? latestPage.dimensions.width
            : latestPage.dimensions.height;
          const displayW = Math.max(1, Math.floor(baseW * (latest.zoom || 1)));
          const displayH = Math.max(1, Math.floor(baseH * (latest.zoom || 1)));
          const outputScale =
            typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

          canvas.width = Math.floor(displayW * outputScale);
          canvas.height = Math.floor(displayH * outputScale);
          canvas.style.width = `${displayW}px`;
          canvas.style.height = `${displayH}px`;

          const ctx = canvas.getContext?.("2d");
          if (ctx) {
            ctx.save();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
          }

          if (isMounted && renderGenerationRef.current === myGen) {
            setIsRendering(false);
          }
          return;
        }

        const useMutatedPreview =
          (latest.currentPageEdits.length > 0 ||
            latest.currentPageImageEdits.length > 0 ||
            !!latest.currentPageFormEdits) &&
          !!latest.rawBytes &&
          latest.rawBytes.byteLength > 0;

        if (useMutatedPreview && latest.rawBytes) {
          ensurePdfWorker();
          const previewBytes = latest.currentPageFormEdits
            ? await runExportModifiedPDF({
                originalBytes: latest.rawBytes,
                pages: [latestPage],
                textEdits: latest.currentPageEdits,
                imageEdits: latest.currentPageImageEdits,
                formEdits: latest.currentPageFormEdits,
                flattenForms: true,
              })
            : await runBuildSinglePagePreviewPdf(
                latest.rawBytes,
                latestPage.pageIndex,
                latest.currentPageEdits,
                latestPage.rotation,
                latest.currentPageImageEdits
              );
          if (
            !isMounted ||
            renderGenerationRef.current !== myGen ||
            !canvasRef.current
          ) {
            return;
          }

          const loadingTask = pdfjsLib.getDocument({
            data: previewBytes.slice(),
            isEvalSupported: false,
            useSystemFonts: true,
            stopAtErrors: false,
          });
          activeLoadingTask = loadingTask;
          previewDocProxy = await loadingTask.promise;
          if (
            !isMounted ||
            renderGenerationRef.current !== myGen ||
            !canvasRef.current
          ) {
            await previewDocProxy.destroy().catch(() => {});
            previewDocProxy = null;
            return;
          }

          await renderPDFPageToCanvas(previewDocProxy, 1, canvasRef.current, {
            scale: latest.zoom,
            rotation: latestPage.rotation,
          });
        } else {
          await renderPDFPageToCanvas(
            pdfDocProxy,
            latestPage.pageIndex + 1,
            canvasRef.current,
            {
              scale: latest.zoom,
              rotation: latestPage.rotation,
            }
          );
        }

        if (isMounted && renderGenerationRef.current === myGen) {
          setIsRendering(false);
        }
      } catch (err: unknown) {
        if (!isMounted || renderGenerationRef.current !== myGen) return;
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

    if (shouldDebounce) {
      debounceTimer = setTimeout(() => {
        runRender();
      }, 120);
    } else {
      runRender();
    }

    return () => {
      isMounted = false;
      renderGenerationRef.current += 1;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      if (activeLoadingTask?.destroy) {
        activeLoadingTask.destroy().catch(() => {});
      }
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
    currentPageFormEdits,
    zoom,
  ]);

  // Keyboard navigation for pages
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isDocumentLoaded) return;
      if (isEditableTarget(e.target)) {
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
            matchesPageKey(e, currentPage) && e.blockId === selectedTextBlock.id
        ) ?? null
      : null;

  const activeImageEdit =
    selectedImageItem && currentPage
      ? imageEdits.find(
          (e) =>
            matchesPageKey(e, currentPage) && e.imageId === selectedImageItem.id
        ) ?? null
      : null;

  const showTextProperties =
    activeTool === "select" && selectedTextBlock && !activeBlockEdit?.isDeleted;
  const showImageProperties =
    activeTool === "select" && selectedImageItem && !activeImageEdit?.isDeleted;

  const pendingPageStreamEditCount =
    currentPageEdits.length + currentPageImageEdits.length;

  const handlePageJumpCommit = () => {
    const result = validatePageJumpInput(pageJumpValue, pages.length);
    if (!result.valid || result.pageIndex === undefined) {
      setPageJumpError(result.error ?? "Invalid page number.");
      return;
    }
    setPageJumpError(null);
    setPageDraftState(null);
    if (result.pageIndex !== selectedPageIndex) {
      onPageChange(result.pageIndex);
    }
  };

  // Active Document View
  return (
    <main
      id="main-content"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          ref={containerRef}
          role="region"
          aria-label="PDF view"
          tabIndex={0}
          onPointerDown={handlePanPointerDown}
          onClick={(event) => {
            if (
              activeTool === "select" &&
              (event.target === event.currentTarget || event.target === canvasRef.current)
            ) {
              if (selectedTextBlock) {
                handleSelectBlock(null);
                setOpenEditTrigger(0);
                setOpenStyleTrigger(0);
              }
              if (selectedImageItem) handleSelectImage(null);
            }
          }}
          style={{
            scrollbarGutter: "stable",
            touchAction: activeTool === "hand" ? "pan-x pan-y" : undefined,
          }}
          className={`relative flex min-h-0 min-w-0 flex-1 flex-col items-center-safe overflow-auto bg-neutral-200/70 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:p-8 dark:bg-neutral-950 ${
            activeTool === "copy" ? "select-text" : "select-none"
          } ${
            activeTool === "hand" ? (isPanning ? "cursor-grabbing" : "cursor-grab") : ""
          }`}
        >
          {/* Render Error */}
          {renderError && (
            <div className="mb-4 flex items-center gap-2 p-3 text-xs text-red-700 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{renderError}</span>
            </div>
          )}

          {currentPageFields.length > 0 && onFormFieldChange && (
            <FormFieldsPanel
              fields={currentPageFields}
              edits={formEdits}
              onChange={onFormFieldChange}
            />
          )}

          {/* Document Page Canvas Container with Interactive Text & Annotation Layers */}
          <div className="relative shrink-0 shadow-2xl bg-white dark:bg-neutral-900 rounded-xs border border-neutral-300 dark:border-neutral-800 transition-all duration-75">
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

            {/* Document Text Search Highlight Layer */}
            {currentPage && currentPage.sourceType !== "blank" && currentPage.pageIndex >= 0 && (
              <SearchHighlightLayer
                matches={searchMatches.filter(
                  (m) => m.pageIndex === currentPage.pageIndex
                )}
                activeMatchId={activeSearchMatchId}
                dimensions={currentPage.dimensions}
                rotation={currentPage.rotation}
                zoom={zoom}
              />
            )}

            {/* Existing PDF Embedded Image Detection & Editing Layer */}
            {currentPage && (
              <ImageLayer
                pageUid={getPageUid(currentPage)}
                pageSourceType={currentPage.sourceType}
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
                pageUid={getPageUid(currentPage)}
                pageSourceType={currentPage.sourceType}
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

            {/* Selectable Text Overlay (Copy Text mode: native drag-select & Copy button) */}
            {currentPage && (
              <SelectableTextOverlay
                active={activeTool === "copy"}
                pageUid={getPageUid(currentPage)}
                pageSourceType={currentPage.sourceType}
                pageIndex={currentPage.pageIndex}
                dimensions={currentPage.dimensions}
                rotation={currentPage.rotation}
                zoom={zoom}
                blocks={pageTextBlocks}
                textEdits={textEdits}
                viewportTransform={selectableViewportTransform}
              />
            )}

            {/* Interactive Annotation Overlay Layer */}
            {currentPage && (
              <AnnotationLayer
                pageUid={getPageUid(currentPage)}
                pageSourceType={currentPage.sourceType}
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
        </div>

        {(showTextProperties || showImageProperties) && (
          <aside
            aria-label="Editing properties"
            className="max-h-[min(28dvh,16rem)] shrink-0 overflow-auto overscroll-contain border-t border-neutral-200 bg-neutral-50 p-2 lg:max-h-none lg:w-[clamp(18rem,33%,24rem)] lg:border-t-0 lg:border-l lg:p-3 dark:border-neutral-800 dark:bg-neutral-950"
          >
            {showTextProperties && (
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
                className="shadow-none"
              />
            )}

            {showImageProperties && (
              <ImagePropertiesPanel
                selectedImage={selectedImageItem}
                onDeselect={() => handleSelectImage(null)}
                activeEdit={activeImageEdit}
                onMoveOrResize={onMoveOrResizeImage}
                onToggleAspectLock={onToggleImageAspectLock}
                onRequestReplace={onRequestReplaceImage}
                onDelete={onDeleteExistingImage}
                onRevert={onRevertExistingImage}
                className="shadow-none"
              />
            )}
          </aside>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-t border-neutral-200 bg-white px-2 sm:px-4 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex min-w-0 items-center gap-2 py-1 text-xs text-neutral-600 dark:text-neutral-300">
          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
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
        <nav aria-label="PDF page navigation" className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2">
          <div className="flex items-center gap-1 text-xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={selectedPageIndex <= 0}
              onClick={() => {
                setPageDraftState(null);
                setPageJumpError(null);
                onPageChange(selectedPageIndex - 1);
              }}
              aria-label="Previous Page"
              className="size-11 shrink-0 p-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handlePageJumpCommit();
              }}
              className="flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300 px-1"
            >
              <span>Page</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Jump to page"
                value={pageJumpValue}
                onChange={(e) => {
                  setPageDraftState({
                    pageNumber: currentPage.pageNumber,
                    value: e.target.value,
                  });
                  if (pageJumpError) setPageJumpError(null);
                }}
                onBlur={handlePageJumpCommit}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setPageDraftState(null);
                    setPageJumpError(null);
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
                className={`h-8 w-11 text-center font-mono text-xs px-1 py-0.5 rounded-md border bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 ${
                  pageJumpError
                    ? "border-red-500 focus:ring-red-500"
                    : "border-neutral-300 dark:border-neutral-700 focus:ring-blue-500"
                }`}
              />
              <span>of {pages.length}</span>
            </form>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={selectedPageIndex >= pages.length - 1}
              onClick={() => {
                setPageDraftState(null);
                setPageJumpError(null);
                onPageChange(selectedPageIndex + 1);
              }}
              aria-label="Next Page"
              className="size-11 shrink-0 p-0"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {pageJumpError && (
            <div
              role="alert"
              className="px-2.5 py-0.5 rounded-md bg-red-600 text-white text-[11px] font-medium shadow-sm"
            >
              {pageJumpError}
            </div>
          )}
        </nav>
      </footer>
    </main>
  );
}
