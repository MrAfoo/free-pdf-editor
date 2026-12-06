"use client";

import * as React from "react";
import Link from "next/link";
import {
  Scissors,
  ArrowLeft,
  Upload,
  CheckCircle2,
  ShieldCheck,
  FileText,
  Loader2,
  Download,
  XCircle,
  Check,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusMessage } from "@/components/ui/status-message";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { renderPageThumbnail } from "@/lib/pdf/render-pdf";
import {
  splitOrExtractPDF,
  parsePageRanges,
  splitPdfIntoChunks,
  getPresetPageIndices,
} from "@/lib/pdf/tools";
import { downloadFilesAsZip } from "@/lib/pdf/export-pdf";
import {
  savePdfBytes,
  sanitizePdfFilename,
  sanitizeOutputFilename,
} from "@/lib/pdf/save-file";
import { OutputFilenameInput } from "@/components/tools/output-filename-input";
import { formatBytes } from "@/lib/utils";
import { PDFDocumentMetadata, PDFPageInfo } from "@/types/pdf";

export default function SplitPdfPage() {
  const [documentMeta, setDocumentMeta] = React.useState<PDFDocumentMetadata | null>(null);
  const [pdfDocProxy, setPdfDocProxy] = React.useState<PDFDocumentProxy | null>(null);
  const [rawBytes, setRawBytes] = React.useState<Uint8Array | null>(null);
  const [pages, setPages] = React.useState<PDFPageInfo[]>([]);
  const [thumbnails, setThumbnails] = React.useState<Record<number, string>>({});

  // Split modes & selection state
  type SplitMode = "custom" | "chunks" | "individual";
  const [splitMode, setSplitMode] = React.useState<SplitMode>("custom");
  const [chunkSizeInput, setChunkSizeInput] = React.useState<string>("2");
  const [selectedIndices, setSelectedIndices] = React.useState<number[]>([]);
  const [rangeInput, setRangeInput] = React.useState<string>("");
  const [rangeError, setRangeError] = React.useState<string | null>(null);
  const [outputFilename, setOutputFilename] = React.useState("extracted-pages.pdf");
  const [splitProgress, setSplitProgress] = React.useState<{
    completed: number;
    total: number;
  } | null>(null);

  const [isLoading, setIsLoading] = React.useState(false);
  const [isExtracting, setIsExtracting] = React.useState(false);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const activeProxyRef = React.useRef<PDFDocumentProxy | null>(null);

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
          // Safe disposal
        }
      }
    };
  }, []);

  /**
   * Helper to format an array of 0-based indices into a human-readable range string
   */
  const formatIndicesToRange = (indices: number[]): string => {
    if (indices.length === 0) return "";
    const sorted = [...indices].sort((a, b) => a - b);
    const ranges: string[] = [];

    let start = sorted[0];
    let prev = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      const curr = sorted[i];
      if (curr === prev + 1) {
        prev = curr;
      } else {
        ranges.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
        start = curr;
        prev = curr;
      }
    }
    ranges.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
    return ranges.join(", ");
  };

  /**
   * Loads a PDF file and initiates thumbnail rendering
   */
  const handleFile = async (file: File) => {
    if (!file) return;

    setIsLoading(true);
    setStatusNotice(null);

    try {
      if (activeProxyRef.current) {
        try {
          await activeProxyRef.current.destroy();
        } catch {
          // Safe
        }
      }

      const loaded = await loadPDFDocument(file);
      activeProxyRef.current = loaded.pdfDocProxy;

      setPdfDocProxy(loaded.pdfDocProxy);
      setRawBytes(loaded.rawBytes);
      setDocumentMeta(loaded.metadata);
      setPages(loaded.pages);
      const baseName = loaded.metadata.name.replace(/\.[^/.]+$/, "");
      setOutputFilename(`${baseName}-extracted.pdf`);
      if (loaded.warnings && loaded.warnings.length > 0) {
        setStatusNotice({
          type: "warning",
          message: loaded.warnings.join(" "),
        });
      }

      // Default: select first page
      setSelectedIndices([0]);
      setRangeInput("1");
      setRangeError(null);
      setThumbnails({});

      // Generate thumbnails for all pages sequentially
      const total = loaded.metadata.pageCount;
      for (let p = 1; p <= total; p++) {
        try {
          const thumb = await renderPageThumbnail(loaded.pdfDocProxy, p, 180);
          setThumbnails((prev) => ({ ...prev, [p - 1]: thumb }));
        } catch {
          // Ignore individual thumbnail render failures
        }
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to parse PDF document.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      handleFile(files[0]);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  /**
   * Toggle a single page in grid selection
   */
  const togglePageSelection = (zeroIndex: number) => {
    let next: number[];
    if (selectedIndices.includes(zeroIndex)) {
      next = selectedIndices.filter((idx) => idx !== zeroIndex);
    } else {
      next = [...selectedIndices, zeroIndex];
    }
    setSelectedIndices(next);
    setRangeInput(formatIndicesToRange(next));
    setRangeError(null);
  };

  /**
   * Updates selection from range input field
   */
  const handleRangeInputChange = (val: string) => {
    setRangeInput(val);
    if (!documentMeta) return;

    if (val.trim().length === 0) {
      setSelectedIndices([]);
      setRangeError(null);
      return;
    }

    const parsed = parsePageRanges(val, documentMeta.pageCount);
    if (parsed.valid) {
      setSelectedIndices(parsed.pageIndices);
      setRangeError(null);
    } else {
      setRangeError(parsed.error || "Invalid range syntax.");
    }
  };

  const selectAll = () => {
    if (!documentMeta) return;
    const all = Array.from({ length: documentMeta.pageCount }, (_, i) => i);
    setSelectedIndices(all);
    setRangeInput(formatIndicesToRange(all));
    setRangeError(null);
  };

  const clearSelection = () => {
    setSelectedIndices([]);
    setRangeInput("");
    setRangeError(null);
  };

  const invertSelection = () => {
    if (!documentMeta) return;
    const all = Array.from({ length: documentMeta.pageCount }, (_, i) => i);
    const inverted = all.filter((idx) => !selectedIndices.includes(idx));
    setSelectedIndices(inverted);
    setRangeInput(formatIndicesToRange(inverted));
    setRangeError(null);
  };

  const selectPreset = (preset: "odd" | "even") => {
    if (!documentMeta) return;
    const presetIndices = getPresetPageIndices(documentMeta.pageCount, preset);
    setSelectedIndices(presetIndices);
    setRangeInput(formatIndicesToRange(presetIndices));
    setRangeError(null);
  };

  const parsedChunkSize = Number(chunkSizeInput);
  const isChunkSizeValid =
    Number.isInteger(parsedChunkSize) && parsedChunkSize >= 1;

  const isMultiFileOutput =
    documentMeta !== null &&
    ((splitMode === "individual" && documentMeta.pageCount > 1) ||
      (splitMode === "chunks" &&
        isChunkSizeValid &&
        Math.ceil(documentMeta.pageCount / parsedChunkSize) > 1));

  const targetExtension = isMultiFileOutput ? ".zip" : ".pdf";

  const handleModeChange = (nextMode: SplitMode) => {
    setSplitMode(nextMode);
    if (!documentMeta) return;
    const baseName = documentMeta.name.replace(/\.[^/.]+$/, "");
    if (nextMode === "custom") {
      setOutputFilename(`${baseName}-extracted.pdf`);
    } else if (nextMode === "chunks") {
      setOutputFilename(`${baseName}-split-chunks.zip`);
    } else {
      setOutputFilename(`${baseName}-individual-pages.zip`);
    }
  };

  /**
   * Executes page extraction or chunked ZIP splitting
   */
  const handleExtract = async () => {
    if (!rawBytes || !documentMeta) return;

    if (splitMode === "custom" && selectedIndices.length === 0) {
      setStatusNotice({
        type: "warning",
        message: "Please select at least one page to extract.",
      });
      return;
    }

    if (splitMode === "chunks" && !isChunkSizeValid) {
      setStatusNotice({
        type: "warning",
        message: "Chunk size must be a positive whole number (at least 1).",
      });
      return;
    }

    const sanitizedName = sanitizeOutputFilename(outputFilename, targetExtension);
    if (!sanitizedName.valid) {
      setStatusNotice({
        type: "warning",
        message: sanitizedName.error || "Please provide a valid output filename.",
      });
      return;
    }

    setIsExtracting(true);
    setStatusNotice(null);
    setSplitProgress(null);

    try {
      const baseName = documentMeta.name.replace(/\.[^/.]+$/, "");

      if (splitMode === "custom") {
        const extractedBytes = await splitOrExtractPDF({
          bytes: rawBytes,
          pageIndices: selectedIndices,
        });

        const saveResult = await savePdfBytes(
          extractedBytes,
          sanitizedName.filename
        );
        if (saveResult.cancelled) {
          return;
        }

        setStatusNotice({
          type: "success",
          message: `Successfully extracted ${selectedIndices.length} ${
            selectedIndices.length === 1 ? "page" : "pages"
          } into "${saveResult.filename}"!`,
        });
      } else {
        const effectiveChunkSize =
          splitMode === "individual" ? 1 : parsedChunkSize;
        const chunks = await splitPdfIntoChunks(rawBytes, effectiveChunkSize, {
          baseName,
          onProgress: (completed, total) =>
            setSplitProgress({ completed, total }),
        });

        if (chunks.length === 1) {
          const singleName = sanitizePdfFilename(sanitizedName.filename).filename;
          const saveResult = await savePdfBytes(chunks[0].bytes, singleName);
          if (saveResult.cancelled) return;
          setStatusNotice({
            type: "success",
            message: `Saved single split PDF "${saveResult.filename}".`,
          });
        } else {
          await downloadFilesAsZip(chunks, sanitizedName.filename);
          setStatusNotice({
            type: "success",
            message: `Created ${chunks.length} split PDF files bundled into "${sanitizedName.filename}"!`,
          });
        }
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to split PDF document.",
      });
    } finally {
      setIsExtracting(false);
      setSplitProgress(null);
    }
  };

  const handleCloseDocument = async () => {
    if (activeProxyRef.current) {
      try {
        await activeProxyRef.current.destroy();
      } catch {
        // Safe
      }
      activeProxyRef.current = null;
    }
    setPdfDocProxy(null);
    setRawBytes(null);
    setDocumentMeta(null);
    setPages([]);
    setThumbnails({});
    setSelectedIndices([]);
    setRangeInput("");
    setRangeError(null);
    setStatusNotice(null);
  };

  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-neutral-950">
      <Header />

      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full">
        {/* Back Link */}
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>

        {/* Title */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Scissors className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                Split & Extract Pages
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Select specific pages or type custom page ranges to extract into a new PDF.
              </p>
            </div>
          </div>

          <Badge variant="success" className="gap-1.5 py-1 px-3 text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Ready
          </Badge>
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

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={handleInputChange}
        />

        {/* Empty State / Upload Dropzone */}
        {!documentMeta ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-amber-500 dark:hover:border-amber-400 rounded-2xl p-10 sm:p-14 text-center cursor-pointer transition-colors bg-neutral-50/50 dark:bg-neutral-900/30 flex flex-col items-center justify-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              {isLoading ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : (
                <Upload className="w-8 h-8" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {isLoading ? "Loading document..." : "Select or drag a PDF here to extract pages"}
              </h3>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                Open any unencrypted PDF document up to 50 MB.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 pointer-events-none"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose PDF Document</span>
            </Button>

            <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-2 font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>100% Client-Side Processing • Your documents are private</span>
            </div>
          </div>
        ) : (
          /* Active Document Workspace */
          <div className="space-y-6">
            {/* Document Details & Global Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    {documentMeta.name}
                  </h3>
                  <p className="text-[11px] text-neutral-500">
                    {documentMeta.pageCount} {documentMeta.pageCount === 1 ? "page" : "pages"} • {formatBytes(documentMeta.size)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs h-8"
                >
                  Change File
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCloseDocument}
                  className="text-xs h-8 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                >
                  <XCircle className="w-4 h-4 mr-1" />
                  Close
                </Button>
              </div>
            </div>

            {/* Split Mode Selector & Controls */}
            <div className="p-4 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-4">
              <div
                role="tablist"
                aria-label="Split Mode"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-neutral-100 dark:bg-neutral-800/80"
              >
                {(
                  [
                    { id: "custom", label: "Custom Ranges" },
                    { id: "chunks", label: "Every N Pages" },
                    { id: "individual", label: "Individual Pages" },
                  ] as const
                ).map((modeTab) => (
                  <button
                    key={modeTab.id}
                    type="button"
                    role="tab"
                    aria-selected={splitMode === modeTab.id}
                    onClick={() => handleModeChange(modeTab.id)}
                    className={`py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                      splitMode === modeTab.id
                        ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                        : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                    }`}
                  >
                    {modeTab.label}
                  </button>
                ))}
              </div>

              {splitMode === "custom" ? (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                        Selected Pages ({selectedIndices.length} of {documentMeta.pageCount})
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={selectAll}
                        className="text-xs h-7 px-2.5"
                      >
                        Select All
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => selectPreset("odd")}
                        className="text-xs h-7 px-2.5"
                      >
                        Odd
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => selectPreset("even")}
                        className="text-xs h-7 px-2.5"
                      >
                        Even
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={clearSelection}
                        className="text-xs h-7 px-2.5"
                      >
                        Clear
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={invertSelection}
                        className="text-xs h-7 px-2.5"
                      >
                        Invert
                      </Button>
                    </div>
                  </div>

                  {/* Range Input Field */}
                  <div>
                    <label
                      htmlFor="page-range-input"
                      className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                    >
                      Or enter custom page range:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="page-range-input"
                        type="text"
                        value={rangeInput}
                        onChange={(e) => handleRangeInputChange(e.target.value)}
                        placeholder="e.g. 1-3, 5, 8-10"
                        className="flex-1 text-xs px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono"
                      />
                    </div>
                    {rangeError && (
                      <p className="text-[11px] text-red-600 mt-1 font-medium">
                        {rangeError}
                      </p>
                    )}
                  </div>
                </>
              ) : splitMode === "chunks" ? (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <label
                      htmlFor="chunk-size-input"
                      className="text-xs font-medium text-neutral-700 dark:text-neutral-300 shrink-0"
                    >
                      Pages per PDF chunk:
                    </label>
                    <input
                      id="chunk-size-input"
                      type="number"
                      min={1}
                      max={Math.max(1, documentMeta.pageCount)}
                      value={chunkSizeInput}
                      onChange={(e) => setChunkSizeInput(e.target.value)}
                      className="w-28 text-xs px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <span className="text-xs text-neutral-500">
                      {isChunkSizeValid
                        ? `Produces ${Math.ceil(documentMeta.pageCount / parsedChunkSize)} PDF ${
                            Math.ceil(documentMeta.pageCount / parsedChunkSize) === 1
                              ? "file"
                              : "files (.zip)"
                          }`
                        : "Enter a whole number ≥ 1"}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Splits all {documentMeta.pageCount} pages into{" "}
                  <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                    {documentMeta.pageCount} individual 1-page PDF files
                  </span>{" "}
                  {documentMeta.pageCount > 1 ? "bundled as a .zip archive." : "."}
                </p>
              )}
            </div>

            {/* Progress Bar for Multi-Part Splitting */}
            {splitProgress && (
              <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-amber-900 dark:text-amber-200">
                  <span>Splitting PDF chunks locally...</span>
                  <span className="font-mono">
                    {splitProgress.completed} / {splitProgress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-amber-200/70 dark:bg-amber-900/50 overflow-hidden">
                  <div
                    className="h-full bg-amber-600 transition-all duration-150"
                    style={{
                      width: `${Math.round(
                        (splitProgress.completed / Math.max(1, splitProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Page Thumbnail Grid (Custom Ranges mode) */}
            {splitMode === "custom" && (
            <div className="space-y-2">
              <p className="text-xs text-neutral-500">
                Click pages below to select or deselect:
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                {pages.map((p, idx) => {
                  const isSelected = selectedIndices.includes(idx);
                  const thumb = thumbnails[idx];

                  return (
                    <button
                      key={p.pageIndex}
                      type="button"
                      onClick={() => togglePageSelection(idx)}
                      className={`relative flex flex-col items-center p-2 rounded-xl border transition-all text-left group ${
                        isSelected
                          ? "bg-amber-50/50 dark:bg-amber-950/20 border-amber-500 ring-2 ring-amber-500/20 shadow-xs"
                          : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700"
                      }`}
                    >
                      {/* Selection Checkmark Badge */}
                      <div
                        className={`absolute top-3 right-3 z-10 w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                          isSelected
                            ? "bg-amber-600 text-white"
                            : "bg-neutral-200/80 dark:bg-neutral-800 text-transparent group-hover:text-neutral-400"
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </div>

                      {/* Thumbnail Preview */}
                      <div className="w-full aspect-[3/4] bg-neutral-100 dark:bg-neutral-800 rounded-lg flex items-center justify-center overflow-hidden mb-2">
                        {thumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumb}
                            alt={`Page ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-neutral-400">
                            <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
                            <span className="text-[10px]">Loading...</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between w-full px-1">
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          Page {idx + 1}
                        </span>
                        {isSelected && (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            Selected
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
            )}

            {/* Bottom Extraction Bar */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
                <OutputFilenameInput
                  id="split-output-filename"
                  value={outputFilename}
                  onChange={setOutputFilename}
                  disabled={isExtracting}
                  extension={targetExtension}
                  placeholder={`extracted-pages${targetExtension}`}
                />
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Extracted locally without modifying original</span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={
                  (splitMode === "custom" && selectedIndices.length === 0) ||
                  (splitMode === "chunks" && !isChunkSizeValid) ||
                  isExtracting ||
                  !sanitizeOutputFilename(outputFilename, targetExtension).valid
                }
                onClick={handleExtract}
                className="w-full sm:w-auto text-sm px-6 gap-2"
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {splitMode === "custom"
                        ? "Extracting pages..."
                        : "Splitting PDF..."}
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>
                      {splitMode === "custom"
                        ? `Extract ${selectedIndices.length} ${
                            selectedIndices.length === 1 ? "Page" : "Pages"
                          }`
                        : isMultiFileOutput
                        ? "Split & Download ZIP"
                        : "Split PDF"}
                    </span>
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
