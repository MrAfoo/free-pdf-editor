"use client";

import * as React from "react";
import { UploadCloud, Shield, FileText } from "lucide-react";
import { validatePdfFile } from "@/lib/validation/file-validation";

export interface GlobalDropOverlayProps {
  onFileDrop: (file: File) => void;
  onError?: (error: string) => void;
  maxSizeBytes?: number;
  disabled?: boolean;
}

/**
 * GlobalDropOverlay provides full-window drag-and-drop support.
 * Users can drag a PDF file anywhere onto the page/viewport to open it.
 */
export function GlobalDropOverlay({
  onFileDrop,
  onError,
  maxSizeBytes,
  disabled = false,
}: GlobalDropOverlayProps) {
  const [isDragActive, setIsDragActive] = React.useState(false);
  const dragCounterRef = React.useRef(0);

  React.useEffect(() => {
    if (disabled || typeof window === "undefined") return;

    const hasFiles = (e: DragEvent): boolean => {
      if (!e.dataTransfer?.types) return false;
      return Array.from(e.dataTransfer.types).includes("Files");
    };

    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      if (!hasFiles(e)) return;

      dragCounterRef.current += 1;
      if (dragCounterRef.current === 1) {
        setIsDragActive(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragActive(false);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDragActive(false);

      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;

      // Prioritize the first PDF file found
      let selectedFile: File | null = null;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (
          f.type === "application/pdf" ||
          f.name.toLowerCase().endsWith(".pdf")
        ) {
          selectedFile = f;
          break;
        }
      }

      if (!selectedFile) {
        selectedFile = files[0];
      }

      const validation = validatePdfFile(selectedFile, { maxSizeBytes });
      if (!validation.valid) {
        onError?.(validation.error || "Please drop a valid PDF document.");
        return;
      }

      onFileDrop(selectedFile);
    };

    window.addEventListener("dragenter", handleDragEnter, true);
    window.addEventListener("dragleave", handleDragLeave, true);
    window.addEventListener("dragover", handleDragOver, true);
    window.addEventListener("drop", handleDrop, true);

    return () => {
      window.removeEventListener("dragenter", handleDragEnter, true);
      window.removeEventListener("dragleave", handleDragLeave, true);
      window.removeEventListener("dragover", handleDragOver, true);
      window.removeEventListener("drop", handleDrop, true);
    };
  }, [disabled, maxSizeBytes, onFileDrop, onError]);

  if (!isDragActive) return null;

  return (
    <aside
      aria-label="Drop PDF file overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-blue-950/40 backdrop-blur-sm pointer-events-none transition-all duration-200"
    >
      <div className="w-full max-w-2xl rounded-3xl border-3 border-dashed border-blue-500 bg-white/95 dark:bg-neutral-900/95 shadow-2xl flex flex-col items-center justify-center text-center p-8 sm:p-12 animate-in fade-in zoom-in-95 duration-150">
        <div className="w-20 h-20 rounded-2xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-6 shadow-inner animate-bounce">
          <UploadCloud className="w-10 h-10" />
        </div>

        <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-neutral-50 mb-3">
          Drop PDF anywhere to open
        </h3>

        <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 max-w-md mb-6 leading-relaxed">
          Release your file anywhere to immediately view, edit, and organize your document.
        </p>

        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 text-xs font-medium">
          <Shield className="w-3.5 h-3.5" />
          <span>100% private in browser memory • Zero server uploads</span>
        </div>
      </div>
    </aside>
  );
}

