"use client";

import * as React from "react";
import { UploadCloud, FileText, AlertCircle, AlertTriangle, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { validatePdfFile } from "@/lib/validation/file-validation";
import { Button } from "@/components/ui/button";

export interface DropzoneProps {
  onFileSelect?: (file: File) => void;
  maxSizeBytes?: number;
  className?: string;
  disabled?: boolean;
}

export function Dropzone({
  onFileSelect,
  maxSizeBytes,
  className,
  disabled = false,
}: DropzoneProps) {
  const [isDragOver, setIsDragOver] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [warningMessage, setWarningMessage] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const validation = validatePdfFile(file, { maxSizeBytes });

    if (!validation.valid) {
      setErrorMessage(validation.error || "Invalid file.");
      setWarningMessage(null);
      return;
    }

    setErrorMessage(null);
    setWarningMessage(validation.warning || null);
    if (onFileSelect) {
      onFileSelect(file);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (disabled) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleClick = () => {
    if (disabled) return;
    fileInputRef.current?.click();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick();
    }
  };

  return (
    <div className={cn("w-full flex flex-col items-center", className)}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label="Upload PDF file"
        aria-disabled={disabled ? "true" : "false"}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "w-full relative border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center cursor-pointer transition-all duration-200 select-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2",
          isDragOver
            ? "border-blue-500 bg-blue-50/60 dark:bg-blue-950/20 scale-[1.01]"
            : "border-neutral-300 dark:border-neutral-700 hover:border-neutral-400 bg-white dark:bg-neutral-900/50 hover:bg-neutral-50/50 dark:hover:bg-neutral-800/40",
          disabled && "opacity-50 cursor-not-allowed pointer-events-none"
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            // Reset value so re-selecting same file triggers change
            e.target.value = "";
          }}
          disabled={disabled}
        />

        <div className="flex flex-col items-center justify-center space-y-4 max-w-md mx-auto">
          <div
            className={cn(
              "w-16 h-16 rounded-2xl flex items-center justify-center transition-colors shadow-xs",
              isDragOver
                ? "bg-blue-600 text-white"
                : "bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400"
            )}
          >
            {isDragOver ? (
              <FileText className="w-8 h-8 animate-bounce" />
            ) : (
              <UploadCloud className="w-8 h-8" />
            )}
          </div>

          <div className="space-y-1.5">
            <h3 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              {isDragOver
                ? "Drop your PDF file here"
                : "Drag & drop your PDF here, or browse"}
            </h3>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
              Select any standard PDF document (soft warning &gt; 50 MB, max 150 MB)
            </p>
          </div>

          <div className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              className="pointer-events-none text-xs font-medium"
            >
              Choose PDF File
            </Button>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 pt-2">
            <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Files are processed locally and never uploaded to a server</span>
          </div>
        </div>
      </div>

      {warningMessage && !errorMessage && (
        <div
          role="status"
          className="mt-4 w-full flex items-center gap-2 p-3 text-xs sm:text-sm text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-900 animate-in fade-in"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="flex-1">{warningMessage}</span>
          <button
            type="button"
            onClick={() => setWarningMessage(null)}
            className="text-amber-800 dark:text-amber-300 hover:opacity-80 p-1"
            aria-label="Dismiss warning"
          >
            ✕
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 w-full flex items-center gap-2 p-3 text-xs sm:text-sm text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900 animate-in fade-in"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
          <span className="flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-700 dark:text-red-300 hover:opacity-80 p-1"
            aria-label="Dismiss error"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

