"use client";

import * as React from "react";
import Link from "next/link";
import {
  Files,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Trash2,
  Upload,
  Plus,
  Loader2,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Download,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusMessage } from "@/components/ui/status-message";
import { type MergeInputItem } from "@/lib/pdf/tools";
import { runMergePDFDocuments } from "@/lib/pdf/worker-client";
import { savePdfBytes, sanitizePdfFilename } from "@/lib/pdf/save-file";
import { OutputFilenameInput } from "@/components/tools/output-filename-input";
import { validatePdfFile } from "@/lib/validation/file-validation";
import { formatBytes } from "@/lib/utils";

interface UploadedPdfItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

export default function MergePdfPage() {
  const [items, setItems] = React.useState<UploadedPdfItem[]>([]);
  const [outputFilename, setOutputFilename] = React.useState("merged-document.pdf");
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [isReadingFiles, setIsReadingFiles] = React.useState(false);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  /**
   * Reads and parses multiple PDF files into memory items
   */
  const handleFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;

    setIsReadingFiles(true);
    setStatusNotice(null);

    const newItems: UploadedPdfItem[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const validation = validatePdfFile(file);

      if (!validation.valid) {
        errors.push(`"${file.name}": ${validation.error || "Invalid PDF file."}`);
        continue;
      }
      if (validation.warning) {
        warnings.push(`"${file.name}": ${validation.warning}`);
      }

      try {
        const ab = await file.arrayBuffer();
        const bytes = new Uint8Array(ab);

        // Parse with pdf-lib to get page count and verify validity
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
        const pageCount = doc.getPageCount();

        newItems.push({
          id: `${file.name}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: file.name,
          size: file.size,
          pageCount,
          bytes,
        });
      } catch (err: unknown) {
        const e = err as { message?: string };
        errors.push(`"${file.name}": ${e?.message || "Corrupt or password-protected PDF."}`);
      }
    }

    if (newItems.length > 0) {
      setItems((prev) => [...prev, ...newItems]);
    }

    if (errors.length > 0) {
      setStatusNotice({
        type: "error",
        message: errors.join(" "),
      });
    } else if (warnings.length > 0) {
      setStatusNotice({
        type: "warning",
        message: warnings.join(" "),
      });
    }

    setIsReadingFiles(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      void handleFiles(droppedFiles);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      // Snapshot File[] before resetting input value because browsers empty live FileLists in-place.
      const selectedFiles = Array.from(e.target.files);
      e.target.value = "";
      void handleFiles(selectedFiles);
      return;
    }
    e.target.value = "";
  };

  const moveItem = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= items.length) return;

    const newItems = [...items];
    const temp = newItems[index];
    newItems[index] = newItems[targetIndex];
    newItems[targetIndex] = temp;
    setItems(newItems);
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleMerge = async () => {
    if (items.length < 2) {
      setStatusNotice({
        type: "warning",
        message: "Please upload at least two PDF documents to merge.",
      });
      return;
    }

    const sanitizedName = sanitizePdfFilename(outputFilename);
    if (!sanitizedName.valid) {
      setStatusNotice({
        type: "warning",
        message: sanitizedName.error || "Please provide a valid output filename.",
      });
      return;
    }

    setIsProcessing(true);
    setStatusNotice(null);

    try {
      const mergePayload: MergeInputItem[] = items.map((item) => ({
        bytes: item.bytes,
        name: item.name,
      }));

      const mergedBytes = await runMergePDFDocuments(mergePayload);
      const totalPages = items.reduce((acc, curr) => acc + curr.pageCount, 0);

      const saveResult = await savePdfBytes(mergedBytes, sanitizedName.filename);
      if (saveResult.cancelled) {
        return;
      }

      setStatusNotice({
        type: "success",
        message: `Successfully merged ${items.length} documents (${totalPages} total pages) into "${saveResult.filename}"!`,
      });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "An error occurred while merging your PDF documents.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const totalPages = items.reduce((acc, curr) => acc + curr.pageCount, 0);
  const totalSize = items.reduce((acc, curr) => acc + curr.size, 0);

  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-neutral-950">
      <Header />

      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full">
        {/* Breadcrumb / Back Link */}
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>

        {/* Header Title */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Files className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                Merge PDF Documents
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Combine two or more PDFs into a single continuous file in your custom sequence.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="success" className="gap-1.5 py-1 px-3 text-xs">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Ready
            </Badge>
          </div>
        </div>

        {/* Status Notice */}
        {statusNotice && (
          <div className="mb-6">
            <StatusMessage
              type={statusNotice.type}
              onDismiss={() => setStatusNotice(null)}
            >
              {statusNotice.message}
            </StatusMessage>
          </div>
        )}

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className="hidden"
          onChange={handleInputChange}
        />

        {/* Empty State / Dropzone */}
        {items.length === 0 ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-indigo-500 dark:hover:border-indigo-400 rounded-2xl p-10 sm:p-14 text-center cursor-pointer transition-colors bg-neutral-50/50 dark:bg-neutral-900/30 flex flex-col items-center justify-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              {isReadingFiles ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : (
                <Upload className="w-8 h-8" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {isReadingFiles ? "Reading documents..." : "Select or drag multiple PDFs here"}
              </h3>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                Select 2 or more standard PDF files (up to 50 MB each). You can reorder pages before merging.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 pointer-events-none"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose PDF Files</span>
            </Button>

            <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-2 font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>100% Local Browser Processing • Your files are never uploaded</span>
            </div>
          </div>
        ) : (
          /* Active Document Queue */
          <div className="space-y-6">
            {/* Queue Control Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <div className="text-xs text-neutral-600 dark:text-neutral-400">
                <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                  {items.length} {items.length === 1 ? "document" : "documents"}
                </span>{" "}
                • {totalPages} total pages • {formatBytes(totalSize)}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing || isReadingFiles}
                  className="text-xs h-8 gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add More Files</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setItems([])}
                  disabled={isProcessing}
                  className="text-xs h-8 text-neutral-500 hover:text-red-600"
                >
                  <span>Clear All</span>
                </Button>
              </div>
            </div>

            {/* Document Queue List */}
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 text-xs font-semibold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>

                    <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>

                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-neutral-500 leading-tight">
                        {item.pageCount} {item.pageCount === 1 ? "page" : "pages"} • {formatBytes(item.size)}
                      </p>
                    </div>
                  </div>

                  {/* Ordering & Delete Actions */}
                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    <button
                      type="button"
                      disabled={idx === 0 || isProcessing}
                      onClick={() => moveItem(idx, "up")}
                      title="Move up"
                      aria-label={`Move ${item.name} up`}
                      className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={idx === items.length - 1 || isProcessing}
                      onClick={() => moveItem(idx, "down")}
                      title="Move down"
                      aria-label={`Move ${item.name} down`}
                      className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => removeItem(item.id)}
                      title="Remove file"
                      aria-label={`Remove ${item.name}`}
                      className="p-1.5 rounded-md text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Merge CTA */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
                <OutputFilenameInput
                  id="merge-output-filename"
                  value={outputFilename}
                  onChange={setOutputFilename}
                  disabled={isProcessing}
                  placeholder="merged-document.pdf"
                />
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Combined locally in browser memory</span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={
                  items.length < 2 ||
                  isProcessing ||
                  !sanitizePdfFilename(outputFilename).valid
                }
                onClick={handleMerge}
                className="w-full sm:w-auto text-sm px-6 gap-2"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Merging documents...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Merge {items.length} PDFs</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
