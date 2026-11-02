import { PDFDocument } from "pdf-lib";

export interface MergeInputItem {
  bytes: Uint8Array;
  name: string;
}

export interface SplitOptions {
  bytes: Uint8Array;
  pageIndices: number[]; // 0-based page indices to extract
}

export interface ParseRangeResult {
  valid: boolean;
  pageIndices: number[]; // 0-based
  error?: string;
}

export type PageSizeOption = "A4" | "LETTER" | "FIT";
export type OrientationOption = "AUTO" | "PORTRAIT" | "LANDSCAPE";

export interface ImageInputItem {
  bytes: Uint8Array;
  mimeType: string;
  name: string;
}

export interface ImagesToPdfOptions {
  pageSize?: PageSizeOption;
  orientation?: OrientationOption;
  margin?: number; // In PDF points (72 pt = 1 in)
}

/**
 * Merges two or more PDF documents into a single PDF, strictly preserving the order provided.
 */
export async function mergePDFDocuments(
  items: MergeInputItem[]
): Promise<Uint8Array> {
  if (!items || items.length < 2) {
    throw new Error("At least two PDF documents are required to perform a merge.");
  }

  const mergedDoc = await PDFDocument.create();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.bytes || item.bytes.byteLength === 0) {
      throw new Error(`Document "${item.name}" contains empty or invalid data.`);
    }

    try {
      const srcDoc = await PDFDocument.load(item.bytes, {
        ignoreEncryption: false,
      });

      const pageIndices = srcDoc.getPageIndices();
      if (pageIndices.length === 0) {
        continue;
      }

      const copiedPages = await mergedDoc.copyPages(srcDoc, pageIndices);
      for (const page of copiedPages) {
        mergedDoc.addPage(page);
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      throw new Error(
        `Failed to parse document "${item.name}": ${e?.message || "Corrupt or password-protected PDF."}`
      );
    }
  }

  if (mergedDoc.getPageCount() === 0) {
    throw new Error("Resulting merged document contains no pages.");
  }

  return await mergedDoc.save();
}

/**
 * Extracts specified pages from a PDF document into a new PDF.
 * Preserves the exact sequence and orientation of requested page indices.
 */
export async function splitOrExtractPDF(
  options: SplitOptions
): Promise<Uint8Array> {
  const { bytes, pageIndices } = options;

  if (!bytes || bytes.byteLength === 0) {
    throw new Error("Source document data is empty.");
  }

  if (!pageIndices || pageIndices.length === 0) {
    throw new Error("Please specify at least one page to extract.");
  }

  const srcDoc = await PDFDocument.load(bytes, {
    ignoreEncryption: false,
  });

  const totalPages = srcDoc.getPageCount();

  // Validate bounds
  for (const idx of pageIndices) {
    if (idx < 0 || idx >= totalPages) {
      throw new Error(
        `Page index ${idx + 1} is out of bounds (document has ${totalPages} ${
          totalPages === 1 ? "page" : "pages"
        }).`
      );
    }
  }

  const newDoc = await PDFDocument.create();
  const copiedPages = await newDoc.copyPages(srcDoc, pageIndices);

  for (const page of copiedPages) {
    newDoc.addPage(page);
  }

  return await newDoc.save();
}

/**
 * Parses user-entered page ranges like "1, 3, 5-8" into validated 0-based page indices.
 * Rejects invalid tokens, out-of-range pages, and inverted ranges (e.g. "8-3").
 */
export function parsePageRanges(
  rangeString: string,
  totalPages: number
): ParseRangeResult {
  if (!rangeString || rangeString.trim().length === 0) {
    return {
      valid: false,
      pageIndices: [],
      error: "Please enter at least one page number or range (e.g. 1-3, 5).",
    };
  }

  if (totalPages <= 0) {
    return {
      valid: false,
      pageIndices: [],
      error: "Document contains no valid pages.",
    };
  }

  const tokens = rangeString.split(",").map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    return {
      valid: false,
      pageIndices: [],
      error: "Please enter valid page numbers separated by commas.",
    };
  }

  const resultIndices: number[] = [];

  for (const token of tokens) {
    // Range syntax: e.g. "3-7"
    if (token.includes("-")) {
      const parts = token.split("-").map((p) => p.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return {
          valid: false,
          pageIndices: [],
          error: `Invalid range syntax "${token}". Expected format: Start-End (e.g. 1-5).`,
        };
      }

      const start = Number(parts[0]);
      const end = Number(parts[1]);

      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        return {
          valid: false,
          pageIndices: [],
          error: `Invalid non-numeric page range "${token}".`,
        };
      }

      if (start <= 0 || end <= 0) {
        return {
          valid: false,
          pageIndices: [],
          error: `Page numbers must be 1 or greater in range "${token}".`,
        };
      }

      if (start > end) {
        return {
          valid: false,
          pageIndices: [],
          error: `Invalid inverted range "${token}". Start page (${start}) cannot exceed end page (${end}).`,
        };
      }

      if (end > totalPages) {
        return {
          valid: false,
          pageIndices: [],
          error: `Page ${end} in range "${token}" exceeds total document pages (${totalPages}).`,
        };
      }

      for (let p = start; p <= end; p++) {
        const zeroIndex = p - 1;
        if (!resultIndices.includes(zeroIndex)) {
          resultIndices.push(zeroIndex);
        }
      }
    } else {
      // Single page syntax: e.g. "4"
      const pageNum = Number(token);
      if (!Number.isInteger(pageNum)) {
        return {
          valid: false,
          pageIndices: [],
          error: `Invalid page value "${token}". Must be a number.`,
        };
      }

      if (pageNum <= 0) {
        return {
          valid: false,
          pageIndices: [],
          error: `Page number must be 1 or greater (got ${pageNum}).`,
        };
      }

      if (pageNum > totalPages) {
        return {
          valid: false,
          pageIndices: [],
          error: `Page ${pageNum} exceeds total document pages (${totalPages}).`,
        };
      }

      const zeroIndex = pageNum - 1;
      if (!resultIndices.includes(zeroIndex)) {
        resultIndices.push(zeroIndex);
      }
    }
  }

  if (resultIndices.length === 0) {
    return {
      valid: false,
      pageIndices: [],
      error: "No valid pages were selected.",
    };
  }

  return {
    valid: true,
    pageIndices: resultIndices,
  };
}

