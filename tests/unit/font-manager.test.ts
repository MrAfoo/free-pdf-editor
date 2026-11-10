import fs from "node:fs/promises";
import path from "node:path";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  clearRegisteredCustomFonts,
  embedFontForStyle,
  getAvailableFontCatalog,
  preloadBundledLiberationFont,
  recommendSubstituteFont,
  registerCustomFont,
  validateTextWithFontStyle,
} from "@/lib/pdf/font-manager";

describe("Phase 7.3 — Font Manager & @pdf-lib/fontkit Integration", () => {
  let liberationRegularBytes: Uint8Array;
  let liberationBoldBytes: Uint8Array;

  beforeAll(async () => {
    const fontsDir = path.join(process.cwd(), "public", "fonts");
    liberationRegularBytes = new Uint8Array(
      await fs.readFile(path.join(fontsDir, "LiberationSans-Regular.ttf"))
    );
    liberationBoldBytes = new Uint8Array(
      await fs.readFile(path.join(fontsDir, "LiberationSans-Bold.ttf"))
    );
    preloadBundledLiberationFont("Regular", liberationRegularBytes);
    preloadBundledLiberationFont("Bold", liberationBoldBytes);
  });

  afterEach(() => {
    clearRegisteredCustomFonts();
  });

  it("recommends matching substitute fonts based on original font name and Unicode needs", () => {
    expect(recommendSubstituteFont("TimesNewRomanPS-BoldMT", "Hello")).toEqual({
      fontFamily: "TimesRoman",
      isBold: true,
      isItalic: false,
    });

    expect(recommendSubstituteFont("Consolas-Italic", "const x = 1;")).toEqual({
      fontFamily: "Courier",
      isBold: false,
      isItalic: true,
    });

    // Non-WinAnsi glyphs (Polish 'Ł' / Czech 'č') auto-escalate to LiberationSans TTF
    expect(
      recommendSubstituteFont("BAAAAA+ArialMT", "Łódź čtest")
    ).toEqual({
      fontFamily: "LiberationSans",
      isBold: false,
      isItalic: false,
    });
  });

  it("embeds Standard 14 and bundled Liberation Sans TrueType fonts via fontkit with caching", async () => {
    const pdfDoc = await PDFDocument.create();

    const std1 = await embedFontForStyle(pdfDoc, {
      fontFamily: "TimesRoman",
      isBold: true,
      isItalic: true,
    });
    const std2 = await embedFontForStyle(pdfDoc, {
      fontFamily: "TimesRoman",
      isBold: true,
      isItalic: true,
    });
    expect(std1.pdfFont).toBe(std2.pdfFont);
    expect(std1.isStandard14).toBe(true);

    const ttf1 = await embedFontForStyle(pdfDoc, {
      fontFamily: "LiberationSans",
      isBold: true,
    });
    const ttf2 = await embedFontForStyle(pdfDoc, {
      fontFamily: "LiberationSans",
      isBold: true,
    });
    expect(ttf1.pdfFont).toBe(ttf2.pdfFont);
    expect(ttf1.isStandard14).toBe(false);

    // Ensure full-Unicode glyphs encode without error
    const page = pdfDoc.addPage([612, 792]);
    page.drawText("Unicode Łódź č", {
      font: ttf1.pdfFont,
      x: 50,
      y: 700,
      size: 14,
    });
    const saved = await pdfDoc.save();
    expect(saved.byteLength).toBeGreaterThan(1000);
  });

  it("registers custom TTF fonts cleanly in memory and validates glyph coverage", async () => {
    const custom = registerCustomFont(
      "MyLiberationCustom.ttf",
      liberationRegularBytes,
      "custom-lib-test"
    );

    expect(custom.name).toBe("MyLiberationCustom");
    expect(getAvailableFontCatalog().some((f) => f.id === "custom-lib-test")).toBe(
      true
    );

    const checkValid = validateTextWithFontStyle(
      { fontFamily: "custom-lib-test", customFontId: "custom-lib-test" },
      "Hello Łódź"
    );
    expect(checkValid.valid).toBe(true);

    const checkStdReject = validateTextWithFontStyle(
      { fontFamily: "Helvetica" },
      "Hello Łódź 🚀"
    );
    expect(checkStdReject.valid).toBe(false);
    expect(checkStdReject.missingChars).toContain("Ł");

    const pdfDoc = await PDFDocument.create();
    const embedded = await embedFontForStyle(pdfDoc, {
      fontFamily: "custom-lib-test",
      customFontId: "custom-lib-test",
    });
    expect(embedded.isStandard14).toBe(false);
    expect(embedded.pdfFont.encodeText("Hello Łódź")).toBeDefined();
  });
});

