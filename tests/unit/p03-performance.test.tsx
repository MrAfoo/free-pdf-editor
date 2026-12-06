import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  analyzePageContent,
  buildSinglePagePreviewPdf,
  clearSourcePdfDocumentCache,
  getSourcePdfCacheStats,
  resetSourcePdfCacheStats,
} from "@/lib/pdf/editing-engine";
import {
  cloneBytesForTransfer,
  resetPdfWorkerClient,
  runBuildSinglePagePreviewPdf,
  runExportModifiedPDF,
  setPdfWorkerFactory,
} from "@/lib/pdf/worker-client";
import {
  clearImageAssetStore,
  createImageAssetStore,
  dehydrateHistorySnapshot,
  rehydrateHistorySnapshot,
} from "@/lib/pdf/history-assets";
import {
  ExistingImageEdit,
  ExistingTextEdit,
  ImageAnnotation,
  PDFTextBlock,
} from "@/types/pdf";

async function createTextSamplePdfBytes(text = "Sample Text"): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText(text, {
    x: 60,
    y: 700,
    size: 14,
    font,
    color: rgb(0, 0, 0),
  });
  return new Uint8Array(await doc.save());
}

describe("P03.1 — Cached source PDFDocument & invalidation", () => {
  beforeEach(() => {
    clearSourcePdfDocumentCache();
    resetSourcePdfCacheStats();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reuses parsed source PDFDocument across repeated analyses and preview builds, invalidating only when rawBytes changes", async () => {
    const rawBytesA = await createTextSamplePdfBytes("First PDF");
    const rawBytesB = await createTextSamplePdfBytes("Second PDF");

    const loadSpy = vi.spyOn(PDFDocument, "load");

    const sampleBlock: PDFTextBlock = {
      id: "p0-b0",
      pageIndex: 0,
      pageNumber: 1,
      text: "First PDF",
      bounds: { x: 60, y: 700, width: 70, height: 14 },
      style: {
        fontName: "Helvetica",
        fontFamily: "Helvetica",
        fontSize: 14,
        color: "#000000",
      },
      items: [],
    };

    // 1. First analyzePageContent parses rawBytesA once
    await analyzePageContent(rawBytesA, 0, [sampleBlock]);
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // 2. Repeated preview builds across simulated drag/move ticks reuse cached PDFDocument
    for (let dx = 1; dx <= 5; dx++) {
      const edit: ExistingTextEdit = {
        id: "edit-1",
        blockId: "p0-b0",
        pageIndex: 0,
        originalBlock: sampleBlock,
        currentText: "First PDF",
        currentBounds: { ...sampleBlock.bounds, x: 60 + dx * 5 },
        deltaX: dx * 5,
        deltaY: 0,
        isDeleted: false,
        updatedAt: Date.now(),
      };
      const preview = await buildSinglePagePreviewPdf(rawBytesA, 0, [edit], 0, []);
      expect(preview.byteLength).toBeGreaterThan(0);
    }

    // PDFDocument.load was still only called ONCE for rawBytesA
    expect(loadSpy).toHaveBeenCalledTimes(1);
    const statsAfterA = getSourcePdfCacheStats();
    expect(statsAfterA.misses).toBe(1);
    expect(statsAfterA.hits).toBe(5);

    // 3. Switching to new rawBytesB invalidates cache and loads once for rawBytesB
    await buildSinglePagePreviewPdf(rawBytesB, 0, [], 0, []);
    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(getSourcePdfCacheStats().misses).toBe(2);
  });
});

