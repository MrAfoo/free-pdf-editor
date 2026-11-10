import { describe, it, expect } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  bytesToLatin1,
  latin1ToBytes,
  tokenizeContentStream,
  parseContentStream,
  extractStreamTextOps,
  extractPageContentStreamBytes,
  parseToUnicodeCMap,
  inspectPageFonts,
  applyStreamPatches,
} from "@/lib/pdf/editing-engine";

describe("Phase 7.2 — Content Stream Parser & Font Encoding", () => {
  it("converts binary bytes to Latin1 and back without corrupting high bytes", () => {
    const sample = new Uint8Array([0x00, 0x20, 0x41, 0x80, 0x93, 0xa9, 0xff]);
    const text = bytesToLatin1(sample);
    const roundTrip = latin1ToBytes(text);
    expect(Array.from(roundTrip)).toEqual(Array.from(sample));
  });

  it("tokenizes literal strings, escaped parens, octals, hex strings, dicts, arrays, and inline images", () => {
    const raw = [
      "% PDF comment line",
      "q",
      "1 0 0 1 10 20 cm",
      "/Span << /MCID 0 >> BDC",
      "BT",
      "/F1 12 Tf",
      "50 700 Td",
      "(Hello \\(PDF\\) \\101) Tj",
      "<4920616d> Tj",
      "[(I am ) -220 (5 years old.)] TJ",
      "ET",
      "EMC",
      "BI /W 2 /H 2 /BPC 8 /CS /G ID \x00\xff\x10\x20 EI",
      "Q",
    ].join("\n");

    const { tokens, hasInlineImages } = tokenizeContentStream(raw);
    expect(hasInlineImages).toBe(true);

    const parsed = parseContentStream(raw);
    const opNames = parsed.operators.map((o) => o.operator);
    expect(opNames).toContain("BDC");
    expect(opNames).toContain("BT");
    expect(opNames).toContain("Tf");
    expect(opNames).toContain("TJ");
    expect(opNames).toContain("BI");
    expect(opNames).toContain("ID");
    expect(opNames).toContain("EI");
    expect(opNames).toContain("Q");

    // Verify comment skipped cleanly
    expect(tokens.some((t) => String(t.value).includes("comment"))).toBe(false);

    // Check literal string unescaping: \( \) and octal \101 -> 'A'
    const firstTj = parsed.operators.find((o) => o.operator === "Tj");
    expect(firstTj).toBeDefined();
    const firstBytes = firstTj!.operands[0].value as number[];
    expect(String.fromCharCode(...firstBytes)).toBe("Hello (PDF) A");

    // Check hex string parsing: <4920616d> -> "I am"
    const secondTj = parsed.operators.filter((o) => o.operator === "Tj")[1];
    const secondBytes = secondTj.operands[0].value as number[];
    expect(String.fromCharCode(...secondBytes)).toBe("I am");
  });

  it("interprets graphics state (q/cm/Q) and text positioning (Tm/Td/TD/T*/') accurately", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    await font.embed();
    page.setFont(font);
    const fontMap = inspectPageFonts(page.node);
    const fontKey = Array.from(fontMap.keys())[0];

    // Simulate Chrome/Skia flipped CTM + relative Td + next-line '
    const streamText = [
      "q",
      "0.5 0 0 -0.5 0 792 cm",
      "BT",
      `/${fontKey} 24 Tf`,
      "1 0 0 -1 100 200 Tm",
      "30 TL",
      "(Line One) Tj",
      "(Line Two) '",
      "ET",
      "Q",
    ].join("\n");

    const parsed = parseContentStream(streamText);
    const summary = extractStreamTextOps(parsed, fontMap, page.node);

    expect(summary.textOps.length).toBe(2);
    expect(summary.textOps[0].decodedText).toBe("Line One");
    // 100 * 0.5 = 50; 200 * (-0.5) + 792 = 692
    expect(summary.textOps[0].baselineX).toBeCloseTo(50, 2);
    expect(summary.textOps[0].baselineY).toBeCloseTo(692, 2);
    expect(summary.textOps[0].effectiveFontSize).toBeCloseTo(12, 2);
    expect(summary.textOps[0].isOnlyTextInBtBlock).toBe(false);

    // Line Two shifted by -TL = -30 in Tm space ([1,0,0,-1,...] -> Tlm_y = 200 + 30 = 230 -> eff_y = 230 * -0.5 + 792 = 677)
    expect(summary.textOps[1].decodedText).toBe("Line Two");
    expect(summary.textOps[1].baselineY).toBeCloseTo(677, 2);
    expect(summary.endOfStreamCtm).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it("extracts TJ kerning arrays into readable space-separated strings", async () => {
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
      "72 700 Td",
      "[(I) -250 (am) -250 (5) -250 (years) -20 (old.)] TJ",
      "ET",
    ].join("\n");

    const parsed = parseContentStream(streamText);
    const summary = extractStreamTextOps(parsed, fontMap, page.node);

    expect(summary.textOps).toHaveLength(1);
    expect(summary.textOps[0].decodedText).toBe("I am 5 yearsold.");
    expect(summary.textOps[0].isOnlyTextInBtBlock).toBe(true);
  });

  it("parses ToUnicode CMap bfchar and bfrange definitions cleanly", () => {
    const cmap = `
      /CIDInit /ProcSet findresource begin
      12 dict begin
      begincmap
      2 beginbfchar
      <0003> <0049>
      <000A> <0035>
      endbfchar
      1 beginbfrange
      <0010> <0012> <0061>
      endbfrange
      endcmap
    `;
    const parsed = parseToUnicodeCMap(cmap);
    expect(parsed.isTwoByte).toBe(true);
    expect(parsed.byteToUnicode.get(0x0003)).toBe("I");
    expect(parsed.byteToUnicode.get(0x000a)).toBe("5");
    expect(parsed.byteToUnicode.get(0x0010)).toBe("a");
    expect(parsed.byteToUnicode.get(0x0011)).toBe("b");
    expect(parsed.byteToUnicode.get(0x0012)).toBe("c");
    expect(parsed.unicodeToCode.get("5")).toBe(0x000a);
  });

  it("extracts decompressed content stream bytes from a genuine pdf-lib document", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    page.drawText("Stream Test Hello", { x: 40, y: 700, size: 14 });
    const bytes = await pdfDoc.save();

    const reloaded = await PDFDocument.load(bytes);
    const rawPage = reloaded.getPages()[0];
    const streamBytes = extractPageContentStreamBytes(rawPage.node);
    const text = bytesToLatin1(streamBytes);
    const parsed = parseContentStream(text);
    const fontMap = inspectPageFonts(rawPage.node);
    const summary = extractStreamTextOps(parsed, fontMap, rawPage.node);

    expect(summary.textOps.length).toBe(1);
    expect(summary.textOps[0].decodedText).toBe("Stream Test Hello");
    expect(summary.textOps[0].baselineX).toBeCloseTo(40, 1);
    expect(summary.textOps[0].baselineY).toBeCloseTo(700, 1);
  });

  it("rejects overlapping patches cleanly in applyStreamPatches", () => {
    expect(() =>
      applyStreamPatches("BT (Hello) Tj ET", [
        { startOffset: 3, endOffset: 10, replacement: "(A)" },
        { startOffset: 8, endOffset: 14, replacement: "(B)" },
      ])
    ).toThrow(/overlapping/i);
  });
});

