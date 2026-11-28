import {
  analyzePageContent,
  buildSinglePagePreviewPdf,
  type PageContentAnalysis,
} from "@/lib/pdf/editing-engine";
import {
  exportModifiedPDF,
  type ExportPdfOptions,
} from "@/lib/pdf/export-pdf";
import { getRegisteredCustomFonts } from "@/lib/pdf/font-manager";
import { mergePDFDocuments, type MergeInputItem } from "@/lib/pdf/tools";
import type {
  CustomFontTransferItem,
  PdfWorkerProgressCallback,
  PdfWorkerRequest,
  PdfWorkerResponse,
} from "@/lib/pdf/pdf-worker.types";
import type {
  ExistingImageEdit,
  ExistingTextEdit,
  PDFTextBlock,
} from "@/types/pdf";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: PdfWorkerProgressCallback;
}

export type PdfWorkerFactory = () => Worker;

let customWorkerFactory: PdfWorkerFactory | null = null;
let sharedWorker: Worker | null = null;
let workerFailed = false;
let requestCounter = 0;
const pendingRequests = new Map<string, PendingRequest>();

/**
 * Returns an owned copy of `bytes` so transferring its `ArrayBuffer` to a Web
 * Worker never detaches/neuters the caller's original `Uint8Array`.
 */
export function cloneBytesForTransfer(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export function setPdfWorkerFactory(factory: PdfWorkerFactory | null): void {
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // ignore
    }
    sharedWorker = null;
  }
  pendingRequests.clear();
  workerFailed = false;
  customWorkerFactory = factory;
}

export function resetPdfWorkerClient(): void {
  setPdfWorkerFactory(null);
}

