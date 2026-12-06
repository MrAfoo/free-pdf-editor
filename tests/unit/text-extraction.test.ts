import { describe, it, expect } from "vitest";
import {
  computeItemBounds,
  normalizeFontFamily,
  unionBounds,
  areItemsOnSameLine,
} from "@/lib/pdf/text-bounds";
import {
  extractPageText,
  clusterItemsIntoBlocks,
} from "@/lib/pdf/text-extraction";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import {
  createPdfWithCustomText,
  createSinglePagePdf,
  createRotatedPagePdf,
} from "@/tests/fixtures/pdf-fixtures";
import { PDFTextItem, PDFTextStyle } from "@/types/pdf";

describe("Phase 7.1 — Text Bounds & Normalization Utilities", () => {
  it("normalizes internal PDF font identifiers into readable family names", () => {
    expect(normalizeFontFamily("BAAAAA+ArialMT")).toEqual({
      family: "Arial",
      isBold: false,
      isItalic: false,
    });

    expect(normalizeFontFamily("Helvetica-Bold")).toEqual({
      family: "Helvetica",
      isBold: true,
      isItalic: false,
    });

    expect(normalizeFontFamily("TimesNewRomanPS-ItalicMT")).toEqual({
      family: "Times New Roman",
      isBold: false,
      isItalic: true,
    });

    expect(normalizeFontFamily("Courier-BoldOblique")).toEqual({
      family: "Courier New",
      isBold: true,
      isItalic: true,
    });

    expect(normalizeFontFamily("")).toEqual({
      family: "sans-serif",
      isBold: false,
      isItalic: false,
    });
  });

  it("calculates accurate bounding box from transform matrix", () => {
    // 14pt text at (x: 50, y: 700)
    const transform = [14, 0, 0, 14, 50, 700];
    const { bounds, fontSize } = computeItemBounds(transform, 120, 14, {
      ascent: 0.8,
      descent: -0.2,
    });

    expect(fontSize).toBe(14);
    expect(bounds.x).toBe(50);
    // Baseline is 700, descent ratio is -0.2 * 14 = -2.8, so y = 700 - 2.8 = 697.2
    expect(bounds.y).toBeCloseTo(697.2, 1);
    expect(bounds.width).toBe(120);
    expect(bounds.height).toBe(14);
  });

  it("computes clickable bounds for upside-down text with missing font metrics", () => {
    const { bounds } = computeItemBounds([-12, 0, 0, -12, 100, 100], 40, 12, {
      descent: NaN,
    });

    expect(bounds).toEqual({ x: 60, y: 90.4, width: 40, height: 12 });
  });

  it("computes union bounds enclosing multiple items", () => {
    const boundsList = [
      { x: 50, y: 700, width: 40, height: 12 },
      { x: 95, y: 698, width: 60, height: 14 },
    ];
    const union = unionBounds(boundsList);

    expect(union.x).toBe(50);
    expect(union.y).toBe(698);
    // Max x = 95 + 60 = 155, width = 155 - 50 = 105
    expect(union.width).toBe(105);
    // Max y = 700 + 12 = 712, minY = 698, height = 712 - 698 = 14
    expect(union.height).toBe(14);
  });

  it("detects whether items belong to the same text line", () => {
    const dummyStyle: PDFTextStyle = {
      fontName: "Helvetica",
      fontFamily: "Helvetica",
      fontSize: 12,
    };

    const itemA: PDFTextItem = {
      id: "1",
      itemIndex: 0,
      pageIndex: 0,
      pageNumber: 1,
      text: "Hello",
      fontName: "Helvetica",
      transform: [12, 0, 0, 12, 50, 700],
      width: 30,
      height: 12,
      dir: "ltr",
      hasEOL: false,
      bounds: { x: 50, y: 698, width: 30, height: 12 },
      style: dummyStyle,
    };

    // Item adjacent on same line
    const itemB: PDFTextItem = {
      id: "2",
      itemIndex: 1,
      pageIndex: 0,
      pageNumber: 1,
      text: "World",
      fontName: "Helvetica",
      transform: [12, 0, 0, 12, 85, 700],
      width: 35,
      height: 12,
      dir: "ltr",
      hasEOL: false,
      bounds: { x: 85, y: 698, width: 35, height: 12 },
      style: dummyStyle,
    };

    // Item far away on next line (y: 650)
    const itemC: PDFTextItem = {
      id: "3",
      itemIndex: 2,
      pageIndex: 0,
      pageNumber: 1,
      text: "Paragraph 2",
      fontName: "Helvetica",
      transform: [12, 0, 0, 12, 50, 650],
      width: 70,
      height: 12,
      dir: "ltr",
      hasEOL: true,
      bounds: { x: 50, y: 648, width: 70, height: 12 },
      style: dummyStyle,
    };

    expect(areItemsOnSameLine(itemA, itemB)).toBe(true);
    expect(areItemsOnSameLine(itemA, itemC)).toBe(false);
  });

  it("clusters empty items list into empty blocks", () => {
    expect(clusterItemsIntoBlocks([], 0, 1)).toEqual([]);
  });
});

