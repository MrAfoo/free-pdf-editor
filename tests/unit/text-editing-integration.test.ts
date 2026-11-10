import { describe, it, expect } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import {
  analyzePageTextCapabilities,
  buildSinglePagePreviewPdf,
  bytesToLatin1,
  extractPageContentStreamBytes,
  inspectPageFonts,
} from "@/lib/pdf/editing-engine";
import { createPdfWithCustomText } from "@/tests/fixtures/pdf-fixtures";
import { Annotation, ExistingTextEdit, PDFPageInfo } from "@/types/pdf";

function makePagesInfo(pageCount: number): PDFPageInfo[] {
  return Array.from({ length: pageCount }, (_, i) => ({
    pageIndex: i,
    pageNumber: i + 1,
    rotation: 0,
    dimensions: { width: 612, height: 792 },
    isDeleted: false,
  }));
}

describe("Phase 7.2 — End-to-End PDF Content Text Editing & Export", () => {
  it("replaces existing text in content stream so old text is completely removed visually and searchably", async () => {
    const originalBytes = await createPdfWithCustomText([
      { text: "I am 5 years old.", x: 54, y: 700, size: 14 },
      { text: "Baseline footer note", x: 54, y: 100, size: 11 },
    ]);
    const originalSnapshot = originalBytes.slice();

    const loaded = await loadPDFDocument(originalBytes);
    const pageProxy = await loaded.pdfDocProxy.getPage(1);
    const extracted = await extractPageText(pageProxy, 0);

    const targetBlock = extracted.blocks.find((b) =>
      b.text.includes("I am 5 years old.")
    );
    expect(targetBlock).toBeDefined();

    const caps = await analyzePageTextCapabilities(
      originalBytes,
      0,
      extracted.blocks
    );
    expect(caps[targetBlock!.id].canEditText).toBe(true);
    expect(caps[targetBlock!.id].canDelete).toBe(true);
    expect(caps[targetBlock!.id].canMove).toBe(true);
    expect(caps[targetBlock!.id].mode).toBe("direct");

    const edit: ExistingTextEdit = {
      id: "edit-1",
      blockId: targetBlock!.id,
      pageIndex: 0,
      originalBlock: targetBlock!,
      currentText: "I am 6 years old.",
      currentBounds: targetBlock!.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: loaded.pages,
      annotations: [],
      textEdits: [edit],
    });

    await loaded.destroy();

    // 1. Original uploaded bytes MUST remain immutable
    expect(originalBytes).toEqual(originalSnapshot);

    // 2. Reopen exported PDF with PDF.js and verify extracted text
    const reopened = await loadPDFDocument(exportedBytes);
    const reopenedPage = await reopened.pdfDocProxy.getPage(1);
    const reopenedText = await extractPageText(reopenedPage, 0);
    const fullText = reopenedText.blocks.map((b) => b.text).join("\n");

    expect(fullText).toContain("I am 6 years old.");
    expect(fullText).not.toContain("I am 5 years old.");
    expect(fullText).not.toContain("5 years");
    expect(fullText).toContain("Baseline footer note");

    const editedBlock = reopenedText.blocks.find((b) =>
      b.text.includes("I am 6 years old.")
    );
    expect(editedBlock?.bounds.x).toBeCloseTo(54, 0);
    await reopened.destroy();

    // 3. Inspect decompressed content stream binary to verify old hex/text is gone
    const pdfLibDoc = await PDFDocument.load(exportedBytes);
    const rawStream = bytesToLatin1(
      extractPageContentStreamBytes(pdfLibDoc.getPages()[0].node)
    );
    expect(rawStream).toContain("I am 6 years old.");
    // Old hex for "I am 5 years old." is 4920616d2035207965617273206f6c642e
    expect(rawStream.toLowerCase()).not.toContain("4920616d2035");
  });

  it("deletes existing text cleanly from content stream without affecting sibling blocks", async () => {
    const originalBytes = await createPdfWithCustomText([
      { text: "Remove This Secret Line", x: 60, y: 700, size: 12 },
      { text: "Keep This Visible Line", x: 60, y: 650, size: 12 },
    ]);

    const loaded = await loadPDFDocument(originalBytes);
    const extracted = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );
    const target = extracted.blocks.find((b) =>
      b.text.includes("Remove This Secret Line")
    )!;

    const delEdit: ExistingTextEdit = {
      id: "del-1",
      blockId: target.id,
      pageIndex: 0,
      originalBlock: target,
      currentText: "",
      currentBounds: target.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: true,
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: loaded.pages,
      textEdits: [delEdit],
    });
    await loaded.destroy();

    const reopened = await loadPDFDocument(exportedBytes);
    const reopenedText = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    const joined = reopenedText.blocks.map((b) => b.text).join("\n");

    expect(joined).not.toContain("Remove This Secret Line");
    expect(joined).toContain("Keep This Visible Line");
    expect(reopenedText.blocks.length).toBe(1);
    await reopened.destroy();
  });

  it("moves existing text to new PDF coordinates and exports accurately", async () => {
    const originalBytes = await createPdfWithCustomText([
      { text: "Movable Heading", x: 54, y: 700, size: 16 },
    ]);

    const loaded = await loadPDFDocument(originalBytes);
    const extracted = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );
    const target = extracted.blocks[0];

    const moveEdit: ExistingTextEdit = {
      id: "move-1",
      blockId: target.id,
      pageIndex: 0,
      originalBlock: target,
      currentText: target.text,
      currentBounds: {
        ...target.bounds,
        x: target.bounds.x + 110,
        y: target.bounds.y - 180,
      },
      deltaX: 110,
      deltaY: -180,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: loaded.pages,
      textEdits: [moveEdit],
    });
    await loaded.destroy();

    const reopened = await loadPDFDocument(exportedBytes);
    const reopenedText = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );

    expect(reopenedText.blocks).toHaveLength(1);
    const movedBlock = reopenedText.blocks[0];
    expect(movedBlock.text).toBe("Movable Heading");
    expect(movedBlock.items[0].transform[4]).toBeCloseTo(164, 0);
    expect(movedBlock.items[0].transform[5]).toBeCloseTo(520, 0);
    await reopened.destroy();
  });

  it("supports combined replace + move + overlay annotation + single-page preview generation", async () => {
    const pdfDoc = await PDFDocument.create();
    const p1 = pdfDoc.addPage([612, 792]);
    p1.drawText("Page One Static", { x: 50, y: 700, size: 12 });
    const p2 = pdfDoc.addPage([612, 792]);
    p2.drawText("Original Page Two", { x: 50, y: 700, size: 14 });
    const originalBytes = await pdfDoc.save();

    const loaded = await loadPDFDocument(originalBytes);
    const page2Proxy = await loaded.pdfDocProxy.getPage(2);
    const p2Extract = await extractPageText(page2Proxy, 1);
    const block = p2Extract.blocks[0];

    const combinedEdit: ExistingTextEdit = {
      id: "combo-1",
      blockId: block.id,
      pageIndex: 1,
      originalBlock: block,
      currentText: "Updated Page Two",
      currentBounds: {
        ...block.bounds,
        x: block.bounds.x + 50,
        y: block.bounds.y - 100,
      },
      deltaX: 50,
      deltaY: -100,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    // 1. Live single-page preview PDF check
    const previewBytes = await buildSinglePagePreviewPdf(originalBytes, 1, [
      combinedEdit,
    ]);
    const previewLoaded = await loadPDFDocument(previewBytes);
    expect(previewLoaded.metadata.pageCount).toBe(1);
    const previewText = await extractPageText(
      await previewLoaded.pdfDocProxy.getPage(1),
      0
    );
    expect(previewText.blocks[0].text).toBe("Updated Page Two");
    expect(previewText.blocks[0].items[0].transform[4]).toBeCloseTo(100, 0);
    expect(previewText.blocks[0].items[0].transform[5]).toBeCloseTo(600, 0);
    await previewLoaded.destroy();

    // 2. Full export alongside overlay annotation
    const overlayAnnot: Annotation = {
      id: "ov-1",
      type: "text",
      pageIndex: 1,
      x: 50,
      y: 200,
      width: 150,
      height: 20,
      text: "Annotation Overlay",
      fontSize: 12,
      color: "#000000",
      fontFamily: "Helvetica",
      createdAt: Date.now(),
    };

    const exported = await exportModifiedPDF({
      originalBytes,
      pages: makePagesInfo(2),
      annotations: [overlayAnnot],
      textEdits: [combinedEdit],
    });
    await loaded.destroy();

    const reopened = await loadPDFDocument(exported);
    const p1Reopened = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    const p2Reopened = await extractPageText(
      await reopened.pdfDocProxy.getPage(2),
      1
    );

    expect(p1Reopened.blocks[0].text).toBe("Page One Static");
    const p2Strings = p2Reopened.blocks.map((b) => b.text);
    expect(p2Strings).toContain("Updated Page Two");
    expect(p2Strings).toContain("Annotation Overlay");
    expect(p2Strings.join(" ")).not.toContain("Original Page Two");
    await reopened.destroy();
  });

  it("handles rotated pages and multi-stream PDFArray page contents safely", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    // Write two separate drawText calls so page /Contents contains multiple streams / operators
    page.drawText("Stream A Heading", { x: 54, y: 700, size: 14 });
    page.drawText("Stream B Subtext", { x: 54, y: 660, size: 12 });
    const bytes = await pdfDoc.save();

    // Add a second content stream slice simulating split PDFArray /Contents
    const loadedDoc = await PDFDocument.load(bytes);
    const p0 = loadedDoc.getPages()[0];
    const fontKey = Array.from(inspectPageFonts(p0.node).keys())[0];
    const extraStream = loadedDoc.context.flateStream(
      `BT /${fontKey} 12 Tf 1 0 0 1 54 620 Tm (Split Stream C) Tj ET`
    );
    const extraRef = loadedDoc.context.register(extraStream);
    p0.node.addContentStream(extraRef);
    p0.setRotation(degrees(90));
    const splitBytes = await loadedDoc.save();

    const loaded = await loadPDFDocument(splitBytes);
    expect(loaded.pages[0].rotation).toBe(90);
    const extracted = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );

    const target = extracted.blocks.find((b) =>
      b.text.includes("Stream A Heading")
    );
    expect(target).toBeDefined();

    const edit: ExistingTextEdit = {
      id: "rot-1",
      blockId: target!.id,
      pageIndex: 0,
      originalBlock: target!,
      currentText: "Renamed Rotated Title",
      currentBounds: target!.bounds,
      deltaX: 25,
      deltaY: -15,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const exported = await exportModifiedPDF({
      originalBytes: splitBytes,
      pages: loaded.pages,
      textEdits: [edit],
    });
    await loaded.destroy();

    const reopened = await loadPDFDocument(exported);
    expect(reopened.pages[0].rotation).toBe(90);
    const reopenedExtract = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    const combined = reopenedExtract.blocks.map((b) => b.text).join("\n");
    expect(combined).toContain("Renamed Rotated Title");
    expect(combined).toContain("Stream B Subtext");
    expect(combined).toContain("Split Stream C");
    expect(combined).not.toContain("Stream A Heading");
    await reopened.destroy();
  });
});

