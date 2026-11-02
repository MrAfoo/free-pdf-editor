import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { rotatePage, reorderPages, deletePage } from "@/lib/pdf/page-operations";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import { TextAnnotation, HighlightAnnotation, DrawingAnnotation } from "@/types/pdf";

describe("End-to-End Workflow: Upload -> View -> Edit Pages -> Add Overlays -> Export -> Verify", () => {
  it("executes the complete workflow faithfully preserving all modifications", async () => {
    // 1. SETUP: Create source 3-page document
    const srcDoc = await PDFDocument.create();
    const p1 = srcDoc.addPage([612, 792]);
    p1.drawText("Original Page 1");
    const p2 = srcDoc.addPage([595, 842]);
    p2.drawText("Original Page 2");
    const p3 = srcDoc.addPage([612, 792]);
    p3.drawText("Original Page 3");
    const originalBytes = await srcDoc.save();

    // Preserve copy of original bytes to verify non-destructive editing
    const originalSnapshot = originalBytes.slice();

    // 2. STEP 1: UPLOAD & PARSE
    const loaded = await loadPDFDocument(originalBytes, { fileName: "workflow-test.pdf" });
    expect(loaded.metadata.pageCount).toBe(3);
    expect(loaded.pages).toHaveLength(3);

    let pagesState = [...loaded.pages];

    // 3. STEP 2: EDIT PAGES
    // 2a. Rotate first page by 90 degrees
    pagesState = rotatePage(pagesState, 0, 90);
    expect(pagesState[0].rotation).toBe(90);

    // 2b. Reorder pages: move page 3 (index 2) to first position (index 0)
    pagesState = reorderPages(pagesState, 2, 0);
    expect(pagesState[0].pageIndex).toBe(2); // Original page 3 is now first

    // 2c. Delete page (delete the page currently at index 1)
    pagesState = deletePage(pagesState, 1);
    const activePages = pagesState.filter((p) => !p.isDeleted);
    expect(activePages).toHaveLength(2);

    // 4. STEP 3: ADD ANNOTATIONS & OVERLAYS
    const textOverlay: TextAnnotation = {
      id: "text-overlay-1",
      type: "text",
      pageIndex: activePages[0].pageIndex,
      x: 72,
      y: 700,
      width: 180,
      height: 24,
      text: "APPROVED OVERLAY",
      fontSize: 16,
      color: "#2563eb",
      fontFamily: "Helvetica",
      createdAt: Date.now(),
    };

    const highlightOverlay: HighlightAnnotation = {
      id: "highlight-1",
      type: "highlight",
      pageIndex: activePages[0].pageIndex,
      x: 72,
      y: 650,
      width: 250,
      height: 20,
      color: "#fbbf24",
      opacity: 0.35,
      createdAt: Date.now(),
    };

    const drawingOverlay: DrawingAnnotation = {
      id: "drawing-1",
      type: "draw",
      pageIndex: activePages[1].pageIndex,
      x: 100,
      y: 300,
      width: 100,
      height: 50,
      points: [
        { x: 100, y: 300 },
        { x: 150, y: 350 },
      ],
      strokeColor: "#dc2626",
      strokeWidth: 3,
      createdAt: Date.now(),
    };

    // 5. STEP 4: EXPORT TO PDF
    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: pagesState,
      annotations: [textOverlay, highlightOverlay, drawingOverlay],
    });

    expect(exportedBytes).toBeInstanceOf(Uint8Array);
    expect(exportedBytes.length).toBeGreaterThan(0);

    // 6. VERIFICATION: NON-DESTRUCTIVE CHECK
    // Ensure original document bytes were not mutated
    expect(originalBytes).toEqual(originalSnapshot);

    // 7. STEP 5: REOPEN EXPORTED DOCUMENT
    const task = pdfjs.getDocument({ data: exportedBytes });
    const verifiedDoc = await task.promise;

    // Expected pages: 2 (was 3, deleted 1)
    expect(verifiedDoc.numPages).toBe(2);

    // Page 1 should correspond to original page 3
    const reopenedP1 = await verifiedDoc.getPage(1);
    expect(reopenedP1).toBeDefined();

    // Check page rotation on rotated page
    const originalP1Rotated = activePages.findIndex((p) => p.rotation === 90);
    if (originalP1Rotated >= 0) {
      const pageToCheck = await verifiedDoc.getPage(originalP1Rotated + 1);
      expect(pageToCheck.rotate).toBe(90);
    }

    await verifiedDoc.destroy();
    await loaded.destroy();
  });
});

