"use client";

import * as React from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { EditorTopBar } from "@/components/editor/top-bar";
import { EditorSidebar } from "@/components/editor/sidebar";
import {
  EditorToolbar,
  defaultToolSettings,
} from "@/components/editor/toolbar";
import { EditorCanvasArea } from "@/components/editor/canvas-area";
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
import { rotatePage, reorderPages, deletePage } from "@/lib/pdf/page-operations";
import { exportModifiedPDF, downloadPdfBytes } from "@/lib/pdf/export-pdf";
import {
  generateAnnotationId,
  getAnnotationTimestamp,
} from "@/lib/pdf/annotations";
import {
  Annotation,
  EditorTool,
  ExistingTextEdit,
  ExistingTextStyleEdit,
  ImageAnnotation,
  PDFDocumentMetadata,
  PDFPageInfo,
  PDFTextBlock,
  ToolSettings,
} from "@/types/pdf";

interface EditorHistorySnapshot {
  pages: PDFPageInfo[];
  annotations: Annotation[];
  textEdits: ExistingTextEdit[];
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
  const [selectedAnnotationId, setSelectedAnnotationId] = React.useState<
    string | null
  >(null);
  const [selectedTextBlock, setSelectedTextBlock] = React.useState<
    PDFTextBlock | null
  >(null);

  const [zoom, setZoom] = React.useState<number>(1.0);
  const [fitToWidth, setFitToWidth] = React.useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = React.useState<boolean>(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] =
    React.useState<boolean>(false);
  const [isLoadingDocument, setIsLoadingDocument] =
    React.useState<boolean>(false);
  const [isExporting, setIsExporting] = React.useState<boolean>(false);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  // Undo / Redo history stacks for page and annotation operations
  const [undoStack, setUndoStack] = React.useState<EditorHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = React.useState<EditorHistorySnapshot[]>([]);