function getOrCreateWorker(): Worker | null {
  if (workerFailed) return null;
  if (sharedWorker) return sharedWorker;

  try {
    let w: Worker;
    if (customWorkerFactory) {
      w = customWorkerFactory();
    } else if (typeof Worker !== "undefined") {
      w = new Worker(new URL("./pdf.worker.ts", import.meta.url), {
        type: "module",
      });
    } else {
      return null;
    }

    w.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
      const msg = event.data;
      if (!msg || !msg.id) return;
      const entry = pendingRequests.get(msg.id);
      if (!entry) return;

      if (msg.type === "progress") {
        entry.onProgress?.(msg.progress, msg.stage);
      } else if (msg.type === "success") {
        pendingRequests.delete(msg.id);
        entry.resolve(msg.result);
      } else if (msg.type === "error") {
        pendingRequests.delete(msg.id);
        entry.reject(new Error(msg.error || "PDF worker execution error."));
      }
    };

    w.onerror = () => {
      workerFailed = true;
      const err = new Error("PDF Web Worker crashed or failed to execute.");
      pendingRequests.forEach((entry) => entry.reject(err));
      pendingRequests.clear();
      try {
        w.terminate();
      } catch {
        // ignore
      }
      if (sharedWorker === w) {
        sharedWorker = null;
      }
    };

    sharedWorker = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

function executeInWorker<T>(
  buildRequest: (id: string) => {
    request: PdfWorkerRequest;
    transfer: Transferable[];
  },
  fallbackFn: () => Promise<T>,
  onProgress?: PdfWorkerProgressCallback
): Promise<T> {
  const worker = getOrCreateWorker();
  if (!worker) {
    onProgress?.(0.1, "Running on main thread");
    return fallbackFn().then((res) => {
      onProgress?.(1, "Done");
      return res;
    });
  }

  const id = `pdfw_${++requestCounter}`;
  return new Promise<T>((resolve, reject) => {
    let payload: { request: PdfWorkerRequest; transfer: Transferable[] };
    try {
      payload = buildRequest(id);
    } catch {
      onProgress?.(0.1, "Running on main thread");
      fallbackFn()
        .then((res) => {
          onProgress?.(1, "Done");
          resolve(res);
        })
        .catch(reject);
      return;
    }

    pendingRequests.set(id, {
      resolve: (val) => resolve(val as T),
      reject: () => {
        // Automatic fallback to main thread if worker execution fails
        onProgress?.(0.1, "Fallback to main thread");
        fallbackFn()
          .then((res) => {
            onProgress?.(1, "Done");
            resolve(res);
          })
          .catch(reject);
      },
      onProgress,
    });

    try {
      worker.postMessage(payload.request, payload.transfer);
    } catch {
      pendingRequests.delete(id);
      workerFailed = true;
      onProgress?.(0.1, "Fallback to main thread");
      fallbackFn()
        .then((res) => {
          onProgress?.(1, "Done");
          resolve(res);
        })
        .catch(reject);
    }
  });
}

function cloneCustomFonts(): {
  fonts: CustomFontTransferItem[];
  transfer: Transferable[];
} {
  const registered = getRegisteredCustomFonts();
  const transfer: Transferable[] = [];
  const fonts = registered.map((f) => {
    const copied = cloneBytesForTransfer(f.bytes);
    transfer.push(copied.buffer);
    return { id: f.id, name: f.name, bytes: copied };
  });
  return { fonts, transfer };
}

export function runAnalyzePageContent(
  rawBytes: Uint8Array,
  pageIndex: number,
  blocks: PDFTextBlock[],
  onProgress?: PdfWorkerProgressCallback
): Promise<PageContentAnalysis> {
  return executeInWorker<PageContentAnalysis>(
    (id) => {
      const bytesCopy = cloneBytesForTransfer(rawBytes);
      return {
        request: {
          id,
          action: "analyzePageContent",
          payload: { rawBytes: bytesCopy, pageIndex, blocks },
        },
        transfer: [bytesCopy.buffer],
      };
    },
    () => analyzePageContent(rawBytes, pageIndex, blocks),
    onProgress
  );
}

export function runBuildSinglePagePreviewPdf(
  originalBytes: Uint8Array,
  pageIndex: number,
  pageTextEdits: ExistingTextEdit[],
  rotation: number = 0,
  pageImageEdits: ExistingImageEdit[] = [],
  onProgress?: PdfWorkerProgressCallback
): Promise<Uint8Array> {
  return executeInWorker<Uint8Array>(
    (id) => {
      const bytesCopy = cloneBytesForTransfer(originalBytes);
      const { fonts, transfer: fontBuffers } = cloneCustomFonts();
      return {
        request: {
          id,
          action: "buildSinglePagePreviewPdf",
          payload: {
            originalBytes: bytesCopy,
            pageIndex,
            pageTextEdits,
            rotation,
            pageImageEdits,
            customFonts: fonts,
          },
        },
        transfer: [bytesCopy.buffer, ...fontBuffers],
      };
    },
    () =>
      buildSinglePagePreviewPdf(
        originalBytes,
        pageIndex,
        pageTextEdits,
        rotation,
        pageImageEdits
      ),
    onProgress
  );
}

export function runExportModifiedPDF(
  options: ExportPdfOptions,
  onProgress?: PdfWorkerProgressCallback
): Promise<Uint8Array> {
  return executeInWorker<Uint8Array>(
    (id) => {
      const bytesCopy = cloneBytesForTransfer(options.originalBytes);
      const { fonts, transfer: fontBuffers } = cloneCustomFonts();
      return {
        request: {
          id,
          action: "exportModifiedPDF",
          payload: {
            options: {
              ...options,
              originalBytes: bytesCopy,
            },
            customFonts: fonts,
          },
        },
        transfer: [bytesCopy.buffer, ...fontBuffers],
      };
    },
    () => exportModifiedPDF(options),
    onProgress
  );
}

export function runMergePDFDocuments(
  items: MergeInputItem[],
  onProgress?: PdfWorkerProgressCallback
): Promise<Uint8Array> {
  return executeInWorker<Uint8Array>(
    (id) => {
      const transfer: Transferable[] = [];
      const copiedItems = items.map((item) => {
        const bytesCopy = cloneBytesForTransfer(item.bytes);
        transfer.push(bytesCopy.buffer);
        return { name: item.name, bytes: bytesCopy };
      });
      return {
        request: {
          id,
          action: "mergePDFDocuments",
          payload: { items: copiedItems },
        },
        transfer,
      };
    },
    () => mergePDFDocuments(items),
    onProgress
  );
}
