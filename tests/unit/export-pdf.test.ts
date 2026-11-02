import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { rotatePage, reorderPages, deletePage } from "@/lib/pdf/page-operations";
import { PDFPageInfo } from "@/types/pdf";

describe("exportModifiedPDF (Phase 3 Acceptance Tests)", () => {
  // Helper to create a 3-page document with known dimensions and text
  async function createTestDocument(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([500, 700]);
    p1.drawText("Page 1 Content");
    const p2 = doc.addPage([600, 800]);
    p2.drawText("Page 2 Content");
    const p3 = doc.addPage([700, 900]);
    p3.drawText("Page 3 Content");
    return await doc.save();
  }

  it("exports an unchanged document preserving page count and dimensions", async () => {
    const originalBytes = await createTestDocument();
    const loaded = await loadPDFDocument(originalBytes);

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: loaded.pages,
    });

    // Reopen exported file to verify validity
    const reloaded = await loadPDFDocument(exportedBytes);
    expect(reloaded.metadata.pageCount).toBe(3);
    expect(reloaded.pages[0].dimensions.width).toBeCloseTo(500);
    expect(reloaded.pages[0].dimensions.height).toBeCloseTo(700);
    expect(reloaded.pages[1].dimensions.width).toBeCloseTo(600);
    expect(reloaded.pages[2].dimensions.width).toBeCloseTo(700);

    await loaded.destroy();
    await reloaded.destroy();
  });

  it("exports document with rotated pages and verifies rotations upon reopening", async () => {
    const originalBytes = await createTestDocument();
    const loaded = await loadPDFDocument(originalBytes);

    // Rotate page 1 by 90 degrees, page 2 by 180 degrees
    let modifiedPages = rotatePage(loaded.pages, 0, 90);
    modifiedPages = rotatePage(modifiedPages, 1, 180);

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: modifiedPages,
    });

    // Reopen exported file
    const reloaded = await loadPDFDocument(exportedBytes);
    expect(reloaded.pages[0].rotation).toBe(90);
    expect(reloaded.pages[1].rotation).toBe(180);
    expect(reloaded.pages[2].rotation).toBe(0);

    await loaded.destroy();
    await reloaded.destroy();
  });

  it("exports document with reordered pages in the expected sequence", async () => {
    const originalBytes = await createTestDocument();
    const loaded = await loadPDFDocument(originalBytes);

    // Reorder from [0, 1, 2] to [2, 0, 1]
    const reordered = reorderPages(loaded.pages, 2, 0);

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: reordered,
    });

    // Reopen exported file
    const reloaded = await loadPDFDocument(exportedBytes);
    expect(reloaded.metadata.pageCount).toBe(3);
    // Page 3 original width is 700, so first page should now be width 700
    expect(reloaded.pages[0].dimensions.width).toBeCloseTo(700);
    // Page 1 original width is 500, so second page should now be width 500
    expect(reloaded.pages[1].dimensions.width).toBeCloseTo(500);
    // Page 2 original width is 600, so third page should now be width 600
    expect(reloaded.pages[2].dimensions.width).toBeCloseTo(600);

    await loaded.destroy();
    await reloaded.destroy();
  });

  it("exports document with deleted page reducing page count", async () => {
    const originalBytes = await createTestDocument();
    const loaded = await loadPDFDocument(originalBytes);

    // Delete page 2 (index 1)
    const withDeleted = deletePage(loaded.pages, 1);
    expect(withDeleted).toHaveLength(2);

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: withDeleted,
    });

    // Reopen exported file
    const reloaded = await loadPDFDocument(exportedBytes);
    expect(reloaded.metadata.pageCount).toBe(2);
    // First page should be width 500 (original page 1)
    expect(reloaded.pages[0].dimensions.width).toBeCloseTo(500);
    // Second page should be width 700 (original page 3)
    expect(reloaded.pages[1].dimensions.width).toBeCloseTo(700);

    await loaded.destroy();
    await reloaded.destroy();
  });

  it("does not mutate or overwrite original bytes", async () => {
    const originalBytes = await createTestDocument();
    const copyOfOriginal = new Uint8Array(originalBytes);
    const loaded = await loadPDFDocument(originalBytes);

    const modifiedPages = rotatePage(loaded.pages, 0, 90);
    await exportModifiedPDF({
      originalBytes,
      pages: modifiedPages,
    });

    // Ensure original byte array remains unchanged
    expect(originalBytes).toEqual(copyOfOriginal);
    await loaded.destroy();
  });

  it("fails clearly when all pages are deleted", async () => {
    const originalBytes = await createTestDocument();
    const emptyPages: PDFPageInfo[] = [];

    await expect(
      exportModifiedPDF({
        originalBytes,
        pages: emptyPages,
      })
    ).rejects.toThrow(/cannot export an empty pdf document/i);
  });
});