  // Unsaved changes confirmation dialog
  const [confirmDialogOpen, setConfirmDialogOpen] = React.useState(false);
  const [pendingAction, setPendingAction] = React.useState<
    { type: "open"; file: File } | { type: "close" } | null
  >(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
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
      const previous = currentUndo[currentUndo.length - 1];
      setRedoStack((currentRedo) => [
        ...currentRedo,
        { pages, annotations, textEdits },
      ]);
      setPages(previous.pages);
      setAnnotations(previous.annotations);
      setTextEdits(previous.textEdits);
      setHasUnsavedChanges(true);
      return currentUndo.slice(0, currentUndo.length - 1);
    });
  }, [pages, annotations, textEdits]);

  const handleRedo = React.useCallback(() => {
    setRedoStack((currentRedo) => {
      if (currentRedo.length === 0) return currentRedo;
      const next = currentRedo[currentRedo.length - 1];
      setUndoStack((currentUndo) => [
        ...currentUndo,
        { pages, annotations, textEdits },
      ]);
      setPages(next.pages);
      setAnnotations(next.annotations);
      setTextEdits(next.textEdits);
      setHasUnsavedChanges(true);
      return currentRedo.slice(0, currentRedo.length - 1);
    });
  }, [pages, annotations, textEdits]);

  // Keyboard shortcuts for Undo (Ctrl+Z) and Redo (Ctrl+Y / Ctrl+Shift+Z)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is editing in an input or textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const isMac =
        typeof navigator !== "undefined" &&
        navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const isModifier = isMac ? e.metaKey : e.ctrlKey;

      if (isModifier && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (isModifier && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleUndo, handleRedo]);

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
    setSelectedAnnotationId(null);
    setSelectedTextBlock(null);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedPageIndex(0);
    setZoom(1.0);
    setFitToWidth(false);
    setHasUnsavedChanges(false);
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
      setSelectedAnnotationId(null);
      setSelectedTextBlock(null);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedPageIndex(0);
      setZoom(1.0);
      setHasUnsavedChanges(false);
      setStatusNotice({
        type: "success",
        message: `Successfully loaded "${file.name}" (${loaded.metadata.pageCount} ${
          loaded.metadata.pageCount === 1 ? "page" : "pages"
        }).`,
      });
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

  /**
   * Applies a mutation to pages with full Undo/Redo recording.
   */
  const applyPageMutation = (newPages: PDFPageInfo[]) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setPages(newPages);
    setHasUnsavedChanges(true);
  };

  /**
   * Annotation handlers with Undo/Redo tracking
   */
  const handleAddAnnotation = (newAnnot: Annotation) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setAnnotations((prev) => [...prev, newAnnot]);
    setHasUnsavedChanges(true);
  };

  const handleUpdateAnnotation = (updated: Annotation) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setAnnotations((prev) =>
      prev.map((a) => (a.id === updated.id ? updated : a))
    );
    setHasUnsavedChanges(true);
  };

  const handleDeleteAnnotation = (id: string) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (selectedAnnotationId === id) {
      setSelectedAnnotationId(null);
    }
    setHasUnsavedChanges(true);
  };

  /**
   * Phase 7.2: Existing PDF Content Stream Text Editing Handlers (Undo/Redo tracked)
   */
  const handleEditTextBlock = (block: PDFTextBlock, newText: string) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => e.pageIndex === block.pageIndex && e.blockId === block.id
      );
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            currentText: newText,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
            pageIndex: block.pageIndex,
            originalBlock: block,
            currentText: newText,
            currentBounds: { ...block.bounds },
            deltaX: 0,
            deltaY: 0,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          };

      return existing
        ? prev.map((e) =>
            e.pageIndex === block.pageIndex && e.blockId === block.id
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
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => e.pageIndex === block.pageIndex && e.blockId === block.id
      );
      const nextDeltaX = (existing?.deltaX ?? 0) + deltaX;
      const nextDeltaY = (existing?.deltaY ?? 0) + deltaY;
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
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
            e.pageIndex === block.pageIndex && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    setHasUnsavedChanges(true);
  };

  const handleDeleteTextBlock = (block: PDFTextBlock) => {
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => e.pageIndex === block.pageIndex && e.blockId === block.id
      );
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            isDeleted: true,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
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
            e.pageIndex === block.pageIndex && e.blockId === block.id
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

  const handleRevertTextBlock = (block: PDFTextBlock) => {
    const exists = textEdits.some(
      (e) => e.pageIndex === block.pageIndex && e.blockId === block.id
    );
    if (!exists) return;
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setTextEdits((prev) =>
      prev.filter(
        (e) => !(e.pageIndex === block.pageIndex && e.blockId === block.id)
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
    setUndoStack((prev) => [...prev, { pages, annotations, textEdits }]);
    setRedoStack([]);
    setTextEdits((prev) => {
      const existing = prev.find(
        (e) => e.pageIndex === block.pageIndex && e.blockId === block.id
      );
      const mergedStyle: ExistingTextStyleEdit = {
        ...existing?.style,
        ...styleUpdate,
      };
      const updatedEntry: ExistingTextEdit = existing
        ? {
            ...existing,
            style: mergedStyle,
            isDeleted: false,
            updatedAt: getAnnotationTimestamp(),
          }
        : {
            id: generateAnnotationId("txtedit"),
            blockId: block.id,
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
            e.pageIndex === block.pageIndex && e.blockId === block.id
              ? updatedEntry
              : e
          )
        : [...prev, updatedEntry];
    });
    setHasUnsavedChanges(true);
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

        const newImageAnnot: ImageAnnotation = {
          id: generateAnnotationId("img"),
          type: "image",
          pageIndex: currentPage.pageIndex,
          x,
          y,
          width,
          height,
          imageDataUrl: dataUrl,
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

  const handleZoomIn = () => {
    setFitToWidth(false);
    setZoom((prev) => Math.min(Number((prev + 0.1).toFixed(1)), 3.0));
  };

  const handleZoomOut = () => {
    setFitToWidth(false);
    setZoom((prev) => Math.max(Number((prev - 0.1).toFixed(1)), 0.5));
  };

  const handleFitToWidth = () => {
    setFitToWidth(true);
    setZoom(1.0);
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

  /**
   * Generates and downloads the modified PDF using pdf-lib with all annotations.
   */
  const handleExportPDF = async () => {
    if (!rawBytes || !document || pages.length === 0) return;

    setIsExporting(true);
    setStatusNotice(null);

    try {
      const exportedBytes = await exportModifiedPDF({
        originalBytes: rawBytes,
        pages,
        annotations,
        textEdits,
      });

      const baseName = document.name.replace(/\.[^/.]+$/, "");
      const exportName = `${baseName}-edited.pdf`;

      downloadPdfBytes(exportedBytes, exportName);

      setHasUnsavedChanges(false);
      setStatusNotice({
        type: "success",
        message: `Successfully exported "${exportName}" (${pages.length} ${
          pages.length === 1 ? "page" : "pages"
        })${textEdits.length > 0 ? " with content edits" : " with annotations"}.`,
      });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to generate exported PDF document.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-white dark:bg-neutral-950">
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

      {/* Editor Top Bar */}
      <EditorTopBar
        document={document}
        selectedPageIndex={selectedPageIndex}
        onOpenFileClick={handleOpenFileClick}
        onCloseDocument={handleCloseDocumentRequest}
        onExportClick={handleExportPDF}
        isExporting={isExporting}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        hasUnsavedChanges={hasUnsavedChanges}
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
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitToWidth={handleFitToWidth}
        onRotateCurrentPage={handleRotateCurrentPage}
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
        />

        <EditorCanvasArea
          document={document}
          pdfDocProxy={pdfDocProxy}
          rawBytes={rawBytes}
          pages={pages}
          selectedPageIndex={selectedPageIndex}
          zoom={zoom}
          fitToWidth={fitToWidth}
          activeTool={activeTool}
          toolSettings={toolSettings}
          annotations={annotations}
          selectedAnnotationId={selectedAnnotationId}
          onSelectAnnotation={(id) => {
            setSelectedAnnotationId(id);
            if (id) setSelectedTextBlock(null);
          }}
          selectedTextBlock={selectedTextBlock}
          onSelectTextBlock={(block) => {
            setSelectedTextBlock(block);
            if (block) setSelectedAnnotationId(null);
          }}
          textEdits={textEdits}
          onEditTextBlock={handleEditTextBlock}
          onDeleteTextBlock={handleDeleteTextBlock}
          onMoveTextBlock={handleMoveTextBlock}
          onStyleTextBlock={handleStyleTextBlock}
          onRevertTextBlock={handleRevertTextBlock}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onPageChange={setSelectedPageIndex}
          onFileSelect={handleDropzoneFile}
          imageInputRef={imageInputRef}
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

      <GlobalDropOverlay
        onFileDrop={handleDropzoneFile}
        onError={(err) => setStatusNotice({ type: "error", message: err })}
      />
    </div>
  );
}
