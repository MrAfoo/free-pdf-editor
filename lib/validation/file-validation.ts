import { FileValidationResult } from "@/types/pdf";

export const SOFT_WARN_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const DEFAULT_MAX_FILE_SIZE_BYTES = 150 * 1024 * 1024; // 150 MB
export const SOFT_WARN_PAGE_COUNT = 300;
export const DEFAULT_MAX_PAGE_COUNT = 1000;
export const SUPPORTED_PDF_MIME_TYPES = ["application/pdf"];
export const SUPPORTED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export interface ValidatePdfOptions {
  maxSizeBytes?: number;
  softWarnSizeBytes?: number;
}

/**
 * Validates a PDF file for extension, MIME type, and size constraints.
 */
export function validatePdfFile(
  file: File,
  options: ValidatePdfOptions = {}
): FileValidationResult {
  const maxSize = options.maxSizeBytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;
  const softWarnSize = options.softWarnSizeBytes ?? SOFT_WARN_FILE_SIZE_BYTES;

  if (!file) {
    return { valid: false, error: "No file was provided." };
  }

  // Size validation
  if (file.size <= 0) {
    return { valid: false, error: "The selected file is empty." };
  }

  if (file.size > maxSize) {
    const maxSizeMB = Math.round(maxSize / (1024 * 1024));
    return {
      valid: false,
      error: `File size exceeds the ${maxSizeMB} MB limit. Please select a smaller PDF.`,
    };
  }

  // Name and extension validation
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".pdf")) {
    return {
      valid: false,
      error: "Invalid file type. Only files ending with .pdf are supported.",
    };
  }

  // MIME type validation (relaxed check if browser doesn't report it)
  if (file.type && !SUPPORTED_PDF_MIME_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: `Unsupported MIME type "${file.type}". Please upload a standard PDF document.`,
    };
  }

  if (maxSize > softWarnSize && file.size > softWarnSize) {
    const sizeMB = Math.round(file.size / (1024 * 1024));
    return {
      valid: true,
      warning: `Large PDF detected (${sizeMB} MB). Browser processing may take longer.`,
    };
  }

  return { valid: true };
}

/**
 * Validates an image file for image-to-PDF conversion.
 */
export function validateImageFile(
  file: File,
  maxSizeBytes: number = 25 * 1024 * 1024
): FileValidationResult {
  if (!file) {
    return { valid: false, error: "No image file provided." };
  }

  if (file.size <= 0) {
    return { valid: false, error: "The selected image is empty." };
  }

  if (file.size > maxSizeBytes) {
    const maxSizeMB = Math.round(maxSizeBytes / (1024 * 1024));
    return {
      valid: false,
      error: `Image exceeds the ${maxSizeMB} MB limit.`,
    };
  }

  const validExts = [".jpg", ".jpeg", ".png", ".webp"];
  const lowerName = file.name.toLowerCase();
  const hasValidExt = validExts.some((ext) => lowerName.endsWith(ext));

  if (!hasValidExt) {
    return {
      valid: false,
      error: "Supported image formats are JPEG, PNG, and WebP.",
    };
  }

  return { valid: true };
}

/**
 * Validates document page count against browser memory stability limits.
 */
export function validatePageCount(
  pageCount: number,
  maxPages: number = DEFAULT_MAX_PAGE_COUNT,
  softWarnPages: number = SOFT_WARN_PAGE_COUNT
): FileValidationResult {
  if (pageCount <= 0) {
    return { valid: false, error: "The document contains no valid pages." };
  }

  if (pageCount > maxPages) {
    return {
      valid: false,
      error: `Document has ${pageCount} pages, exceeding the safe browser limit of ${maxPages} pages. To prevent browser memory exhaustion, please split the document first.`,
    };
  }

  if (maxPages > softWarnPages && pageCount > softWarnPages) {
    return {
      valid: true,
      warning: `Large document detected (${pageCount} pages). Rendering and export may run slower in browser memory.`,
    };
  }

  return { valid: true };
}
