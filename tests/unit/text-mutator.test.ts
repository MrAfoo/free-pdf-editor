import { describe, it, expect } from "vitest";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import {
  bytesToLatin1,
  extractPageContentStreamBytes,
  extractStreamTextOps,
  parseContentStream,
  inspectPageFonts,
  locateTextBlockInStream,
  evaluateBlockCapability,
  applySingleTextEditToRawStream,
  applyTextEditsToPage,
} from "@/lib/pdf/editing-engine";
import { ExistingTextEdit, PDFTextBlock } from "@/types/pdf";

function makeDummyBlock(
  id: string,
  text: string,
  x: number,
  y: number,
  fontSize: number = 12
): PDFTextBlock {
  return {
    id,
    pageIndex: 0,
    pageNumber: 1,
    text,
    bounds: {
      x,
      y: y - fontSize * 0.2,
      width: Math.max(20, text.length * fontSize * 0.55),
      height: fontSize,
    },
    style: {
      fontName: "Helvetica",
      fontFamily: "Helvetica",
      fontSize,
      color: "#000000",
    },
    items: [
      {
        id: `${id}-i0`,
        itemIndex: 0,
        pageIndex: 0,
        pageNumber: 1,
        text,
        fontName: "Helvetica",
        transform: [fontSize, 0, 0, fontSize, x, y],
        width: Math.max(20, text.length * fontSize * 0.55),
        height: fontSize,
        dir: "ltr",
        hasEOL: false,
        bounds: {
          x,
          y: y - fontSize * 0.2,
          width: Math.max(20, text.length * fontSize * 0.55),
          height: fontSize,
        },
        style: {
          fontName: "Helvetica",
          fontFamily: "Helvetica",
          fontSize,
          color: "#000000",
        },
      },
    ],
  };
}

