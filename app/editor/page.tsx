"use client";

import * as React from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { EditorTopBar } from "@/components/editor/top-bar";
import { EditorSidebar } from "@/components/editor/sidebar";
import {
  EditorToolbar,
  defaultToolSettings,
} from "@/components/editor/toolbar";
import {
  CanvasFitMode,
  EditorCanvasArea,
} from "@/components/editor/canvas-area";
import { ShortcutsDialog } from "@/components/editor/shortcuts-dialog";
import { ExportDialog } from "@/components/editor/export-dialog";
import { SearchBar } from "@/components/editor/search-bar";
import {
  isEditableTarget,
  resolveEditorShortcut,
} from "@/lib/pdf/shortcuts";
import { searchDocumentText, type PdfSearchMatch } from "@/lib/pdf/search";
import { StatusMessage } from "@/components/ui/status-message";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogCloseButton,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { GlobalDropOverlay } from "@/components/upload/global-drop-overlay";
import { getAndClearPendingPdfFile } from "@/lib/pdf/pending-file";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import {
  rotatePage,
  reorderPages,
  deletePage,
  insertBlankPage,
  duplicatePageBundle,
  getPageUid,
  matchesPageKey,
} from "@/lib/pdf/page-operations";
import {
  savePdfBytes,
  sanitizePdfFilename,
  type PdfExportOptions,
} from "@/lib/pdf/save-file";
import { printPdfBytes } from "@/lib/pdf/print-pdf";
import { adjustTextColorRanges } from "@/lib/pdf/text-color-ranges";
import { runExportModifiedPDF } from "@/lib/pdf/worker-client";
import { readFormFields, type EditorFormField, type FormEdits, type FormFieldValue } from "@/lib/pdf/form-fields";
import {
  generateAnnotationId,
  getAnnotationTimestamp,
} from "@/lib/pdf/annotations";
import {
  clearImageAssetStore,
  createImageAssetStore,
  dehydrateHistorySnapshot,
  rehydrateHistorySnapshot,
  type DehydratedEditorHistorySnapshot,
  type ImageAssetStore,
} from "@/lib/pdf/history-assets";
import {
  Annotation,
  EditorTool,
  ExistingImageEdit,
  ExistingTextEdit,
  ExistingTextStyleEdit,
  ImageAnnotation,
  PDFDocumentMetadata,
  PDFImageBounds,
  PDFImageItem,
  PDFPageInfo,
  PDFTextBlock,
  ToolSettings,
} from "@/types/pdf";

const SUCCESS_NOTICE_DURATION_MS = 1500;

function toEmbeddableDataUrl(
  rawDataUrl: string,
  mimeType: string,
  imgEl: HTMLImageElement
): string {
  const lower = mimeType.toLowerCase();
  if (lower === "image/png" || lower === "image/jpeg" || lower === "image/jpg") {
    return rawDataUrl;
  }
  const canvas = window.document.createElement("canvas");
  canvas.width = imgEl.naturalWidth || 100;
  canvas.height = imgEl.naturalHeight || 100;
  const ctx = canvas.getContext("2d");
  if (!ctx) return rawDataUrl;
  ctx.drawImage(imgEl, 0, 0);
  return canvas.toDataURL("image/png");
}

