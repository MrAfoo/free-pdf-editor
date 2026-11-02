import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import {
  TextAnnotation,
  ImageAnnotation,
  DrawingAnnotation,
  HighlightAnnotation,
  PDFPageInfo,
} from "@/types/pdf";

describe("Annotation Export & Reopening", () => {
  it("exports a PDF with text, draw, highlight, and image annotations and reopens cleanly", async () => {
    // 1. Create a dummy base PDF with 2 pages
    const baseDoc = await PDFDocument.create();
    baseDoc.addPage([612, 792]);
    baseDoc.addPage([612, 792]);
    const baseBytes = await baseDoc.save();

    const pages: PDFPageInfo[] = [
      {
        pageIndex: 0,
        pageNumber: 1,
        rotation: 0,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
      {
        pageIndex: 1,
        pageNumber: 2,
        rotation: 90,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
    ];

    const textAnnot: TextAnnotation = {
      id: "text-1",
      type: "text",
      pageIndex: 0,
      x: 50,
      y: 700,
      width: 200,
      height: 24,
      text: "Testing Text Overlay",
      fontSize: 16,
      color: "#2563eb",
      fontFamily: "Helvetica",
      createdAt: Date.now(),
    };

    const drawAnnot: DrawingAnnotation = {
      id: "draw-1",
      type: "draw",
      pageIndex: 0,
      x: 100,
      y: 500,
      width: 150,
      height: 50,
      points: [
        { x: 100, y: 500 },
        { x: 150, y: 530 },
        { x: 200, y: 510 },
      ],
      strokeColor: "#dc2626",
      strokeWidth: 3,
      createdAt: Date.now(),
    };

    const highlightAnnot: HighlightAnnotation = {
      id: "highlight-1",
      type: "highlight",
      pageIndex: 0,
      x: 50,
      y: 600,
      width: 200,
      height: 25,
      color: "#fbbf24",
      opacity: 0.4,
      createdAt: Date.now(),
    };

    // 1x1 transparent PNG
    const pngBase64 =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const imageAnnot: ImageAnnotation = {
      id: "img-1",
      type: "image",
      pageIndex: 0,
      x: 50,
      y: 400,
      width: 100,
      height: 100,
      imageDataUrl: pngBase64,
      originalWidth: 1,
      originalHeight: 1,
      aspectRatio: 1,
      createdAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes: baseBytes,
      pages,
      annotations: [textAnnot, drawAnnot, highlightAnnot, imageAnnot],
    });

    expect(exportedBytes).toBeInstanceOf(Uint8Array);
    expect(exportedBytes.length).toBeGreaterThan(baseBytes.length);

    // Reopen using pdfjs-dist to verify validity
    const loadingTask = pdfjs.getDocument({ data: exportedBytes });
    const reopenedDoc = await loadingTask.promise;

    expect(reopenedDoc.numPages).toBe(2);

    const page1 = await reopenedDoc.getPage(1);
    expect(page1.rotate).toBe(0);

    const page2 = await reopenedDoc.getPage(2);
    expect(page2.rotate).toBe(90);

    await reopenedDoc.destroy();
  });
});

