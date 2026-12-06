import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PDFDocumentMetadata, PDFPageInfo, PageRotation } from "@/types/pdf";
import { generatePageUid } from "@/lib/pdf/page-operations";
import {
  validatePdfFile,
  validatePageCount,
  DEFAULT_MAX_PAGE_COUNT,
} from "@/lib/validation/file-validation";

export interface LoadedPDFDocument {
  metadata: PDFDocumentMetadata;
  pages: PDFPageInfo[];
  rawBytes: Uint8Array;
  pdfDocProxy: PDFDocumentProxy;
  warnings?: string[];
  destroy: () => Promise<void>;
}

export interface LoadPDFOptions {
  maxSizeBytes?: number;
  maxPages?: number;
  fileName?: string;
  workerSrc?: string;
}

/**
 * Initializes the PDF.js worker path safely.
 */
export function ensurePdfWorker(customWorkerSrc?: string) {
  if (typeof window !== "undefined" && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      customWorkerSrc || "/pdf.worker.min.mjs";
  }
}

/**
 * Loads and inspects a PDF document in browser memory using PDF.js.
 */
export async function loadPDFDocument(
  source: File | ArrayBuffer | Uint8Array,
  options: LoadPDFOptions = {}
): Promise<LoadedPDFDocument> {
  ensurePdfWorker(options.workerSrc);

  let rawBytes: Uint8Array;
  let fileName = options.fileName || "document.pdf";
  let fileSize = 0;
  let lastModified: number | undefined;
  const warnings: string[] = [];

  if (source instanceof File) {
    const validation = validatePdfFile(source, {
      maxSizeBytes: options.maxSizeBytes,
    });
    if (!validation.valid) {
      throw new Error(validation.error || "Invalid PDF file.");
    }
    if (validation.warning) {
      warnings.push(validation.warning);
    }
    fileName = source.name;
    fileSize = source.size;
    lastModified = source.lastModified;
    const buffer = await source.arrayBuffer();
    rawBytes = new Uint8Array(buffer);
  } else if (source instanceof ArrayBuffer) {
    rawBytes = new Uint8Array(source);
    fileSize = rawBytes.byteLength;
  } else if (source instanceof Uint8Array) {
    rawBytes = source;
    fileSize = rawBytes.byteLength;
  } else {
    throw new Error("Invalid document source provided to loadPDFDocument.");
  }

  if (rawBytes.byteLength === 0) {
    throw new Error("Cannot load an empty PDF file (0 bytes).");
  }

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: rawBytes.slice(),
      isEvalSupported: false,
      useSystemFonts: true,
      stopAtErrors: false,
    });

    const pdfDocProxy: PDFDocumentProxy = await loadingTask.promise;
    const numPages = pdfDocProxy.numPages;

    const pageCountValidation = validatePageCount(
      numPages,
      options.maxPages ?? DEFAULT_MAX_PAGE_COUNT
    );
    if (!pageCountValidation.valid) {
      try {
        await pdfDocProxy.destroy();
      } catch {
        // Safe disposal
      }
      throw new Error(pageCountValidation.error);
    }
    if (pageCountValidation.warning) {
      warnings.push(pageCountValidation.warning);
    }

    if (numPages <= 0) {
      throw new Error("The PDF document does not contain any readable pages.");
    }

    const pages: PDFPageInfo[] = [];

    // Extract basic page metadata and default dimensions
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const pageProxy = await pdfDocProxy.getPage(pageNum);
      const rawRotation = pageProxy.rotate;
      const rotation = (((rawRotation % 360) + 360) % 360) as PageRotation;
      const viewport = pageProxy.getViewport({ scale: 1.0, rotation });

      pages.push({
        uid: generatePageUid(),
        sourceType: "original",
        pageIndex: pageNum - 1,
        pageNumber: pageNum,
        rotation,
        dimensions: {
          width: viewport.width,
          height: viewport.height,
        },
        isDeleted: false,
      });
      pageProxy.cleanup();
    }

    const metadata: PDFDocumentMetadata = {
      id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now()),
      name: fileName,
      size: fileSize,
      pageCount: numPages,
      lastModified,
    };

    const destroy = async () => {
      try {
        await pdfDocProxy.destroy();
      } catch {
        // Safe disposal
      }
    };

    return {
      metadata,
      pages,
      rawBytes,
      pdfDocProxy,
      warnings,
      destroy,
    };
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "PasswordException") {
      throw new Error(
        "This PDF document is encrypted or password-protected. Encrypted documents are not supported."
      );
    }
    if (err?.name === "InvalidPDFException") {
      throw new Error(
        "The file is corrupt, malformed, or not a recognized PDF document."
      );
    }
    if (err?.name === "MissingPDFException") {
      throw new Error("The PDF file could not be accessed or read.");
    }
    throw new Error(
      err?.message ||
        "An unexpected error occurred while loading the PDF document."
    );
  }
}