describe("Phase 7.1 — Text Extraction & Clustering Integration", () => {
  it("extracts and clusters single-line text from genuine PDF document", async () => {
    const pdfBytes = await createPdfWithCustomText([
      { text: "I am 5 years old.", x: 54, y: 700, size: 14 },
    ]);

    const loaded = await loadPDFDocument(pdfBytes);
    expect(loaded.pages.length).toBe(1);

    const pageProxy = await loaded.pdfDocProxy.getPage(1);
    const result = await extractPageText(pageProxy, 0);

    expect(result.items.length).toBeGreaterThan(0);
    expect(result.blocks.length).toBe(1);

    const block = result.blocks[0];
    expect(block.text).toContain("I am 5 years old.");
    expect(block.bounds.x).toBeCloseTo(54, 0);
    expect(block.bounds.width).toBeGreaterThan(50);
    expect(block.style.fontSize).toBe(14);

    await loaded.destroy();
  });

  it("extracts and clusters multi-line text into distinct blocks", async () => {
    const pdfBytes = await createPdfWithCustomText([
      { text: "Line 1: Header Title", x: 50, y: 720, size: 18 },
      { text: "Line 2: Subtitle Information", x: 50, y: 690, size: 12 },
      { text: "Line 3: Third paragraph text content", x: 50, y: 660, size: 12 },
    ]);

    const loaded = await loadPDFDocument(pdfBytes);
    const pageProxy = await loaded.pdfDocProxy.getPage(1);
    const result = await extractPageText(pageProxy, 0);

    expect(result.blocks.length).toBe(3);
    expect(result.blocks[0].text).toContain("Line 1: Header Title");
    expect(result.blocks[1].text).toContain("Line 2: Subtitle Information");
    expect(result.blocks[2].text).toContain("Line 3: Third paragraph text content");

    await loaded.destroy();
  });

  it("handles completely empty pages without crashing", async () => {
    const emptyPdfBytes = await createSinglePagePdf();
    const loaded = await loadPDFDocument(emptyPdfBytes);
    const pageProxy = await loaded.pdfDocProxy.getPage(1);
    const result = await extractPageText(pageProxy, 0);

    expect(result.items.length).toBe(0);
    expect(result.blocks.length).toBe(0);

    await loaded.destroy();
  });

  it("extracts text on rotated pages", async () => {
    const pdfBytes = await createRotatedPagePdf();
    const loaded = await loadPDFDocument(pdfBytes);
    const pageProxy = await loaded.pdfDocProxy.getPage(1);
    const result = await extractPageText(pageProxy, 0);

    expect(result).toBeDefined();
    expect(result.pageNumber).toBe(1);

    await loaded.destroy();
  });
});

