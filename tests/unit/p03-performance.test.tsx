import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  analyzePageContent,
  buildSinglePagePreviewPdf,
  clearSourcePdfDocumentCache,
  getSourcePdfCacheStats,
  resetSourcePdfCacheStats,
} from "@/lib/pdf/editing-engine";
import { ExistingTextEdit, PDFTextBlock } from "@/types/pdf";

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