describe("P03.4 — Worker RPC Client, Non-Neutering Transfers & Main-Thread Fallback", () => {
  afterEach(() => {
    resetPdfWorkerClient();
    clearSourcePdfDocumentCache();
  });

  it("transfers cloned buffers so caller rawBytes is never neutered and emits progress callbacks", async () => {
    const rawBytes = await createTextSamplePdfBytes("Worker Transfer Safe");
    const originalByteLength = rawBytes.byteLength;
    const transferredBuffers: ArrayBuffer[] = [];

    const mockWorker = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null as ((e: ErrorEvent) => void) | null,
      terminate: vi.fn(),
      postMessage: vi.fn((data: { id: string; payload: { originalBytes: Uint8Array } }, transfer: Transferable[]) => {
        transferredBuffers.push(...(transfer as ArrayBuffer[]));
        // Simulate browser detaching/neutering transferred buffer (NOT rawBytes!)
        expect(data.payload.originalBytes.buffer).not.toBe(rawBytes.buffer);
        expect(transferredBuffers[0]).not.toBe(rawBytes.buffer);

        mockWorker.onmessage?.({
          data: { type: "progress", id: data.id, progress: 0.5, stage: "Rebuilding" },
        } as MessageEvent);
        mockWorker.onmessage?.({
          data: { type: "success", id: data.id, result: new Uint8Array([37, 80, 68, 70]) },
        } as MessageEvent);
      }),
    };

    setPdfWorkerFactory(() => mockWorker as unknown as Worker);

    const progressEvents: number[] = [];
    const preview = await runBuildSinglePagePreviewPdf(
      rawBytes,
      0,
      [],
      0,
      [],
      (p) => progressEvents.push(p)
    );

    expect(preview).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(progressEvents).toContain(0.5);
    // Caller rawBytes MUST remain un-neutered and intact
    expect(rawBytes.byteLength).toBe(originalByteLength);
    expect(rawBytes[0]).toBe(0x25); // '%'

    // Also verify cloneBytesForTransfer produces an independent ArrayBuffer
    const cloned = cloneBytesForTransfer(rawBytes);
    expect(cloned.buffer).not.toBe(rawBytes.buffer);
    expect(cloned.byteLength).toBe(originalByteLength);
  });

  it("automatically falls back to the main thread when the Worker errors or is unavailable", async () => {
    const rawBytes = await createTextSamplePdfBytes("Fallback Export");

    // 1. Worker crashes via onerror -> automatically falls back cleanly to main thread exportModifiedPDF
    const failingWorker = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null as ((e: ErrorEvent) => void) | null,
      terminate: vi.fn(),
      postMessage: vi.fn(() => {
        failingWorker.onerror?.(new ErrorEvent("error", { message: "Worker OOM" }));
      }),
    };

    setPdfWorkerFactory(() => failingWorker as unknown as Worker);

    const exported = await runExportModifiedPDF({
      originalBytes: rawBytes,
      pages: [
        {
          pageIndex: 0,
          pageNumber: 1,
          rotation: 0,
          dimensions: { width: 612, height: 792 },
          isDeleted: false,
        },
      ],
    });

    expect(exported.byteLength).toBeGreaterThan(100);
    expect(failingWorker.terminate).toHaveBeenCalledTimes(1);

    // 2. When Worker is completely unavailable (default jsdom), main thread fallback executes directly
    resetPdfWorkerClient();
    const fallbackAgain = await runBuildSinglePagePreviewPdf(rawBytes, 0, [], 0, []);
    expect(fallbackAgain.byteLength).toBeGreaterThan(100);
  });
});

describe("P03.6 — Undo History Image Asset Deduplication", () => {
  it("stores repeated imageDataUrl/replacementDataUrl strings once in asset store and rehydrates faithfully", () => {
    const store = createImageAssetStore();
    const overlayDataUrl = "data:image/png;base64," + "A".repeat(4096);
    const replacementDataUrl = "data:image/png;base64," + "B".repeat(4096);

    const imgAnnot: ImageAnnotation = {
      id: "img-annot-1",
      type: "image",
      pageIndex: 0,
      x: 50,
      y: 100,
      width: 150,
      height: 100,
      imageDataUrl: overlayDataUrl,
      originalWidth: 300,
      originalHeight: 200,
      aspectRatio: 1.5,
      createdAt: 1000,
    };

    const imgEdit: ExistingImageEdit = {
      id: "img-edit-1",
      imageId: "p0-img0",
      pageIndex: 0,
      originalImage: {
        id: "p0-img0",
        pageIndex: 0,
        pageNumber: 1,
        imageKey: "Im1",
        occurrenceIndex: 0,
        isInlineImage: false,
        isImageMask: false,
        naturalWidth: 200,
        naturalHeight: 100,
        aspectRatio: 2,
        bounds: { x: 10, y: 20, width: 200, height: 100 },
        ctm: [200, 0, 0, 100, 10, 20],
        streamPath: [],
      },
      currentBounds: { x: 20, y: 30, width: 200, height: 100 },
      isDeleted: false,
      replacementDataUrl,
      replacementNaturalWidth: 200,
      replacementNaturalHeight: 100,
      lockAspectRatio: true,
      updatedAt: 2000,
    };

    const snapshots = Array.from({ length: 10 }, (_, idx) =>
      dehydrateHistorySnapshot(
        {
          pages: [],
          annotations: [{ ...imgAnnot, x: 50 + idx * 5 }],
          textEdits: [],
          imageEdits: [{ ...imgEdit, updatedAt: 2000 + idx }],
        },
        store
      )
    );

    // 10 snapshots with identical base64 strings allocate only 2 entries total in the asset table
    expect(store.idToUrl.size).toBe(2);
    for (const snap of snapshots) {
      const dehydratedAnnot = snap.annotations[0] as {
        imageDataUrl?: string;
        imageAssetId?: string;
      };
      const dehydratedEdit = snap.imageEdits[0] as {
        replacementDataUrl?: string;
        replacementAssetId?: string;
      };
      expect(dehydratedAnnot.imageDataUrl).toBeUndefined();
      expect(dehydratedAnnot.imageAssetId).toBe("img_asset_1");
      expect(dehydratedEdit.replacementDataUrl).toBeUndefined();
      expect(dehydratedEdit.replacementAssetId).toBe("img_asset_2");
    }

    const restored = rehydrateHistorySnapshot(snapshots[9], store);
    expect((restored.annotations[0] as ImageAnnotation).imageDataUrl).toBe(
      overlayDataUrl
    );
    expect((restored.annotations[0] as ImageAnnotation).x).toBe(95);
    expect(restored.imageEdits[0].replacementDataUrl).toBe(replacementDataUrl);

    clearImageAssetStore(store);
    expect(store.idToUrl.size).toBe(0);
  });
});