/**
 * Converts a collection of images (PNG, JPEG, WebP) into a clean, formatted PDF document.
 * Scales images proportionally to fit within the specified page format.
 */
export async function imagesToPDF(
  images: ImageInputItem[],
  options: ImagesToPdfOptions = {}
): Promise<Uint8Array> {
  if (!images || images.length === 0) {
    throw new Error("At least one image is required to generate a PDF.");
  }

  const {
    pageSize = "A4",
    orientation = "AUTO",
    margin = 20,
  } = options;

  const newDoc = await PDFDocument.create();

  // Dimensions in PDF points (72 pt/in)
  const standardDimensions: Record<"A4" | "LETTER", { width: number; height: number }> = {
    A4: { width: 595.28, height: 841.89 },
    LETTER: { width: 612, height: 792 },
  };

  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    if (!item.bytes || item.bytes.byteLength === 0) {
      throw new Error(`Image "${item.name}" has no data.`);
    }

    let embeddedImage;
    const mime = item.mimeType.toLowerCase();
    const imageBytes =
      item.bytes instanceof Uint8Array
        ? new Uint8Array(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
        : new Uint8Array(item.bytes);

    try {
      if (mime.includes("png")) {
        embeddedImage = await newDoc.embedPng(imageBytes);
      } else if (mime.includes("jpeg") || mime.includes("jpg")) {
        embeddedImage = await newDoc.embedJpg(imageBytes);
      } else {
        // Fallback detection
        try {
          embeddedImage = await newDoc.embedPng(imageBytes);
        } catch {
          embeddedImage = await newDoc.embedJpg(imageBytes);
        }
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      throw new Error(
        `Failed to embed image "${item.name}": ${e?.message || "Unsupported image format or corrupt file."}`
      );
    }

    const imgWidth = embeddedImage.width;
    const imgHeight = embeddedImage.height;

    let targetPageWidth: number;
    let targetPageHeight: number;
    let effectiveMargin = margin;

    if (pageSize === "FIT") {
      targetPageWidth = imgWidth;
      targetPageHeight = imgHeight;
      effectiveMargin = 0;
    } else {
      const baseDim = standardDimensions[pageSize];
      let isLandscape = false;

      if (orientation === "AUTO") {
        isLandscape = imgWidth > imgHeight;
      } else if (orientation === "LANDSCAPE") {
        isLandscape = true;
      }

      if (isLandscape) {
        targetPageWidth = Math.max(baseDim.width, baseDim.height);
        targetPageHeight = Math.min(baseDim.width, baseDim.height);
      } else {
        targetPageWidth = Math.min(baseDim.width, baseDim.height);
        targetPageHeight = Math.max(baseDim.width, baseDim.height);
      }
    }

    // Usable drawing area
    const availableWidth = Math.max(10, targetPageWidth - 2 * effectiveMargin);
    const availableHeight = Math.max(10, targetPageHeight - 2 * effectiveMargin);

    // Scale image proportionally to fit inside available area
    const scale = Math.min(
      availableWidth / imgWidth,
      availableHeight / imgHeight,
      1.0 // Do not upscale beyond original resolution unless FIT
    );

    const drawWidth = pageSize === "FIT" ? imgWidth : imgWidth * scale;
    const drawHeight = pageSize === "FIT" ? imgHeight : imgHeight * scale;

    // Center image on page
    const drawX = (targetPageWidth - drawWidth) / 2;
    const drawY = (targetPageHeight - drawHeight) / 2;

    const page = newDoc.addPage([targetPageWidth, targetPageHeight]);
    page.drawImage(embeddedImage, {
      x: drawX,
      y: drawY,
      width: drawWidth,
      height: drawHeight,
    });
  }

  return await newDoc.save();
}

/**
 * Helper to convert an uploaded image file into bytes compatible with pdf-lib.
 * If WebP or other browser-supported image, converts via offscreen canvas.
 */
export async function readImageFileAsBytes(
  file: File
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const mime = file.type.toLowerCase();

  // If already PNG or JPEG, return directly
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/jpg") {
    const arrayBuffer = await file.arrayBuffer();
    return {
      bytes: new Uint8Array(arrayBuffer),
      mimeType: mime,
    };
  }

  // If WebP or other format, render to canvas in browser to extract PNG bytes
  if (typeof window !== "undefined") {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || 800;
          canvas.height = img.naturalHeight || 600;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("Unable to create canvas context for image conversion."));
            return;
          }

          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(objectUrl);

          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error("Failed to export image blob."));
              return;
            }
            blob.arrayBuffer().then((ab) => {
              resolve({
                bytes: new Uint8Array(ab),
                mimeType: "image/png",
              });
            });
          }, "image/png");
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`Failed to load image file "${file.name}".`));
      };

      img.src = objectUrl;
    });
  }

  // Fallback
  const arrayBuffer = await file.arrayBuffer();
  return {
    bytes: new Uint8Array(arrayBuffer),
    mimeType: mime || "image/png",
  };
}
