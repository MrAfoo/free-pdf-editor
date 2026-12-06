"use client";

import * as React from "react";
import Link from "next/link";
import {
  Image as ImageIcon,
  ArrowLeft,
  ArrowLeft as ArrowLeftIcon,
  ArrowRight as ArrowRightIcon,
  Trash2,
  Upload,
  Plus,
  Loader2,
  ShieldCheck,
  CheckCircle2,
  Download,
  Settings,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusMessage } from "@/components/ui/status-message";
import {
  imagesToPDF,
  readImageFileAsBytes,
  ImageInputItem,
  PageSizeOption,
  OrientationOption,
} from "@/lib/pdf/tools";
import { savePdfBytes, sanitizePdfFilename } from "@/lib/pdf/save-file";
import { OutputFilenameInput } from "@/components/tools/output-filename-input";
import { formatBytes } from "@/lib/utils";

interface UploadedImageItem {
  id: string;
  file: File;
  name: string;
  size: number;
  previewUrl: string;
  width: number;
  height: number;
}

export default function ImagesToPdfPage() {
  const [images, setImages] = React.useState<UploadedImageItem[]>([]);
  const [outputFilename, setOutputFilename] = React.useState("converted-images.pdf");
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [isReading, setIsReading] = React.useState(false);
  const [statusNotice, setStatusNotice] = React.useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  } | null>(null);

  // Conversion options
  const [pageSize, setPageSize] = React.useState<PageSizeOption>("A4");
  const [orientation, setOrientation] = React.useState<OrientationOption>("AUTO");
  const [margin, setMargin] = React.useState<number>(20);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const imagesRef = React.useRef<UploadedImageItem[]>([]);
  React.useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  // Revoke remaining preview object URLs only when unmounting
  React.useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, []);

  /**
   * Process selected image files
   */
  const handleFiles = async (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;

    setIsReading(true);
    setStatusNotice(null);

    const newItems: UploadedImageItem[] = [];
    const errors: string[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const mime = file.type.toLowerCase();

      // Check image format
      if (!mime.startsWith("image/")) {
        errors.push(`"${file.name}" is not an image file.`);
        continue;
      }

      // Max file size: 25 MB per image
      if (file.size > 25 * 1024 * 1024) {
        errors.push(`"${file.name}" exceeds the 25 MB limit.`);
        continue;
      }

      try {
        const previewUrl = URL.createObjectURL(file);

        // Get image dimensions
        const dims = await new Promise<{ width: number; height: number }>(
          (resolve, reject) => {
            const img = new Image();
            img.onload = () =>
              resolve({
                width: img.naturalWidth || 800,
                height: img.naturalHeight || 600,
              });
            img.onerror = () => reject(new Error("Unable to read image dimensions."));
            img.src = previewUrl;
          }
        );

        newItems.push({
          id: `${file.name}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          file,
          name: file.name,
          size: file.size,
          previewUrl,
          width: dims.width,
          height: dims.height,
        });
      } catch (err: unknown) {
        const e = err as { message?: string };
        errors.push(`"${file.name}": ${e?.message || "Failed to load image."}`);
      }
    }

    if (newItems.length > 0) {
      setImages((prev) => [...prev, ...newItems]);
    }

    if (errors.length > 0) {
      setStatusNotice({
        type: "error",
        message: errors.join(" "),
      });
    }

    setIsReading(false);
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

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      void handleFiles(droppedFiles);
    }
  };

  const moveImage = (index: number, direction: "prev" | "next") => {
    const targetIndex = direction === "prev" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= images.length) return;

    const newImages = [...images];
    const temp = newImages[index];
    newImages[index] = newImages[targetIndex];
    newImages[targetIndex] = temp;
    setImages(newImages);
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const removed = prev.find((img) => img.id === id);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((img) => img.id !== id);
    });
  };

  const clearAll = () => {
    images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setImages([]);
  };

  /**
   * Converts all images into a PDF document
   */
  const handleConvert = async () => {
    if (images.length === 0) {
      setStatusNotice({
        type: "warning",
        message: "Please add at least one image to convert.",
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
      const items: ImageInputItem[] = [];

      for (const item of images) {
        const { bytes, mimeType } = await readImageFileAsBytes(item.file);
        items.push({
          bytes,
          mimeType,
          name: item.name,
        });
      }

      const pdfBytes = await imagesToPDF(items, {
        pageSize,
        orientation,
        margin,
      });

      const saveResult = await savePdfBytes(pdfBytes, sanitizedName.filename);
      if (saveResult.cancelled) {
        return;
      }

      setStatusNotice({
        type: "success",
        message: `Successfully converted ${images.length} ${
          images.length === 1 ? "image" : "images"
        } into "${saveResult.filename}"!`,
      });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setStatusNotice({
        type: "error",
        message: e?.message || "Failed to convert images to PDF.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const totalSize = images.reduce((acc, curr) => acc + curr.size, 0);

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
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ImageIcon className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                Images to PDF Converter
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Convert JPEG, PNG, and WebP images into a formatted PDF document.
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
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          onChange={handleInputChange}
        />

        {/* Empty State / Upload Dropzone */}
        {images.length === 0 ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-emerald-500 dark:hover:border-emerald-400 rounded-2xl p-10 sm:p-14 text-center cursor-pointer transition-colors bg-neutral-50/50 dark:bg-neutral-900/30 flex flex-col items-center justify-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              {isReading ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : (
                <Upload className="w-8 h-8" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {isReading ? "Loading images..." : "Select or drag images here"}
              </h3>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                Supports PNG, JPEG, and WebP files. You can arrange sequence and format options.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 pointer-events-none"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose Image Files</span>
            </Button>

            <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-2 font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>100% Client-Side Conversion • No server uploads</span>
            </div>
          </div>
        ) : (
          /* Active Image Queue Workspace */
          <div className="space-y-6">
            {/* Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <div className="text-xs text-neutral-600 dark:text-neutral-400">
                <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                  {images.length} {images.length === 1 ? "image" : "images"}
                </span>{" "}
                • {formatBytes(totalSize)}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing || isReading}
                  className="text-xs h-8 gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Images</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearAll}
                  disabled={isProcessing}
                  className="text-xs h-8 text-neutral-500 hover:text-red-600"
                >
                  <span>Clear All</span>
                </Button>
              </div>
            </div>

            {/* Page Format & Layout Settings */}
            <div className="p-4 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                <Settings className="w-3.5 h-3.5 text-neutral-500" />
                <span>Page Layout Options</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {/* Page Size */}
                <div className="space-y-1">
                  <label
                    htmlFor="page-size-select"
                    className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400"
                  >
                    Page Format
                  </label>
                  <select
                    id="page-size-select"
                    value={pageSize}
                    onChange={(e) => setPageSize(e.target.value as PageSizeOption)}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="A4">A4 (Standard 210 × 297 mm)</option>
                    <option value="LETTER">US Letter (8.5 × 11 in)</option>
                    <option value="FIT">Fit Page to Image (Full resolution)</option>
                  </select>
                </div>

                {/* Orientation */}
                <div className="space-y-1">
                  <label
                    htmlFor="orientation-select"
                    className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400"
                  >
                    Orientation
                  </label>
                  <select
                    id="orientation-select"
                    disabled={pageSize === "FIT"}
                    value={orientation}
                    onChange={(e) =>
                      setOrientation(e.target.value as OrientationOption)
                    }
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40"
                  >
                    <option value="AUTO">Auto (Match Image Aspect)</option>
                    <option value="PORTRAIT">Portrait</option>
                    <option value="LANDSCAPE">Landscape</option>
                  </select>
                </div>

                {/* Margins */}
                <div className="space-y-1">
                  <label
                    htmlFor="margin-select"
                    className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400"
                  >
                    Margin
                  </label>
                  <select
                    id="margin-select"
                    disabled={pageSize === "FIT"}
                    value={margin}
                    onChange={(e) => setMargin(Number(e.target.value))}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-40"
                  >
                    <option value={0}>None (0 pt)</option>
                    <option value={20}>Small (20 pt)</option>
                    <option value={40}>Standard (40 pt)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Image Preview Grid */}
            <div className="space-y-2">
              <p className="text-xs text-neutral-500">
                Arrange image order (each image forms one PDF page):
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {images.map((item, idx) => (
                  <div
                    key={item.id}
                    className="relative flex flex-col p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
                  >
                    {/* Page Number Badge */}
                    <div className="absolute top-4 left-4 z-10 w-6 h-6 rounded-md bg-neutral-900/80 text-white text-[11px] font-semibold flex items-center justify-center shadow-xs">
                      {idx + 1}
                    </div>

                    {/* Image Preview */}
                    <div className="w-full aspect-[4/3] bg-neutral-100 dark:bg-neutral-800 rounded-lg overflow-hidden flex items-center justify-center mb-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="w-full h-full object-contain"
                      />
                    </div>

                    {/* Details */}
                    <div className="mb-2">
                      <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {item.name}
                      </p>
                      <p className="text-[10px] text-neutral-500">
                        {item.width} × {item.height} px • {formatBytes(item.size)}
                      </p>
                    </div>

                    {/* Reorder and Delete Controls */}
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800 mt-auto">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0 || isProcessing}
                          onClick={() => moveImage(idx, "prev")}
                          title="Move earlier"
                          aria-label={`Move ${item.name} earlier`}
                          className="p-1 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <ArrowLeftIcon className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === images.length - 1 || isProcessing}
                          onClick={() => moveImage(idx, "next")}
                          title="Move later"
                          aria-label={`Move ${item.name} later`}
                          className="p-1 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <ArrowRightIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => removeImage(item.id)}
                        title="Remove image"
                        aria-label={`Remove ${item.name}`}
                        className="p-1 rounded-md text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Convert CTA */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
                <OutputFilenameInput
                  id="images-output-filename"
                  value={outputFilename}
                  onChange={setOutputFilename}
                  disabled={isProcessing}
                  placeholder="converted-images.pdf"
                />
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Conversion runs locally in browser memory</span>
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={
                  images.length === 0 ||
                  isProcessing ||
                  !sanitizePdfFilename(outputFilename).valid
                }
                onClick={handleConvert}
                className="w-full sm:w-auto text-sm px-6 gap-2"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Converting to PDF...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>
                      Convert {images.length}{" "}
                      {images.length === 1 ? "Image" : "Images"} to PDF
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
