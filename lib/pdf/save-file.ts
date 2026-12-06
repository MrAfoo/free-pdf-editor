import { downloadPdfBytes } from "@/lib/pdf/export-pdf";

/**
 * Extension point for future PDF export options (compression preset, linearization,
 * PDF/A archival profile, encryption/permissions). Passed through ExportDialog -> export pipeline.
 */
export interface PdfExportOptions {
  flattenForms?: boolean;
  compressionPreset?: "none" | "screen" | "ebook" | "printer";
  linearize?: boolean;
  pdfA?: boolean;
  password?: string;
}

export interface SanitizedFilenameResult {
  valid: boolean;
  filename: string;
  error?: string;
}

export interface SavePdfResult {
  saved: boolean;
  cancelled: boolean;
  filename: string;
}

interface SaveFileWritable {
  write: (data: Uint8Array | BlobPart) => Promise<void>;
  close: () => Promise<void>;
}

interface SaveFileHandle {
  createWritable: () => Promise<SaveFileWritable>;
}

type ShowSaveFilePickerFn = (options?: {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}) => Promise<SaveFileHandle>;

const FORBIDDEN_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]+/g;

/**
 * Sanitizes a user-provided filename by stripping OS-forbidden characters,
 * ensuring a non-empty base name, and auto-appending the desired extension.
 */
export function sanitizeOutputFilename(
  rawName: string,
  extension: string = ".pdf"
): SanitizedFilenameResult {
  const normalizedExt = extension.startsWith(".")
    ? extension.toLowerCase()
    : `.${extension.toLowerCase()}`;
  const escapedExt = normalizedExt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const withoutExtension = rawName
    .trim()
    .replace(new RegExp(`${escapedExt}$`, "i"), "");
  const cleanedStem = withoutExtension
    .replace(FORBIDDEN_FILENAME_CHARS, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .trim();

  if (!cleanedStem) {
    return {
      valid: false,
      filename: "",
      error: "Filename cannot be empty.",
    };
  }

  return {
    valid: true,
    filename: `${cleanedStem}${normalizedExt}`,
  };
}

/**
 * Sanitizes a user-provided PDF filename by stripping OS-forbidden characters,
 * ensuring a non-empty base name, and auto-appending `.pdf`.
 */
export function sanitizePdfFilename(rawName: string): SanitizedFilenameResult {
  return sanitizeOutputFilename(rawName, ".pdf");
}

export function isSaveAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "AbortError";
}

/**
 * Saves exported PDF bytes using the File System Access API (`window.showSaveFilePicker`)
 * when available, falling back cleanly to `downloadPdfBytes`.
 * User cancellation (`AbortError`) returns `{ saved: false, cancelled: true }` without throwing.
 */
export async function savePdfBytes(
  bytes: Uint8Array,
  rawFilename: string
): Promise<SavePdfResult> {
  const sanitized = sanitizePdfFilename(rawFilename);
  if (!sanitized.valid) {
    throw new Error(sanitized.error || "Invalid PDF filename.");
  }

  if (typeof window === "undefined") {
    return {
      saved: false,
      cancelled: false,
      filename: sanitized.filename,
    };
  }

  const picker = (window as unknown as { showSaveFilePicker?: ShowSaveFilePickerFn })
    .showSaveFilePicker;

  if (typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: sanitized.filename,
        types: [
          {
            description: "PDF Document",
            accept: { "application/pdf": [".pdf"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      try {
        await writable.write(bytes);
      } finally {
        await writable.close();
      }
      return {
        saved: true,
        cancelled: false,
        filename: sanitized.filename,
      };
    } catch (err) {
      if (isSaveAbortError(err)) {
        return {
          saved: false,
          cancelled: true,
          filename: sanitized.filename,
        };
      }
      throw err;
    }
  }

  downloadPdfBytes(bytes, sanitized.filename);
  return {
    saved: true,
    cancelled: false,
    filename: sanitized.filename,
  };
}
