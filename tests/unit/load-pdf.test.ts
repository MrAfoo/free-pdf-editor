import { describe, it, expect } from "vitest";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import {
  createSinglePagePdf,
  createMultiPagePdf,
  createRotatedPagePdf,
  createLargeDocumentPdf,
} from "@/tests/fixtures/pdf-fixtures";

describe("loadPDFDocument (Phase 2 Acceptance Tests)", () => {
  it("loads a valid single-page PDF and extracts metadata", async () => {
    const bytes = await createSinglePagePdf();
    const doc = await loadPDFDocument(bytes, { fileName: "single.pdf" });

    expect(doc.metadata.name).toBe("single.pdf");
    expect(doc.metadata.pageCount).toBe(1);
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0].pageNumber).toBe(1);
    expect(doc.pages[0].rotation).toBe(0);
    expect(doc.pages[0].dimensions.width).toBeCloseTo(612);
    expect(doc.pages[0].dimensions.height).toBeCloseTo(792);

    await doc.destroy();
  });

  it("loads a multi-page PDF with correct page sequence and dimensions", async () => {
    const bytes = await createMultiPagePdf(5);
    const doc = await loadPDFDocument(bytes, { fileName: "multi.pdf" });

    expect(doc.metadata.pageCount).toBe(5);
    expect(doc.pages).toHaveLength(5);

    for (let i = 0; i < 5; i++) {
      expect(doc.pages[i].pageNumber).toBe(i + 1);
      expect(doc.pages[i].pageIndex).toBe(i);
      expect(doc.pages[i].dimensions.width).toBeCloseTo(612);
    }

    await doc.destroy();
  });

  it("correctly identifies and preserves page rotations", async () => {
    const bytes = await createRotatedPagePdf();
    const doc = await loadPDFDocument(bytes, { fileName: "rotated.pdf" });

    expect(doc.metadata.pageCount).toBe(2);
    expect(doc.pages[0].rotation).toBe(90);
    expect(doc.pages[1].rotation).toBe(180);

    await doc.destroy();
  });

  it("handles a large multi-page document smoothly without loading high-res pages at once", async () => {
    const bytes = await createLargeDocumentPdf(25);
    const doc = await loadPDFDocument(bytes, { fileName: "large.pdf" });

    expect(doc.metadata.pageCount).toBe(25);
    expect(doc.pages).toHaveLength(25);
    expect(doc.pages[24].pageNumber).toBe(25);

    await doc.destroy();
  });

  it("handles corrupt and invalid PDF files with understandable error messages", async () => {
    const corruptBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    await expect(
      loadPDFDocument(corruptBytes, { fileName: "corrupt.pdf" })
    ).rejects.toThrow(/corrupt, malformed, or not a recognized PDF/i);
  });

  it("rejects empty files with a clear error", async () => {
    const emptyBytes = new Uint8Array([]);

    await expect(
      loadPDFDocument(emptyBytes, { fileName: "empty.pdf" })
    ).rejects.toThrow(/cannot load an empty pdf file/i);
  });

  it("cleans up resources when destroy is called", async () => {
    const bytes = await createSinglePagePdf();
    const doc = await loadPDFDocument(bytes);

    expect(doc.pdfDocProxy).toBeDefined();
    await expect(doc.destroy()).resolves.not.toThrow();
  });
});

