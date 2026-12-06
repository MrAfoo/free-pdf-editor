"use client";

import * as React from "react";
import Link from "next/link";
import {
  FileImage,
  Upload,
  Download,
  ArrowLeft,
  ShieldCheck,
  FileText,
  Loader2,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusMessage } from "@/components/ui/status-message";
import { OutputFilenameInput } from "@/components/tools/output-filename-input";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import {
  exportPdfPagesToImages,
  parsePageRanges,
  getPresetPageIndices,
  type PdfImageExportFormat,
} from "@/lib/pdf/tools";
import {
  downloadFileBytes,
  downloadFilesAsZip,
} from "@/lib/pdf/export-pdf";
import { sanitizeOutputFilename } from "@/lib/pdf/save-file";
import { formatBytes } from "@/lib/utils";
import type { PDFDocumentMetadata } from "@/types/pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";

export default function PdfToImagesPage() {
  const [documentMeta, setDocumentMeta] =
    React.useState<PDFDocumentMetadata | null>(null);
  const [rawBytes, setRawBytes] = React.useState<Uint8Array | null>(null);
  const [pdfDocProxy, setPdfDocProxy] =
    React.useState<PDFDocumentProxy | null>(null);

  const [format, setFormat] = React.useState<PdfImageExportFormat>("png");
  const [dpi, setDpi] = React.useState<72 | 150 | 300>(150);
  const [quality, setQuality] = React.useState<number>(0.92);
  const [rangeMode, setRangeMode] = React.useState<"all" | "custom">("all");
  const [rangeInput, setRangeInput] = React.useState<string>("");
  const [outputFilename, setOutputFilename] = React.useState<string>("pages-images.zip");

  const [isLoading, setIsLoading] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);
  const [exportProgress, setExportProgress] = React.useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const activeProxyRef = React.useRef<PDFDocumentProxy | null>(null);

  React.useEffect(() => {
    activeProxyRef.current = pdfDocProxy;
  }, [pdfDocProxy]);

  React.useEffect(() => {
    return () => {
      if (activeProxyRef.current) {
        activeProxyRef.current.destroy().catch(() => {});
      }
    };
  }, []);

  const parsedRange = React.useMemo(() => {
    if (!documentMeta) {
      return { valid: false, pageIndices: [] as number[], error: undefined };
    }
    if (rangeMode === "all") {
      return {
        valid: true,
        pageIndices: Array.from({ length: documentMeta.pageCount }, (_, i) => i),
        error: undefined,
      };
    }
    return parsePageRanges(rangeInput, documentMeta.pageCount);
  }, [documentMeta, rangeMode, rangeInput]);

  const targetCount = parsedRange.valid ? parsedRange.pageIndices.length : 0;
  const targetExtension =
    targetCount === 1 ? (format === "jpeg" ? ".jpg" : ".png") : ".zip";

  const handleFile = async (file: File) => {
    setIsLoading(true);
    setStatusNotice(null);

    try {
      if (activeProxyRef.current) {
        await activeProxyRef.current.destroy().catch(() => {});
      }

      const loaded = await loadPDFDocument(file);
      activeProxyRef.current = loaded.pdfDocProxy;
      setPdfDocProxy(loaded.pdfDocProxy);
      setRawBytes(loaded.rawBytes);
      setDocumentMeta(loaded.metadata);
      setRangeMode("all");
      setRangeInput(`1-${loaded.metadata.pageCount}`);

      const baseName = loaded.metadata.name.replace(/\.[^/.]+$/, "");
      const ext =
        loaded.metadata.pageCount === 1
          ? format === "jpeg"
            ? ".jpg"
            : ".png"
          : ".zip";
      setOutputFilename(`${baseName}${ext}`);

      if (loaded.warnings && loaded.warnings.length > 0) {
        setStatusNotice({
          type: "warning",
          message: loaded.warnings.join(" "),
        });
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message:
          e?.message ||
          "Failed to open PDF file. Ensure it is a valid, unencrypted PDF.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloseDocument = async () => {
    if (activeProxyRef.current) {
      await activeProxyRef.current.destroy().catch(() => {});
      activeProxyRef.current = null;
    }
    setPdfDocProxy(null);
    setRawBytes(null);
    setDocumentMeta(null);
    setRangeInput("");
    setStatusNotice(null);
  };

  const handleExportImages = async () => {
    if (!rawBytes || !documentMeta) return;
    if (!parsedRange.valid || parsedRange.pageIndices.length === 0) {
      setStatusNotice({
        type: "warning",
        message: parsedRange.error || "Please select at least one page.",
      });
      return;
    }

    const sanitizedName = sanitizeOutputFilename(outputFilename, targetExtension);
    if (!sanitizedName.valid) {
      setStatusNotice({
        type: "warning",
        message: sanitizedName.error || "Please enter a valid output filename.",
      });
      return;
    }

    setIsExporting(true);
    setStatusNotice(null);
    setExportProgress(null);

    try {
      const baseName = documentMeta.name.replace(/\.[^/.]+$/, "");
      const { files, warnings } = await exportPdfPagesToImages(rawBytes, {
        format,
        dpi,
        quality,
        pageIndices: parsedRange.pageIndices,
        baseName,
        onProgress: (completed, total) =>
          setExportProgress({ completed, total }),
      });

      if (files.length === 1) {
        const single = files[0];
        downloadFileBytes(single.bytes, sanitizedName.filename, single.mimeType);
      } else {
        await downloadFilesAsZip(files, sanitizedName.filename);
      }

      if (warnings.length > 0) {
        setStatusNotice({
          type: "warning",
          message: `Exported ${files.length} ${
            files.length === 1 ? "image" : "images"
          } as "${sanitizedName.filename}". Note: ${warnings[0]}`,
        });
      } else {
        setStatusNotice({
          type: "success",
          message: `Successfully exported ${files.length} ${format.toUpperCase()} ${
            files.length === 1 ? "image" : "images"
          } (${dpi} DPI) into "${sanitizedName.filename}"!`,
        });
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to export PDF pages as images.",
      });
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-neutral-950">
      <Header />

      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full">
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-6 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400 flex items-center justify-center shrink-0">
              <FileImage className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                PDF to Images Converter
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Render PDF pages to PNG or JPEG images at 72, 150, or 300 DPI.
              </p>
            </div>
          </div>

          <Badge variant="success" className="gap-1.5 py-1 px-3 text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Ready
          </Badge>
        </div>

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
          onChange={(e) => {
            if (e.target.files?.[0]) handleFile(e.target.files[0]);
            e.target.value = "";
          }}
        />

        {!documentMeta ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-sky-500 dark:hover:border-sky-400 rounded-2xl p-10 sm:p-14 text-center cursor-pointer transition-colors bg-neutral-50/50 dark:bg-neutral-900/30 flex flex-col items-center justify-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              {isLoading ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : (
                <Upload className="w-8 h-8" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {isLoading ? "Loading document..." : "Select or drag a PDF file"}
              </h3>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                Single-page exports download directly; multi-page exports bundle cleanly as a .zip archive.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 pointer-events-none"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose PDF File</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Document Info */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    {documentMeta.name}
                  </h3>
                  <p className="text-[11px] text-neutral-500">
                    {documentMeta.pageCount}{" "}
                    {documentMeta.pageCount === 1 ? "page" : "pages"} •{" "}
                    {formatBytes(documentMeta.size)}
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

            {/* Export Options */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <div className="space-y-2">
                <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  Image Format
                </span>
                <div className="flex items-center gap-2">
                  {(["png", "jpeg"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={format === fmt}
                      onClick={() => setFormat(fmt)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        format === fmt
                          ? "bg-sky-600 text-white border-sky-600"
                          : "bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                      }`}
                    >
                      {fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  Resolution (DPI)
                </span>
                <div className="flex items-center gap-2">
                  {([72, 150, 300] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={dpi === d}
                      onClick={() => setDpi(d)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        dpi === d
                          ? "bg-sky-600 text-white border-sky-600"
                          : "bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                      }`}
                    >
                      {d} DPI
                    </button>
                  ))}
                </div>
              </div>

              {format === "jpeg" && (
                <div className="space-y-2 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="jpeg-quality-range"
                      className="text-xs font-medium text-neutral-700 dark:text-neutral-300"
                    >
                      JPEG Quality
                    </label>
                    <span className="text-xs font-mono text-neutral-500">
                      {Math.round(quality * 100)}%
                    </span>
                  </div>
                  <input
                    id="jpeg-quality-range"
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.05}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />
                </div>
              )}

              <div className="space-y-2 md:col-span-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    Pages ({targetCount} of {documentMeta.pageCount} selected)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRangeMode("all");
                        setRangeInput(`1-${documentMeta.pageCount}`);
                      }}
                      className="text-xs h-7 px-2.5"
                    >
                      All Pages
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const odd = getPresetPageIndices(documentMeta.pageCount, "odd").map(
                          (idx) => idx + 1
                        );
                        setRangeMode("custom");
                        setRangeInput(odd.join(", "));
                      }}
                      className="text-xs h-7 px-2.5"
                    >
                      Odd
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const even = getPresetPageIndices(documentMeta.pageCount, "even").map(
                          (idx) => idx + 1
                        );
                        setRangeMode("custom");
                        setRangeInput(even.join(", "));
                      }}
                      className="text-xs h-7 px-2.5"
                    >
                      Even
                    </Button>
                  </div>
                </div>

                <input
                  type="text"
                  aria-label="Pages to export as images"
                  value={rangeInput}
                  onChange={(e) => {
                    setRangeMode("custom");
                    setRangeInput(e.target.value);
                  }}
                  placeholder="e.g. 1-3, 5"
                  className="w-full text-xs px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                {rangeMode === "custom" && parsedRange.error && (
                  <p role="alert" className="text-[11px] text-red-600 font-medium">
                    {parsedRange.error}
                  </p>
                )}
              </div>
            </div>

            {exportProgress && (
              <div className="p-3 rounded-xl bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-sky-900 dark:text-sky-200">
                  <span>Rendering pages to {format.toUpperCase()}...</span>
                  <span className="font-mono">
                    {exportProgress.completed} / {exportProgress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-sky-200/70 dark:bg-sky-900/50 overflow-hidden">
                  <div
                    className="h-full bg-sky-600 transition-all duration-150"
                    style={{
                      width: `${Math.round(
                        (exportProgress.completed / Math.max(1, exportProgress.total)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Export Action Bar */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
                <OutputFilenameInput
                  id="pdf-to-images-output-filename"
                  value={outputFilename}
                  onChange={setOutputFilename}
                  disabled={isExporting}
                  extension={targetExtension}
                  placeholder={`export${targetExtension}`}
                />
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Rendered locally in browser memory</span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={
                  !parsedRange.valid ||
                  targetCount === 0 ||
                  isExporting ||
                  !sanitizeOutputFilename(outputFilename, targetExtension).valid
                }
                onClick={handleExportImages}
                className="w-full sm:w-auto text-sm px-6 gap-2"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Exporting images...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>
                      {targetCount === 1
                        ? `Export ${format.toUpperCase()}`
                        : `Export ${targetCount} Images (.zip)`}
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
