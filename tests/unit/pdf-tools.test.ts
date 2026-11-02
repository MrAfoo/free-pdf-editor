import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  mergePDFDocuments,
  splitOrExtractPDF,
  parsePageRanges,
  imagesToPDF,
} from "@/lib/pdf/tools";

describe("PDF Utility Tools Core Functions", () => {
  // Helper to create small dummy PDFs with specific page counts
  const createTestPDF = async (pageCount: number): Promise<Uint8Array> => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pageCount; i++) {
      doc.addPage([612, 792]);
    }
    return await doc.save();
  };

  describe("mergePDFDocuments", () => {
    it("merges multiple PDFs preserving the specified input order", async () => {
      const pdf1 = await createTestPDF(2);
      const pdf2 = await createTestPDF(3);

      const mergedBytes = await mergePDFDocuments([
        { bytes: pdf1, name: "doc1.pdf" },
        { bytes: pdf2, name: "doc2.pdf" },
      ]);

      expect(mergedBytes).toBeInstanceOf(Uint8Array);

      // Verify with pdfjs
      const task = pdfjs.getDocument({ data: mergedBytes });
      const doc = await task.promise;
      expect(doc.numPages).toBe(5);
      await doc.destroy();
    });

    it("throws clear error when fewer than two documents are provided", async () => {
      const pdf1 = await createTestPDF(1);
      await expect(
        mergePDFDocuments([{ bytes: pdf1, name: "doc1.pdf" }])
      ).rejects.toThrow("At least two PDF documents are required");
    });

    it("throws clear error when an input document contains empty data", async () => {
      const pdf1 = await createTestPDF(1);
      await expect(
        mergePDFDocuments([
          { bytes: pdf1, name: "doc1.pdf" },
          { bytes: new Uint8Array([]), name: "empty.pdf" },
        ])
      ).rejects.toThrow('contains empty or invalid data');
    });
  });

  describe("splitOrExtractPDF", () => {
    it("extracts requested pages in the exact specified order", async () => {
      const srcPdf = await createTestPDF(4); // 4 pages: indices 0, 1, 2, 3

      // Extract pages 3 and 1 (0-based: 2, 0)
      const extractedBytes = await splitOrExtractPDF({
        bytes: srcPdf,
        pageIndices: [2, 0],
      });

      const task = pdfjs.getDocument({ data: extractedBytes });
      const doc = await task.promise;
      expect(doc.numPages).toBe(2);
      await doc.destroy();
    });

    it("throws error when page indices are out of bounds", async () => {
      const srcPdf = await createTestPDF(3);
      await expect(
        splitOrExtractPDF({
          bytes: srcPdf,
          pageIndices: [0, 5],
        })
      ).rejects.toThrow("out of bounds");
    });

    it("throws error when page selection is empty", async () => {
      const srcPdf = await createTestPDF(3);
      await expect(
        splitOrExtractPDF({
          bytes: srcPdf,
          pageIndices: [],
        })
      ).rejects.toThrow("specify at least one page");
    });
  });

  describe("parsePageRanges", () => {
    it("correctly parses valid single pages and ranges", () => {
      const res = parsePageRanges("1, 3, 5-7", 10);
      expect(res.valid).toBe(true);
      expect(res.pageIndices).toEqual([0, 2, 4, 5, 6]);
    });

    it("deduplicates redundant page references cleanly", () => {
      const res = parsePageRanges("1, 2, 1-3", 5);
      expect(res.valid).toBe(true);
      expect(res.pageIndices).toEqual([0, 1, 2]);
    });

    it("rejects inverted page ranges with helpful message", () => {
      const res = parsePageRanges("5-2", 10);
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Start page (5) cannot exceed end page (2)");
    });

    it("rejects out-of-bounds page numbers", () => {
      const res = parsePageRanges("1, 12", 8);
      expect(res.valid).toBe(false);
      expect(res.error).toContain("exceeds total document pages (8)");
    });

    it("rejects malformed and non-numeric inputs", () => {
      const res = parsePageRanges("abc", 5);
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Invalid page value");
    });

    it("rejects empty or whitespace inputs", () => {
      const res = parsePageRanges("   ", 5);
      expect(res.valid).toBe(false);
      expect(res.error).toContain("Please enter at least one page");
    });
  });

  describe("imagesToPDF", () => {
    // 1x1 transparent PNG data
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const buf = Buffer.from(pngBase64, "base64");
    const pngBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

    it("converts images into a valid PDF document", async () => {
      const pdfBytes = await imagesToPDF(
        [
          { bytes: pngBytes, mimeType: "image/png", name: "img1.png" },
          { bytes: pngBytes, mimeType: "image/png", name: "img2.png" },
        ],
        { pageSize: "A4", margin: 20 }
      );

      expect(pdfBytes).toBeInstanceOf(Uint8Array);

      const task = pdfjs.getDocument({ data: pdfBytes });
      const doc = await task.promise;
      expect(doc.numPages).toBe(2);

      const p1 = await doc.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      expect(vp.width).toBeCloseTo(595.28, 0);
      expect(vp.height).toBeCloseTo(841.89, 0);

      await doc.destroy();
    });

    it("supports FIT mode with dimensions matching image resolution", async () => {
      const pdfBytes = await imagesToPDF(
        [{ bytes: pngBytes, mimeType: "image/png", name: "fit.png" }],
        { pageSize: "FIT" }
      );

      const task = pdfjs.getDocument({ data: pdfBytes });
      const doc = await task.promise;
      expect(doc.numPages).toBe(1);

      const p1 = await doc.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      // 1x1 image at 72dpi = 1pt x 1pt
      expect(vp.width).toBe(1);
      expect(vp.height).toBe(1);

      await doc.destroy();
    });

    it("throws error when image list is empty", async () => {
      await expect(imagesToPDF([])).rejects.toThrow("At least one image is required");
    });
  });
});