export default function EditorPage() {
  const [document, setDocument] = React.useState<PDFDocumentMetadata | null>(
    null
  );
  const [pdfDocProxy, setPdfDocProxy] = React.useState<PDFDocumentProxy | null>(
    null
  );
  const [rawBytes, setRawBytes] = React.useState<Uint8Array | null>(null);
  const [pages, setPages] = React.useState<PDFPageInfo[]>([]);
  const [selectedPageIndex, setSelectedPageIndex] = React.useState<number>(0);
  const [activeTool, setActiveTool] = React.useState<EditorTool>("select");
  const [toolSettings, setToolSettings] =
    React.useState<ToolSettings>(defaultToolSettings);
  const [annotations, setAnnotations] = React.useState<Annotation[]>([]);
  const [textEdits, setTextEdits] = React.useState<ExistingTextEdit[]>([]);
  const [imageEdits, setImageEdits] = React.useState<ExistingImageEdit[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = React.useState<
    string | null
  >(null);
  const [selectedTextBlock, setSelectedTextBlock] = React.useState<
    PDFTextBlock | null
  >(null);
  const [selectedImageItem, setSelectedImageItem] = React.useState<
    PDFImageItem | null
  >(null);

  const [zoom, setZoom] = React.useState<number>(1.0);
  const [fitMode, setFitMode] = React.useState<CanvasFitMode>("none");
  const fitToWidth = fitMode === "width";
  const [shortcutsDialogOpen, setShortcutsDialogOpen] = React.useState(false);

  // Document text search (P04)
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchCaseSensitive, setSearchCaseSensitive] = React.useState(false);
  const [searchWholeWord, setSearchWholeWord] = React.useState(false);
  const [searchMatches, setSearchMatches] = React.useState<PdfSearchMatch[]>([]);
  const [activeMatchIndex, setActiveMatchIndex] = React.useState<number>(-1);
  const [isSearching, setIsSearching] = React.useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = React.useState<boolean>(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] =
    React.useState<boolean>(false);
  const [isLoadingDocument, setIsLoadingDocument] =
    React.useState<boolean>(false);
  const [isExporting, setIsExporting] = React.useState<boolean>(false);
  const [isExtractingPages, setIsExtractingPages] = React.useState<boolean>(false);
  const [isPrinting, setIsPrinting] = React.useState<boolean>(false);
  const isExportingRef = React.useRef<boolean>(false);
  const isPrintingRef = React.useRef<boolean>(false);
  const handlePrintRef = React.useRef<(() => void) | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
    dismissAfterMs?: number;
  } | null>(null);

  React.useEffect(() => {
    if (statusNotice?.dismissAfterMs === undefined) return;
    const timer = window.setTimeout(() => {
      setStatusNotice((current) => (current === statusNotice ? null : current));
    }, statusNotice.dismissAfterMs);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // Undo / Redo history stacks for page and annotation operations (deduplicated image assets)
  const imageAssetStoreRef = React.useRef<ImageAssetStore>(createImageAssetStore());
  const [undoStack, setUndoStack] = React.useState<
    DehydratedEditorHistorySnapshot[]
  >([]);
  const [redoStack, setRedoStack] = React.useState<
    DehydratedEditorHistorySnapshot[]
  >([]);
  const [formFields, setFormFields] = React.useState<EditorFormField[]>([]);
  const [formEdits, setFormEdits] = React.useState<FormEdits>(() => new Map());

  React.useEffect(() => {
    if (!pdfDocProxy) return;
    let current = true;
    void readFormFields(pdfDocProxy).then(
      (fields) => { if (current) setFormFields(fields); },
      () => { if (current) setFormFields([]); }
    );
    return () => { current = false; };
  }, [pdfDocProxy]);

  // Unsaved changes confirmation dialog & Save As export dialog
  const [confirmDialogOpen, setConfirmDialogOpen] = React.useState(false);
  const [isExportDialogOpen, setIsExportDialogOpen] = React.useState(false);
  const [pendingAction, setPendingAction] = React.useState<
    { type: "open"; file: File } | { type: "close" } | null
  >(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
  const replaceImageInputRef = React.useRef<HTMLInputElement>(null);
  const replacingImageTargetRef = React.useRef<PDFImageItem | null>(null);
  const activeProxyRef = React.useRef<PDFDocumentProxy | null>(null);

  // Sync ref with state
  React.useEffect(() => {
    activeProxyRef.current = pdfDocProxy;
  }, [pdfDocProxy]);

  // Clean disposal on unmount
  React.useEffect(() => {
    return () => {
      if (activeProxyRef.current) {
        try {
          activeProxyRef.current.destroy();
        } catch {
          // Ignore destruction on unmount
        }
      }
    };
  }, []);

  // Warn user before leaving page if unsaved changes exist
  React.useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleUndo = React.useCallback(() => {
    setUndoStack((currentUndo) => {
      if (currentUndo.length === 0) return currentUndo;
      const store = imageAssetStoreRef.current;
      const previous = rehydrateHistorySnapshot(
        currentUndo[currentUndo.length - 1],
        store
      );
      const dehydratedCurrent = dehydrateHistorySnapshot(
        { pages, annotations, textEdits, imageEdits, formEdits },
        store
      );
      setRedoStack((currentRedo) => [...currentRedo, dehydratedCurrent]);
      setPages(previous.pages);
      setAnnotations(previous.annotations);
      setTextEdits(previous.textEdits);
      setImageEdits(previous.imageEdits);
      setFormEdits(previous.formEdits ?? new Map());
      setSelectedPageIndex((prev) =>
        Math.max(0, Math.min(prev, Math.max(0, previous.pages.length - 1)))
      );
      setHasUnsavedChanges(true);
      return currentUndo.slice(0, currentUndo.length - 1);
    });
  }, [pages, annotations, textEdits, imageEdits, formEdits]);

  const handleRedo = React.useCallback(() => {
    setRedoStack((currentRedo) => {
      if (currentRedo.length === 0) return currentRedo;
      const store = imageAssetStoreRef.current;
      const next = rehydrateHistorySnapshot(
        currentRedo[currentRedo.length - 1],
        store
      );
      const dehydratedCurrent = dehydrateHistorySnapshot(
        { pages, annotations, textEdits, imageEdits, formEdits },
        store
      );
      setUndoStack((currentUndo) => [...currentUndo, dehydratedCurrent]);
      setPages(next.pages);
      setAnnotations(next.annotations);
      setTextEdits(next.textEdits);
      setImageEdits(next.imageEdits);
      setFormEdits(next.formEdits ?? new Map());
      setSelectedPageIndex((prev) =>
        Math.max(0, Math.min(prev, Math.max(0, next.pages.length - 1)))
      );
      setHasUnsavedChanges(true);
      return currentRedo.slice(0, currentRedo.length - 1);
    });
  }, [pages, annotations, textEdits, imageEdits, formEdits]);

  const handleZoomIn = React.useCallback(() => {
    setFitMode("none");
    setZoom((prev) => Math.min(Number((prev + 0.1).toFixed(2)), 3.0));
  }, []);

  const handleZoomOut = React.useCallback(() => {
    setFitMode("none");
    setZoom((prev) => Math.max(Number((prev - 0.1).toFixed(2)), 0.25));
  }, []);

  const handleFitToWidth = React.useCallback(() => {
    setFitMode("width");
  }, []);

  const handleFitToPage = React.useCallback(() => {
    setFitMode("page");
  }, []);

  const handleResetZoom = React.useCallback(() => {
    setFitMode("none");
    setZoom(1.0);
  }, []);

  const selectedPageIndexRef = React.useRef(selectedPageIndex);
  React.useEffect(() => {
    selectedPageIndexRef.current = selectedPageIndex;
  });

  // Run document-wide lazy search whenever query, options, edits, or page order change
  React.useEffect(() => {
    if (!isSearchOpen || !pdfDocProxy || searchQuery.length === 0) {
      const clearTimer = setTimeout(() => {
        setSearchMatches((prev) => (prev.length === 0 ? prev : []));
        setActiveMatchIndex((prev) => (prev === -1 ? prev : -1));
        setIsSearching(false);
      }, 0);
      return () => clearTimeout(clearTimer);
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await searchDocumentText(pdfDocProxy, searchQuery, textEdits, {
          caseSensitive: searchCaseSensitive,
          wholeWord: searchWholeWord,
          signal: controller.signal,
          pagesOrder: pages,
        });
        if (controller.signal.aborted || res.aborted) return;

        setSearchMatches(res.matches);
        if (res.matches.length === 0) {
          setActiveMatchIndex(-1);
        } else {
          const curViewIdx = selectedPageIndexRef.current;
          const onCurrentPageIdx = res.matches.findIndex(
            (m) => m.viewPageIndex === curViewIdx
          );
          const nextActive = onCurrentPageIdx >= 0 ? onCurrentPageIdx : 0;
          setActiveMatchIndex(nextActive);
          if (onCurrentPageIdx < 0) {
            setSelectedPageIndex(res.matches[0].viewPageIndex);
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 80);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    isSearchOpen,
    pdfDocProxy,
    searchQuery,
    searchCaseSensitive,
    searchWholeWord,
    textEdits,
    pages,
  ]);

  const handleNextSearchMatch = React.useCallback(() => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % searchMatches.length;
    setActiveMatchIndex(nextIdx);
    const target = searchMatches[nextIdx];
    if (target) {
      setSelectedPageIndex(target.viewPageIndex);
    }
  }, [searchMatches, activeMatchIndex]);

  const handlePrevSearchMatch = React.useCallback(() => {
    if (searchMatches.length === 0) return;
    const prevIdx =
      (activeMatchIndex - 1 + searchMatches.length) % searchMatches.length;
    setActiveMatchIndex(prevIdx);
    const target = searchMatches[prevIdx];
    if (target) {
      setSelectedPageIndex(target.viewPageIndex);
    }
  }, [searchMatches, activeMatchIndex]);

  const handleCloseSearch = React.useCallback(() => {
    setIsSearchOpen(false);
    setSearchMatches([]);
    setActiveMatchIndex(-1);
    setIsSearching(false);
  }, []);

  // Keyboard shortcuts for Undo/Redo, Ctrl+F search, tool switching, zoom, and shortcuts help
  React.useEffect(() => {
    const isDocOpen = !!document && !!pdfDocProxy;

    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac =
        typeof navigator !== "undefined" &&
        navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const isModifier = isMac ? e.metaKey : e.ctrlKey;

      if (isModifier && e.key.toLowerCase() === "f" && isDocOpen) {
        e.preventDefault();
        setIsSearchOpen(true);
        return;
      }

      if (isModifier && e.key.toLowerCase() === "p" && isDocOpen) {
        e.preventDefault();
        handlePrintRef.current?.();
        return;
      }

      if (isEditableTarget(e.target)) {
        return;
      }

      if (isModifier && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (isModifier && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      const action = resolveEditorShortcut(e);
      if (!action) return;

      if (action === "open-shortcuts") {
        e.preventDefault();
        setShortcutsDialogOpen(true);
        return;
      }

      if (!isDocOpen) return;

      switch (action) {
        case "tool-select":
          e.preventDefault();
          setActiveTool("select");
          break;
        case "tool-hand":
          e.preventDefault();
          setActiveTool("hand");
          break;
        case "tool-copy":
          e.preventDefault();
          setActiveTool("copy");
          break;
        case "tool-text":
          e.preventDefault();
          setActiveTool("text");
          break;
        case "tool-draw":
          e.preventDefault();
          setActiveTool("draw");
          break;
        case "zoom-in":
          e.preventDefault();
          handleZoomIn();
          break;
        case "zoom-out":
          e.preventDefault();
          handleZoomOut();
          break;
        case "zoom-reset":
          e.preventDefault();
          handleResetZoom();
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    document,
    pdfDocProxy,
    handleUndo,
    handleRedo,
    handleZoomIn,
    handleZoomOut,
    handleResetZoom,
  ]);

  const handleOpenFileClick = () => {
    fileInputRef.current?.click();
  };

  /**
   * Safely disposes current PDF resources and resets workspace state.
   */
  const closeCurrentDocument = async () => {
    if (activeProxyRef.current) {
      try {
        await activeProxyRef.current.destroy();
      } catch {
        // Safe disposal
      }
      activeProxyRef.current = null;
    }
    setPdfDocProxy(null);
    setRawBytes(null);
    setDocument(null);
    setPages([]);
    setAnnotations([]);
    setTextEdits([]);
    setImageEdits([]);
    setFormFields([]);
    setFormEdits(new Map());
    setSelectedAnnotationId(null);
    setSelectedTextBlock(null);
    setSelectedImageItem(null);
    clearImageAssetStore(imageAssetStoreRef.current);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedPageIndex(0);
    setZoom(1.0);
    setFitMode("none");
    setHasUnsavedChanges(false);
    setIsSearchOpen(false);
    setSearchQuery("");
    setSearchMatches([]);
    setActiveMatchIndex(-1);
    setIsSearching(false);
  };

  /**
   * Loads a PDF file and extracts document proxy + pages.
   */
  const processSelectedFile = async (file: File) => {
    setIsLoadingDocument(true);
    setStatusNotice(null);

    try {
      // Release previous document resources first
      await closeCurrentDocument();

      const loaded = await loadPDFDocument(file);

      activeProxyRef.current = loaded.pdfDocProxy;
      setPdfDocProxy(loaded.pdfDocProxy);
      setRawBytes(loaded.rawBytes);
      setDocument(loaded.metadata);
      setPages(loaded.pages);
      setAnnotations([]);
      setTextEdits([]);
      setImageEdits([]);
      setSelectedAnnotationId(null);
      setSelectedTextBlock(null);
      setSelectedImageItem(null);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedPageIndex(0);
      setZoom(1.0);
      setHasUnsavedChanges(false);
      if (loaded.warnings && loaded.warnings.length > 0) {
        setStatusNotice({
          type: "warning",
          message: `Loaded "${file.name}" (${loaded.metadata.pageCount} ${
            loaded.metadata.pageCount === 1 ? "page" : "pages"
          }). ${loaded.warnings.join(" ")}`,
        });
      } else {
        setStatusNotice({
          type: "success",
          message: `Successfully loaded "${file.name}" (${loaded.metadata.pageCount} ${
            loaded.metadata.pageCount === 1 ? "page" : "pages"
          }).`,
          dismissAfterMs: SUCCESS_NOTICE_DURATION_MS,
        });
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setStatusNotice({
        type: "error",
        message:
          error?.message ||
          "Failed to load PDF document. Please ensure it is a valid, unencrypted PDF.",
      });
    } finally {
      setIsLoadingDocument(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    e.target.value = "";

    if (hasUnsavedChanges) {
      setPendingAction({ type: "open", file });
      setConfirmDialogOpen(true);
    } else {
      processSelectedFile(file);
    }
  };

  const handleDropzoneFile = (file: File) => {
    if (hasUnsavedChanges) {
      setPendingAction({ type: "open", file });
      setConfirmDialogOpen(true);
    } else {
      processSelectedFile(file);
    }
  };

  // Check for any pending PDF passed from the landing page
  React.useEffect(() => {
    const pending = getAndClearPendingPdfFile();
    if (pending) {
      setTimeout(() => {
        processSelectedFile(pending);
      }, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCloseDocumentRequest = () => {
    if (hasUnsavedChanges) {
      setPendingAction({ type: "close" });
      setConfirmDialogOpen(true);
    } else {
      closeCurrentDocument();
      setStatusNotice({
        type: "info",
        message: "Document closed.",
      });
    }
  };

  const handleConfirmDiscard = () => {
    setConfirmDialogOpen(false);
    if (!pendingAction) return;

    if (pendingAction.type === "open") {
      processSelectedFile(pendingAction.file);
    } else if (pendingAction.type === "close") {
      closeCurrentDocument();
      setStatusNotice({
        type: "info",
        message: "Document closed.",
      });
    }
    setPendingAction(null);
  };

  const pushHistorySnapshot = () => {
    const dehydrated = dehydrateHistorySnapshot(
      { pages, annotations, textEdits, imageEdits, formEdits },
      imageAssetStoreRef.current
    );
    setUndoStack((prev) => [...prev, dehydrated]);
    setRedoStack([]);
  };

  const handleFormFieldChange = (name: string, value: FormFieldValue) => {
    const field = formFields.find((candidate) => candidate.name === name);
    if (!field || (formEdits.get(name) ?? field.value) === value) return;
    pushHistorySnapshot();
    const changes = new Map(formEdits);
    if (field.value === value) changes.delete(name);
    else changes.set(name, value);
    setFormEdits(changes);
    setHasUnsavedChanges(true);
  };

  /**
   * Applies a mutation to pages with full Undo/Redo recording.
   */
  const applyPageMutation = (newPages: PDFPageInfo[]) => {
    pushHistorySnapshot();
    setPages(newPages);
    setHasUnsavedChanges(true);
  };

  const resolveEditPageContext = (fallbackPageIndex: number) => {
    const active = pages[selectedPageIndex] || pages[0];
    const target =
      active && active.pageIndex === fallbackPageIndex
        ? active
        : pages.find((p) => p.pageIndex === fallbackPageIndex) ?? active;
    if (!target) {
      return {
        uid: `orig-${fallbackPageIndex}`,
        pageIndex: fallbackPageIndex,
        sourceType: "original" as const,
      };
    }
    return {
      uid: getPageUid(target),
      pageIndex: target.pageIndex,
      sourceType: target.sourceType,
    };
  };

  /**
   * Annotation handlers with Undo/Redo tracking
   */
  const handleAddAnnotation = (newAnnot: Annotation) => {
    const active = pages[selectedPageIndex] || pages[0];
    const stamped: Annotation =
      newAnnot.pageUid || !active
        ? newAnnot
        : { ...newAnnot, pageUid: getPageUid(active) };
    pushHistorySnapshot();
    setAnnotations((prev) => [...prev, stamped]);
    setHasUnsavedChanges(true);
  };

  const handleUpdateAnnotation = (updated: Annotation) => {
    pushHistorySnapshot();
    setAnnotations((prev) =>
      prev.map((a) => (a.id === updated.id ? updated : a))
    );
    setHasUnsavedChanges(true);
  };

  const handleDeleteAnnotation = (id: string) => {
    pushHistorySnapshot();
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (selectedAnnotationId === id) {
      setSelectedAnnotationId(null);
    }
    setHasUnsavedChanges(true);
  };

  /**
   * Phase 7.2: Existing PDF Content Stream Text Editing Handlers (Undo/Redo tracked)
   */
  const handleEditTextBlock = (
    block: PDFTextBlock,
    newText: string,
    styleUpdate?: ExistingTextStyleEdit
  ) => {
    const pageCtx = resolveEditPageContext(block.pageIndex);
    pushHistorySnapshot();
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => matchesPageKey(e, pageCtx) && e.blockId === block.id
      );
      let style = styleUpdate ? { ...existing?.style, ...styleUpdate } : existing?.style;
      const currentText = existing?.currentText ?? block.text;
      if (style?.colorRanges?.length && newText !== currentText) {
        style = {
          ...style,
          colorRanges: adjustTextColorRanges(style.colorRanges, currentText, newText),
        };
      }
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            pageUid: pageCtx.uid,
            currentText: newText,
            style,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
            pageUid: pageCtx.uid,
            pageIndex: block.pageIndex,
            originalBlock: block,
            currentText: newText,
            currentBounds: { ...block.bounds },
            deltaX: 0,
            deltaY: 0,
            style,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          };

      return existing
        ? prev.map((e) =>
            matchesPageKey(e, pageCtx) && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    setHasUnsavedChanges(true);
  };

  const handleMoveTextBlock = (
    block: PDFTextBlock,
    deltaX: number,
    deltaY: number
  ) => {
    if (Math.abs(deltaX) < 1e-3 && Math.abs(deltaY) < 1e-3) return;
    const pageCtx = resolveEditPageContext(block.pageIndex);
    pushHistorySnapshot();
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => matchesPageKey(e, pageCtx) && e.blockId === block.id
      );
      const nextDeltaX = (existing?.deltaX ?? 0) + deltaX;
      const nextDeltaY = (existing?.deltaY ?? 0) + deltaY;
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            pageUid: pageCtx.uid,
            deltaX: nextDeltaX,
            deltaY: nextDeltaY,
            currentBounds: {
              ...block.bounds,
              x: block.bounds.x + nextDeltaX,
              y: block.bounds.y + nextDeltaY,
            },
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
            pageUid: pageCtx.uid,
            pageIndex: block.pageIndex,
            originalBlock: block,
            currentText: block.text,
            currentBounds: {
              ...block.bounds,
              x: block.bounds.x + nextDeltaX,
              y: block.bounds.y + nextDeltaY,
            },
            deltaX: nextDeltaX,
            deltaY: nextDeltaY,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          };

      return existing
        ? prev.map((e) =>
            matchesPageKey(e, pageCtx) && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    setHasUnsavedChanges(true);
  };

  const handleDeleteTextBlock = (block: PDFTextBlock) => {
    const pageCtx = resolveEditPageContext(block.pageIndex);
    pushHistorySnapshot();
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => matchesPageKey(e, pageCtx) && e.blockId === block.id
      );
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            pageUid: pageCtx.uid,
            isDeleted: true,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
            pageUid: pageCtx.uid,
            pageIndex: block.pageIndex,
            originalBlock: block,
            currentText: "",
            currentBounds: { ...block.bounds },
            deltaX: 0,
            deltaY: 0,
            isDeleted: true,
            updatedAt: getAnnotationTimestamp(),
          };

      return existing
        ? prev.map((e) =>
            matchesPageKey(e, pageCtx) && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    if (selectedTextBlock?.id === block.id) {
      setSelectedTextBlock(null);
    }
    setHasUnsavedChanges(true);
    setStatusNotice({
      type: "info",
      message: "Text block deleted from content stream (Ctrl+Z to undo).",
    });
  };

  const handleSelectAnnotationCb = React.useCallback((id: string | null) => {
    setSelectedAnnotationId(id);
    if (id) {
      setSelectedTextBlock(null);
      setSelectedImageItem(null);
    }
  }, []);

  const handleSelectTextBlockCb = React.useCallback(
    (block: PDFTextBlock | null) => {
      setSelectedTextBlock(block);
      if (block) {
        setSelectedAnnotationId(null);
        setSelectedImageItem(null);
      }
    },
    []
  );

  const handleSelectImageItemCb = React.useCallback(
    (img: PDFImageItem | null) => {
      setSelectedImageItem(img);
      if (img) {
        setSelectedAnnotationId(null);
        setSelectedTextBlock(null);
      }
    },
    []
  );

  const handleRevertTextBlock = (block: PDFTextBlock) => {
    const pageCtx = resolveEditPageContext(block.pageIndex);
    const exists = textEdits.some(
      (e) => matchesPageKey(e, pageCtx) && e.blockId === block.id
    );
    if (!exists) return;
    pushHistorySnapshot();
    setTextEdits((prev) =>
      prev.filter(
        (e) => !(matchesPageKey(e, pageCtx) && e.blockId === block.id)
      )
    );
    setHasUnsavedChanges(true);
  };

  /**
   * Phase 7.3: Typography styling & font substitution handler (Undo/Redo tracked)
   */
  const handleStyleTextBlock = (
    block: PDFTextBlock,
    styleUpdate: ExistingTextStyleEdit
  ) => {
    const pageCtx = resolveEditPageContext(block.pageIndex);
    pushHistorySnapshot();
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => matchesPageKey(e, pageCtx) && e.blockId === block.id
      );
      const mergedStyle: ExistingTextStyleEdit = {
        ...existing?.style,
        ...styleUpdate,
      };
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            pageUid: pageCtx.uid,
            style: mergedStyle,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
            pageUid: pageCtx.uid,
            pageIndex: block.pageIndex,
            originalBlock: block,
            currentText: block.text,
            currentBounds: { ...block.bounds },
            deltaX: 0,
            deltaY: 0,
            isDeleted: false,
            style: mergedStyle,
            updatedAt: getAnnotationTimestamp(),
          };

      return existing
        ? prev.map((e) =>
            matchesPageKey(e, pageCtx) && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    setHasUnsavedChanges(true);
  };

  /**
   * Existing PDF Embedded Image Editing Handlers (Move, Resize, Replace, Delete, Revert)
   */
  const upsertImageEdit = (
    image: PDFImageItem,
    updater: (existing: ExistingImageEdit | undefined) => ExistingImageEdit
  ) => {
    const pageCtx = resolveEditPageContext(image.pageIndex);
    pushHistorySnapshot();
    setImageEdits((prev) => {
      const existing = prev.find(
        (e) => matchesPageKey(e, pageCtx) && e.imageId === image.id
      );
      const nextEntry: ExistingImageEdit = {
        ...updater(existing),
        pageUid: pageCtx.uid,
      };
      return existing
        ? prev.map((e) =>
            matchesPageKey(e, pageCtx) && e.imageId === image.id
              ? nextEntry
              : e
          )
        : [...prev, nextEntry];
    });
    setHasUnsavedChanges(true);
  };

  const handleMoveOrResizeImage = (
    image: PDFImageItem,
    nextBounds: PDFImageBounds
  ) => {
    upsertImageEdit(image, (existing) =>
      existing
        ? {
            ...existing,
            currentBounds: { ...nextBounds },
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("imgedit"),
            imageId: image.id,
            pageIndex: image.pageIndex,
            originalImage: image,
            currentBounds: { ...nextBounds },
            isDeleted: false,
            lockAspectRatio: true,
            updatedAt: getAnnotationTimestamp(),
          }
    );
  };

  const handleToggleImageAspectLock = (image: PDFImageItem, locked: boolean) => {
    upsertImageEdit(image, (existing) =>
      existing
        ? {
            ...existing,
            lockAspectRatio: locked,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("imgedit"),
            imageId: image.id,
            pageIndex: image.pageIndex,
            originalImage: image,
            currentBounds: { ...image.bounds },
            isDeleted: false,
            lockAspectRatio: locked,
            updatedAt: getAnnotationTimestamp(),
          }
    );
  };

  const handleDeleteExistingImage = (image: PDFImageItem) => {
    upsertImageEdit(image, (existing) =>
      existing
        ? {
            ...existing,
            isDeleted: true,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("imgedit"),
            imageId: image.id,
            pageIndex: image.pageIndex,
            originalImage: image,
            currentBounds: { ...image.bounds },
            isDeleted: true,
            updatedAt: getAnnotationTimestamp(),
          }
    );
    if (selectedImageItem?.id === image.id) {
      setSelectedImageItem(null);
    }
    setStatusNotice({
      type: "info",
      message: "Embedded image deleted from PDF content stream (Ctrl+Z to undo).",
    });
  };

  const handleRevertExistingImage = (image: PDFImageItem) => {
    const pageCtx = resolveEditPageContext(image.pageIndex);
    const exists = imageEdits.some(
      (e) => matchesPageKey(e, pageCtx) && e.imageId === image.id
    );
    if (!exists) return;
    pushHistorySnapshot();
    setImageEdits((prev) =>
      prev.filter(
        (e) => !(matchesPageKey(e, pageCtx) && e.imageId === image.id)
      )
    );
    setHasUnsavedChanges(true);
  };

  const handleRequestReplaceImage = (image: PDFImageItem) => {
    replacingImageTargetRef.current = image;
    replaceImageInputRef.current?.click();
  };

  const handleReplaceImageFileChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.currentTarget.files?.[0];
    const target = replacingImageTargetRef.current;
    replacingImageTargetRef.current = null;
    e.currentTarget.value = "";
    const sourceDocument = activeProxyRef.current;
    if (!file || !target || !sourceDocument) return;

    const showReadError = (message: string) => {
      if (activeProxyRef.current === sourceDocument) {
        setStatusNotice({ type: "error", message });
      }
    };

    const reader = new FileReader();
    reader.onerror = () => showReadError("Could not read the replacement image.");
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== "string") {
        showReadError("Could not read the replacement image.");
        return;
      }

      const imgEl = new Image();
      imgEl.onerror = () => showReadError("Could not open the replacement. Choose a valid PNG, JPEG, or WebP image.");
      imgEl.onload = () => {
        if (activeProxyRef.current !== sourceDocument) return;
        const natW = imgEl.naturalWidth;
        const natH = imgEl.naturalHeight;
        let embedDataUrl: string;
        try {
          embedDataUrl = toEmbeddableDataUrl(rawDataUrl, file.type, imgEl);
          if (!/^data:image\/(?:png|jpe?g);base64,/i.test(embedDataUrl)) {
            throw new Error("Image conversion failed.");
          }
        } catch {
          showReadError("Could not prepare the replacement image for PDF export.");
          return;
        }

        upsertImageEdit(target, (existing) => {
          const baseBounds = existing ? existing.currentBounds : target.bounds;
          const lockAspect = existing?.lockAspectRatio ?? true;
          let nextBounds = { ...baseBounds };

          if (lockAspect && natW > 0 && natH > 0) {
            const boxW = Math.max(16, baseBounds.width);
            const boxH = Math.max(16, baseBounds.height);
            const newAspect = natW / natH;
            let fittedW = boxW;
            let fittedH = fittedW / newAspect;
            if (fittedH > boxH) {
              fittedH = boxH;
              fittedW = fittedH * newAspect;
            }
            const cx = baseBounds.x + boxW / 2;
            const cy = baseBounds.y + boxH / 2;
            nextBounds = {
              x: cx - fittedW / 2,
              y: cy - fittedH / 2,
              width: fittedW,
              height: fittedH,
            };
          }

          return {
            id: existing?.id ?? generateAnnotationId("imgedit"),
            imageId: target.id,
            pageIndex: target.pageIndex,
            originalImage: target,
            currentBounds: nextBounds,
            isDeleted: false,
            replacementDataUrl: embedDataUrl,
            replacementNaturalWidth: natW,
            replacementNaturalHeight: natH,
            lockAspectRatio: lockAspect,
            updatedAt: getAnnotationTimestamp(),
          };
        });

        setStatusNotice({
          type: "success",
          message: "Image replaced. Use Ctrl+Z to undo.",
          dismissAfterMs: SUCCESS_NOTICE_DURATION_MS,
        });
      };
      imgEl.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  /**
   * Image Overlay upload handler
   */
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    e.target.value = "";

    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const dataUrl = loadEvent.target?.result as string;
      if (!dataUrl) return;

      const img = new Image();
      img.onload = () => {
        const origW = img.naturalWidth || 100;
        const origH = img.naturalHeight || 100;
        const aspect = origW / origH;

        // Size to max 180 pt
        let width = 180;
        let height = width / aspect;
        if (height > 180) {
          height = 180;
          width = height * aspect;
        }

        const currentPage = pages[selectedPageIndex] || pages[0];
        const pageDims = currentPage
          ? currentPage.dimensions
          : { width: 612, height: 792 };

        // Position in center of current page
        const x = Math.max(20, (pageDims.width - width) / 2);
        const y = Math.max(20, (pageDims.height - height) / 2);

        const embeddableDataUrl = toEmbeddableDataUrl(
          dataUrl,
          file.type,
          img
        );

        const newImageAnnot: ImageAnnotation = {
          id: generateAnnotationId("img"),
          type: "image",
          pageUid: currentPage ? getPageUid(currentPage) : undefined,
          pageIndex: currentPage.pageIndex,
          x,
          y,
          width,
          height,
          imageDataUrl: embeddableDataUrl,
          originalWidth: origW,
          originalHeight: origH,
          aspectRatio: aspect,
          createdAt: getAnnotationTimestamp(),
        };

        handleAddAnnotation(newImageAnnot);
        setSelectedAnnotationId(newImageAnnot.id);
        setActiveTool("select");
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRotateCurrentPage = () => {
    if (pages.length === 0 || selectedPageIndex < 0) return;
    applyPageMutation(rotatePage(pages, selectedPageIndex, 90));
  };

  const handleRotatePage = (index: number, delta: 90 | -90) => {
    applyPageMutation(rotatePage(pages, index, delta));
  };

  const handleDeletePage = (index: number) => {
    if (pages.length <= 1) return;
    applyPageMutation(deletePage(pages, index));
    setSelectedPageIndex((prev) =>
      Math.max(0, Math.min(prev, pages.length - 2))
    );
  };

  const handleMovePage = (fromIndex: number, toIndex: number) => {
    applyPageMutation(reorderPages(pages, fromIndex, toIndex));
    setSelectedPageIndex(toIndex);
  };

  const handleInsertBlankPage = (afterIndex: number) => {
    if (pages.length === 0) return;
    const clampedAfter = Math.max(0, Math.min(pages.length - 1, afterIndex));
    const nextPages = insertBlankPage(pages, clampedAfter);
    applyPageMutation(nextPages);
    setSelectedPageIndex(clampedAfter + 1);
    setSelectedAnnotationId(null);
    setSelectedTextBlock(null);
    setSelectedImageItem(null);
  };

  const handleDuplicatePage = (index: number) => {
    if (index < 0 || index >= pages.length) return;
    pushHistorySnapshot();
    const duplicated = duplicatePageBundle(
      { pages, annotations, textEdits, imageEdits },
      index
    );
    setPages(duplicated.pages);
    setAnnotations(duplicated.annotations);
    setTextEdits(duplicated.textEdits);
    setImageEdits(duplicated.imageEdits);
    setSelectedPageIndex(index + 1);
    setHasUnsavedChanges(true);
  };

  const handleExtractPages = async (indices: number[]) => {
    if (!rawBytes || !document || pages.length === 0 || isExtractingPages) return;

    const validIndices = Array.from(new Set(indices))
      .filter((idx) => idx >= 0 && idx < pages.length)
      .sort((a, b) => a - b);

    if (validIndices.length === 0) return;

    const subsetPages = validIndices.map((idx, pos) => ({
      ...pages[idx],
      pageNumber: pos + 1,
    }));

    setIsExtractingPages(true);
    setStatusNotice(null);

    try {
      const extractedBytes = await runExportModifiedPDF({
        originalBytes: rawBytes,
        pages: subsetPages,
        annotations,
        textEdits,
        imageEdits,
        ...(formFields.length > 0 && { flattenForms: true }),
        ...(formEdits.size > 0 && { formEdits }),
      });

      const baseName = document.name.replace(/\.[^/.]+$/, "");
      const sanitized = sanitizePdfFilename(`${baseName}-extracted.pdf`);
      const targetName = sanitized.valid ? sanitized.filename : "extracted-pages.pdf";

      const saveResult = await savePdfBytes(extractedBytes, targetName);
      if (saveResult.cancelled) return;

      setStatusNotice({
        type: "success",
        message: `Extracted ${subsetPages.length} ${
          subsetPages.length === 1 ? "page" : "pages"
        } into "${saveResult.filename}".`,
      });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to extract selected pages.",
      });
    } finally {
      setIsExtractingPages(false);
    }
  };

  /**
   * Opens the Save As export dialog when a document is active.
   */
  const handleExportPDF = () => {
    if (!rawBytes || !document || pages.length === 0) return;
    setIsExportDialogOpen(true);
  };

  /**
   * Generates and saves the modified PDF using File System Access API or download fallback.
   */
  const handleConfirmExport = async (
    filename: string,
    exportOptions: PdfExportOptions
  ) => {
    if (!rawBytes || !document || pages.length === 0 || isExportingRef.current) return;

    isExportingRef.current = true;
    setIsExporting(true);
    setStatusNotice(null);

    try {
      const exportedBytes = await runExportModifiedPDF({
        originalBytes: rawBytes,
        pages,
        annotations,
        textEdits,
        imageEdits,
        ...(exportOptions.flattenForms && { flattenForms: true }),
        ...(formEdits.size > 0 && { formEdits }),
      });

      const saveResult = await savePdfBytes(exportedBytes, filename);
      setIsExportDialogOpen(false);

      if (saveResult.cancelled) {
        return;
      }

      setHasUnsavedChanges(false);
      const hasContentEdits = textEdits.length > 0 || imageEdits.length > 0 || formEdits.size > 0;
      setStatusNotice({
        type: "success",
        message: `Successfully exported "${saveResult.filename}" (${pages.length} ${
          pages.length === 1 ? "page" : "pages"
        })${hasContentEdits ? " with content edits" : " with annotations"}.`,
      });
    } catch (err: unknown) {
      setIsExportDialogOpen(false);
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to generate exported PDF document.",
      });
    } finally {
      isExportingRef.current = false;
      setIsExporting(false);
    }
  };

  /**
   * Prints the current PDF document (exporting edited version when changes exist,
   * or printing original bytes directly when unmodified). Guards against double triggers.
   */
  const handlePrintPDF = async () => {
    if (
      !rawBytes ||
      !document ||
      pages.length === 0 ||
      isExportingRef.current ||
      isPrintingRef.current
    ) {
      return;
    }

    isPrintingRef.current = true;
    setIsPrinting(true);
    setStatusNotice(null);

    try {
      const hasEdits =
        hasUnsavedChanges ||
        annotations.length > 0 ||
        textEdits.length > 0 ||
        imageEdits.length > 0 ||
        formEdits.size > 0 ||
        pages.length !== document.pageCount ||
        pages.some(
          (p, idx) =>
            p.sourceType === "blank" || p.rotation !== 0 || p.pageIndex !== idx
        );

      const bytesToPrint = hasEdits
        ? await runExportModifiedPDF({
            originalBytes: rawBytes,
            pages,
            annotations,
            textEdits,
            imageEdits,
            ...(formEdits.size > 0 && { formEdits, flattenForms: true }),
          })
        : rawBytes;

      await printPdfBytes(bytesToPrint);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to print PDF document.",
      });
    } finally {
      isPrintingRef.current = false;
      setIsPrinting(false);
    }
  };

  React.useEffect(() => {
    handlePrintRef.current = handlePrintPDF;
  });

  return (
    <div className="flex flex-col h-dvh w-screen overflow-hidden bg-white dark:bg-neutral-950">
      {/* Hidden file input for header "Open PDF" button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Hidden file input for Image Overlay tool */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleImageFileChange}
      />

      {/* Hidden file input for Replacing an Existing PDF Image */}
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Replacement image file"
        className="hidden"
        onChange={handleReplaceImageFileChange}
      />

      {/* Editor Top Bar */}
      <EditorTopBar
        document={document}
        selectedPageIndex={selectedPageIndex}
        onOpenFileClick={handleOpenFileClick}
        onCloseDocument={handleCloseDocumentRequest}
        onExportClick={handleExportPDF}
        isExporting={isExporting}
        onPrintClick={handlePrintPDF}
        isPrinting={isPrinting}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        hasUnsavedChanges={hasUnsavedChanges}
        onSearchClick={() =>
          setIsSearchOpen((prev) => {
            if (prev) {
              setSearchMatches([]);
              setActiveMatchIndex(-1);
              setIsSearching(false);
            }
            return !prev;
          })
        }
      />

      <SearchBar
        open={isSearchOpen && !!document && !!pdfDocProxy}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        caseSensitive={searchCaseSensitive}
        onToggleCaseSensitive={() => setSearchCaseSensitive((v) => !v)}
        wholeWord={searchWholeWord}
        onToggleWholeWord={() => setSearchWholeWord((v) => !v)}
        matchesCount={searchMatches.length}
        activeMatchIndex={activeMatchIndex}
        isSearching={isSearching}
        onNext={handleNextSearchMatch}
        onPrev={handlePrevSearchMatch}
        onClose={handleCloseSearch}
      />

      {/* Contextual Toolbar */}
      <EditorToolbar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        toolSettings={toolSettings}
        onUpdateToolSettings={(newSettings) =>
          setToolSettings((prev) => ({ ...prev, ...newSettings }))
        }
        onImageUploadClick={() => imageInputRef.current?.click()}
        zoom={zoom}
        fitMode={fitMode}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitToWidth={handleFitToWidth}
        onFitToPage={handleFitToPage}
        onResetZoom={handleResetZoom}
        onRotateCurrentPage={handleRotateCurrentPage}
        onOpenShortcuts={() => setShortcutsDialogOpen(true)}
        isDocumentLoaded={!!document && !!pdfDocProxy}
      />

      {/* Status Notification */}
      {statusNotice && (
        <div className="px-4 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50">
          <StatusMessage
            type={statusNotice.type}
            onDismiss={() => setStatusNotice(null)}
          >
            {statusNotice.message}
          </StatusMessage>
        </div>
      )}

      {/* Loading Overlay */}
      {isLoadingDocument && (
        <div className="px-4 py-3 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900 text-xs text-blue-800 dark:text-blue-300 flex items-center justify-center gap-2">
          <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span>Opening and parsing PDF document in browser memory...</span>
        </div>
      )}

      {/* Main Content Workspace: Sidebar + Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        <EditorSidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          pdfDocProxy={pdfDocProxy}
          pages={pages}
          selectedPageIndex={selectedPageIndex}
          onSelectPage={setSelectedPageIndex}
          onRotatePage={handleRotatePage}
          onDeletePage={handleDeletePage}
          onMovePage={handleMovePage}
          onInsertBlankPage={handleInsertBlankPage}
          onDuplicatePage={handleDuplicatePage}
          onExtractPages={handleExtractPages}
          isExtractingPages={isExtractingPages}
        />

        <EditorCanvasArea
          document={document}
          pdfDocProxy={pdfDocProxy}
          rawBytes={rawBytes}
          pages={pages}
          selectedPageIndex={selectedPageIndex}
          zoom={zoom}
          fitToWidth={fitToWidth}
          fitMode={fitMode}
          onComputedZoomChange={setZoom}
          activeTool={activeTool}
          toolSettings={toolSettings}
          annotations={annotations}
          formFields={formFields}
          formEdits={formEdits}
          onFormFieldChange={handleFormFieldChange}
          selectedAnnotationId={selectedAnnotationId}
          onSelectAnnotation={handleSelectAnnotationCb}
          selectedTextBlock={selectedTextBlock}
          onSelectTextBlock={handleSelectTextBlockCb}
          textEdits={textEdits}
          onEditTextBlock={handleEditTextBlock}
          onDeleteTextBlock={handleDeleteTextBlock}
          onMoveTextBlock={handleMoveTextBlock}
          onStyleTextBlock={handleStyleTextBlock}
          onRevertTextBlock={handleRevertTextBlock}
          selectedImageItem={selectedImageItem}
          onSelectImageItem={handleSelectImageItemCb}
          imageEdits={imageEdits}
          onMoveOrResizeImage={handleMoveOrResizeImage}
          onToggleImageAspectLock={handleToggleImageAspectLock}
          onRequestReplaceImage={handleRequestReplaceImage}
          onDeleteExistingImage={handleDeleteExistingImage}
          onRevertExistingImage={handleRevertExistingImage}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onPageChange={setSelectedPageIndex}
          onFileSelect={handleDropzoneFile}
          imageInputRef={imageInputRef}
          searchMatches={isSearchOpen ? searchMatches : undefined}
          activeSearchMatchId={
            isSearchOpen && activeMatchIndex >= 0
              ? searchMatches[activeMatchIndex]?.id ?? null
              : null
          }
        />
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      <Dialog open={confirmDialogOpen} onOpenChange={setConfirmDialogOpen}>
        <DialogCloseButton onClose={() => setConfirmDialogOpen(false)} />
        <DialogHeader>
          <DialogTitle>Unsaved Changes</DialogTitle>
          <DialogDescription>
            You have unsaved changes in your current document. Discarding will
            close or replace your current workspace. Are you sure you want to
            proceed?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              setConfirmDialogOpen(false);
              setPendingAction(null);
            }}
          >
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleConfirmDiscard}>
            Discard Changes
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Save As Export Dialog */}
      <ExportDialog
        open={isExportDialogOpen}
        onOpenChange={setIsExportDialogOpen}
        defaultFilename={
          document
            ? `${document.name.replace(/\.[^/.]+$/, "")}-edited.pdf`
            : "document-edited.pdf"
        }
        pageCount={pages.length}
        formMode={formFields.length > 0
          ? pages.length === document?.pageCount &&
            pages.every((page, index) => page.pageIndex === index && page.sourceType !== "blank")
            ? "editable" : "flattened"
          : undefined}
        pendingEditsCount={
          annotations.length + textEdits.length + imageEdits.length + formEdits.size
        }
        isExporting={isExporting}
        onConfirmExport={handleConfirmExport}
      />

      {/* Keyboard Shortcuts Reference Dialog */}
      <ShortcutsDialog
        open={shortcutsDialogOpen}
        onOpenChange={setShortcutsDialogOpen}
      />

      <GlobalDropOverlay
        onFileDrop={handleDropzoneFile}
        onError={(err) => setStatusNotice({ type: "error", message: err })}
      />
    </div>
  );
}