describe("Phase 7.2 — Text Locator & Mutator Engine", () => {
  it("disambiguates duplicate strings by baseline coordinates", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    const streamText = [
      "BT",
      `/${fontKey} 12 Tf`,
      "1 0 0 1 50 700 Tm",
      "(Duplicate Label) Tj",
      "ET",
      "BT",
      `/${fontKey} 12 Tf`,
      "1 0 0 1 50 300 Tm",
      "(Duplicate Label) Tj",
      "ET",
    ].join("\n");

    const parsed = parseContentStream(streamText);
    const summary = extractStreamTextOps(parsed, fontMap, page.node);

    const upperBlock = makeDummyBlock("p0-b0", "Duplicate Label", 50, 700, 12);
    const lowerBlock = makeDummyBlock("p0-b1", "Duplicate Label", 50, 300, 12);

    const locUpper = locateTextBlockInStream(upperBlock, summary.textOps, fontMap);
    const locLower = locateTextBlockInStream(lowerBlock, summary.textOps, fontMap);

    expect(locUpper?.matchedOps[0].baselineY).toBeCloseTo(700, 1);
    expect(locLower?.matchedOps[0].baselineY).toBeCloseTo(300, 1);
    expect(locUpper?.matchedOps[0].operatorIndex).not.toBe(
      locLower?.matchedOps[0].operatorIndex
    );
  });

  it("replaces fragmented multi-Tj line without keeping original text fragments", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    const streamText = [
      "BT",
      `/${fontKey} 14 Tf`,
      "1 0 0 1 54 700 Tm",
      "(I am ) Tj",
      "(5 years ) Tj",
      "(old.) Tj",
      "ET",
    ].join("\n");

    const block = makeDummyBlock("p0-b0", "I am 5 years old.", 54, 700, 14);
    const edit: ExistingTextEdit = {
      id: "e1",
      blockId: block.id,
      pageIndex: 0,
      originalBlock: block,
      currentText: "I am 6 years old.",
      currentBounds: block.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const res = applySingleTextEditToRawStream(streamText, edit, fontMap, page.node);
    expect(res.error).toBeUndefined();
    expect(res.applied).toBe(true);
    expect(res.rawText).toContain("I am 6 years old.");
    expect(res.rawText).not.toContain("5 years");
  });

  it("deletes a single line inside a shared BT..ET block while preserving sibling text", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    const streamText = [
      "BT",
      `/${fontKey} 12 Tf`,
      "14 TL",
      "1 0 0 1 50 700 Tm",
      "(First Line) Tj",
      "T*",
      "(Second Line) Tj",
      "ET",
    ].join("\n");

    const block1 = makeDummyBlock("p0-b0", "First Line", 50, 700, 12);
    const edit: ExistingTextEdit = {
      id: "e-del",
      blockId: block1.id,
      pageIndex: 0,
      originalBlock: block1,
      currentText: "",
      currentBounds: block1.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: true,
      updatedAt: Date.now(),
    };

    const res = applySingleTextEditToRawStream(streamText, edit, fontMap, page.node);
    expect(res.applied).toBe(true);

    // Re-parse mutated stream and confirm only "Second Line" remains at y = 686
    const afterParsed = parseContentStream(res.rawText);
    const afterSummary = extractStreamTextOps(afterParsed, fontMap, page.node);
    expect(afterSummary.textOps).toHaveLength(1);
    expect(afterSummary.textOps[0].decodedText).toBe("Second Line");
    expect(afterSummary.textOps[0].baselineY).toBeCloseTo(686, 1);
  });

  it("moves text accurately inside a scaled/flipped CTM coordinate space", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    // Effective pos: (100*0.5, 200*-0.5 + 792) = (50, 692)
    const streamText = [
      "q",
      "0.5 0 0 -0.5 0 792 cm",
      "BT",
      `/${fontKey} 24 Tf`,
      "1 0 0 -1 100 200 Tm",
      "(Scaled Text) Tj",
      "ET",
      "Q",
    ].join("\n");

    const block = makeDummyBlock("p0-b0", "Scaled Text", 50, 692, 12);
    const edit: ExistingTextEdit = {
      id: "e-move",
      blockId: block.id,
      pageIndex: 0,
      originalBlock: block,
      currentText: "Scaled Text",
      currentBounds: block.bounds,
      deltaX: 40, // Shift +40pt right -> 90
      deltaY: -50, // Shift -50pt down -> 642
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const res = applySingleTextEditToRawStream(streamText, edit, fontMap, page.node);
    expect(res.applied).toBe(true);

    const afterParsed = parseContentStream(res.rawText);
    const afterSummary = extractStreamTextOps(afterParsed, fontMap, page.node);
    expect(afterSummary.textOps).toHaveLength(1);
    expect(afterSummary.textOps[0].baselineX).toBeCloseTo(90, 1);
    expect(afterSummary.textOps[0].baselineY).toBeCloseTo(642, 1);
  });

  it("moves a single line out of a shared BT..ET block without shifting sibling lines", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    const streamText = [
      "BT",
      `/${fontKey} 12 Tf`,
      "14 TL",
      "1 0 0 1 50 700 Tm",
      "(First Line) Tj",
      "T*",
      "(Second Line) Tj",
      "ET",
    ].join("\n");

    const block1 = makeDummyBlock("p0-b0", "First Line", 50, 700, 12);
    const edit: ExistingTextEdit = {
      id: "e-move-shared",
      blockId: block1.id,
      pageIndex: 0,
      originalBlock: block1,
      currentText: "First Line",
      currentBounds: block1.bounds,
      deltaX: 100,
      deltaY: -100,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const res = applySingleTextEditToRawStream(streamText, edit, fontMap, page.node);
    expect(res.applied).toBe(true);

    const afterParsed = parseContentStream(res.rawText);
    const afterSummary = extractStreamTextOps(afterParsed, fontMap, page.node);
    expect(afterSummary.textOps).toHaveLength(2);

    const second = afterSummary.textOps.find((o) => o.decodedText === "Second Line");
    const movedFirst = afterSummary.textOps.find((o) => o.decodedText === "First Line");

    expect(second?.baselineX).toBeCloseTo(50, 1);
    expect(second?.baselineY).toBeCloseTo(686, 1);
    expect(movedFirst?.baselineX).toBeCloseTo(150, 1);
    expect(movedFirst?.baselineY).toBeCloseTo(600, 1);
  });

  it("safely rejects replacement characters missing from subset/ToUnicode fonts", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);

    // Register a synthetic subset font with only limited ToUnicode mappings
    const cmapContent = `
      begincmap
      2 beginbfchar
      <0001> <0041>
      <0002> <0042>
      endbfchar
      endcmap
    `;
    const cmapRef = pdfDoc.context.register(pdfDoc.context.flateStream(cmapContent));
    const subsetFontDict = pdfDoc.context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: "BAAAAA+Calibri",
      Encoding: "Identity-H",
      ToUnicode: cmapRef,
    });
    const fontRef = pdfDoc.context.register(subsetFontDict);
    page.node.setFontDictionary(PDFName.of("F9"), fontRef);

    const streamRef = pdfDoc.context.register(
      pdfDoc.context.flateStream("BT /F9 12 Tf 1 0 0 1 50 700 Tm <00010002> Tj ET")
    );
    page.node.set(PDFName.of("Contents"), streamRef);

    const block = makeDummyBlock("p0-b0", "AB", 50, 700, 12);
    const edit: ExistingTextEdit = {
      id: "e-subset",
      blockId: block.id,
      pageIndex: 0,
      originalBlock: block,
      currentText: "AZ", // 'Z' is missing from subset font!
      currentBounds: block.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      updatedAt: Date.now(),
    };

    const result = applyTextEditsToPage(pdfDoc, page, [edit]);
    expect(result.success).toBe(false);
    expect(result.appliedEditsCount).toBe(0);
    expect(result.errors[0]).toMatch(/subset|Cannot encode/i);

    // Original stream bytes remain uncorrupted
    const currentStream = bytesToLatin1(extractPageContentStreamBytes(page.node));
    expect(currentStream).toContain("<00010002>");
  });

  it("reports Form XObject content safely as unsupported", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const formXObj = pdfDoc.context.formXObject([], {});
    const formRef = pdfDoc.context.register(formXObj);
    page.node.setXObject(PDFName.of("Fm0"), formRef);

    const fontMap = inspectPageFonts(page.node);
    const parsed = parseContentStream("q /Fm0 Do Q");
    const summary = extractStreamTextOps(parsed, fontMap, page.node);
    const block = makeDummyBlock("p0-b0", "Locked XObject Text", 50, 700, 12);
    const loc = locateTextBlockInStream(block, summary.textOps, fontMap);
    const cap = evaluateBlockCapability(loc, summary);

    expect(cap.mode).toBe("unsupported");
    expect(cap.canEditText).toBe(false);
    expect(cap.reason).toMatch(/Form XObject/i);
  });
});

