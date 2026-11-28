import { PDFDocument, PDFFont, StandardFonts } from "pdf-lib";
import { Encodings } from "@pdf-lib/standard-fonts";
import * as fontkitNamespace from "@pdf-lib/fontkit";
import type { Font as FontkitFont, Fontkit } from "pdf-lib/es/types/fontkit";
import { normalizeFontFamily } from "@/lib/pdf/text-bounds";

export type BuiltInFontFamilyId =
  | "Helvetica"
  | "TimesRoman"
  | "Courier"
  | "LiberationSans";

export interface FontFamilyCatalogItem {
  id: string;
  label: string;
  cssFamily: string;
  isBundledTtf: boolean;
  isCustom?: boolean;
}

export interface FontStyleSelection {
  fontFamily: string;
  isBold?: boolean;
  isItalic?: boolean;
  customFontId?: string;
}

export interface RegisteredCustomFont {
  id: string;
  name: string;
  postscriptName: string;
  bytes: Uint8Array;
  parsedFont: FontkitFont;
}

export const BUILT_IN_FONT_CATALOG: FontFamilyCatalogItem[] = [
  {
    id: "Helvetica",
    label: "Helvetica (Standard)",
    cssFamily: "Helvetica, Arial, sans-serif",
    isBundledTtf: false,
  },
  {
    id: "TimesRoman",
    label: "Times New Roman (Standard)",
    cssFamily: "'Times New Roman', Times, serif",
    isBundledTtf: false,
  },
  {
    id: "Courier",
    label: "Courier New (Standard)",
    cssFamily: "'Courier New', Courier, monospace",
    isBundledTtf: false,
  },
  {
    id: "LiberationSans",
    label: "Liberation Sans (Full Unicode TTF)",
    cssFamily: "'Liberation Sans', Arial, sans-serif",
    isBundledTtf: true,
  },
];

type LiberationVariant = "Regular" | "Bold" | "Italic" | "BoldItalic";

const LIBERATION_FONT_URLS: Record<LiberationVariant, string> = {
  Regular: "/fonts/LiberationSans-Regular.ttf",
  Bold: "/fonts/LiberationSans-Bold.ttf",
  Italic: "/fonts/LiberationSans-Italic.ttf",
  BoldItalic: "/fonts/LiberationSans-BoldItalic.ttf",
};

const bundledTtfBytesCache = new Map<LiberationVariant, Uint8Array>();
const bundledTtfParsedCache = new Map<LiberationVariant, FontkitFont>();
const customFontRegistry = new Map<string, RegisteredCustomFont>();
const documentFontCache = new WeakMap<PDFDocument, Map<string, PDFFont>>();

/**
 * Resolves @pdf-lib/fontkit cleanly across both ESM/Turbopack and CJS/Vitest module loaders.
 */
export function getFontkit(): Fontkit {
  const ns = fontkitNamespace as unknown as {
    default?: Fontkit;
    create?: Fontkit["create"];
  };
  if (typeof ns.create === "function") {
    return ns as unknown as Fontkit;
  }
  if (ns.default && typeof ns.default.create === "function") {
    return ns.default;
  }
  throw new Error("Unable to initialize @pdf-lib/fontkit font engine.");
}

function getLiberationVariant(isBold?: boolean, isItalic?: boolean): LiberationVariant {
  if (isBold && isItalic) return "BoldItalic";
  if (isBold) return "Bold";
  if (isItalic) return "Italic";
  return "Regular";
}

/**
 * Allows preloading bundled TTF bytes directly into the browser/test cache.
 */
export function preloadBundledLiberationFont(
  variant: LiberationVariant,
  bytes: Uint8Array
): void {
  const copy = new Uint8Array(bytes);
  bundledTtfBytesCache.set(variant, copy);
  const parsed = getFontkit().create(copy);
  bundledTtfParsedCache.set(variant, parsed);
}

/**
 * Loads the open-source Liberation Sans TTF font bytes locally from /public/fonts/.
 */
export async function loadLiberationSansFont(
  isBold?: boolean,
  isItalic?: boolean
): Promise<{ bytes: Uint8Array; parsed: FontkitFont; variant: LiberationVariant }> {
  const variant = getLiberationVariant(isBold, isItalic);

  if (bundledTtfBytesCache.has(variant) && bundledTtfParsedCache.has(variant)) {
    return {
      bytes: bundledTtfBytesCache.get(variant)!,
      parsed: bundledTtfParsedCache.get(variant)!,
      variant,
    };
  }

  const url = LIBERATION_FONT_URLS[variant];
  if (typeof fetch === "undefined") {
    throw new Error(
      `Bundled font ${variant} is not preloaded in this environment.`
    );
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to load local font asset "${url}" (HTTP ${response.status}).`
    );
  }

  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const parsed = getFontkit().create(bytes);
  bundledTtfBytesCache.set(variant, bytes);
  bundledTtfParsedCache.set(variant, parsed);

  return { bytes, parsed, variant };
}

function assertValidSfntFontBytes(bytes: Uint8Array, name: string): void {
  if (bytes.byteLength < 4) {
    throw new Error(
      `Invalid font file "${name}": file is too small to be a valid TTF or OTF font.`
    );
  }

  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  const tag = String.fromCharCode(b0, b1, b2, b3);

  const isTrueType = b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00;
  const isOpenTypeCff = tag === "OTTO";
  const isAppleTrueType = tag === "true";

  if (tag === "wOFF" || tag === "wOF2") {
    throw new Error(
      `WOFF/WOFF2 web fonts ("${name}") cannot be embedded directly in PDFs. Please upload an unpacked .ttf or .otf font file.`
    );
  }

  if (!isTrueType && !isOpenTypeCff && !isAppleTrueType) {
    throw new Error(
      `Unsupported font format for "${name}" (invalid SFNT header). Please upload a valid .ttf or .otf file.`
    );
  }
}

/**
 * Registers a user-provided TTF/OTF font in browser memory (never leaves the device).
 */
export function registerCustomFont(
  name: string,
  bytes: Uint8Array,
  customId?: string
): RegisteredCustomFont {
  const cleanBytes = new Uint8Array(bytes);
  assertValidSfntFontBytes(cleanBytes, name);
  const parsedFont = getFontkit().create(cleanBytes);
  const baseLabel =
    name.replace(/\.(ttf|otf)$/i, "").trim() ||
    parsedFont.fullName ||
    parsedFont.familyName ||
    "Custom Font";
  const id =
    customId ||
    `custom-${baseLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;

  const entry: RegisteredCustomFont = {
    id,
    name: baseLabel,
    postscriptName: parsedFont.postscriptName || baseLabel,
    bytes: cleanBytes,
    parsedFont,
  };
  customFontRegistry.set(id, entry);
  return entry;
}

export function getRegisteredCustomFonts(): RegisteredCustomFont[] {
  return Array.from(customFontRegistry.values());
}

export function getRegisteredCustomFontById(
  id: string
): RegisteredCustomFont | undefined {
  return customFontRegistry.get(id);
}

export function clearRegisteredCustomFonts(): void {
  customFontRegistry.clear();
}

export function getAvailableFontCatalog(): FontFamilyCatalogItem[] {
  const customs: FontFamilyCatalogItem[] = getRegisteredCustomFonts().map((f) => ({
    id: f.id,
    label: `${f.name} (Custom TTF)`,
    cssFamily: `'${f.name}', sans-serif`,
    isBundledTtf: true,
    isCustom: true,
  }));
  return [...BUILT_IN_FONT_CATALOG, ...customs];
}

function getStandardFontEnum(
  family: string,
  isBold?: boolean,
  isItalic?: boolean
): StandardFonts {
  const lower = family.toLowerCase();
  if (lower.includes("times") || lower.includes("serif") || lower.includes("roman")) {
    if (isBold && isItalic) return StandardFonts.TimesRomanBoldItalic;
    if (isBold) return StandardFonts.TimesRomanBold;
    if (isItalic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }

  if (lower.includes("courier") || lower.includes("mono")) {
    if (isBold && isItalic) return StandardFonts.CourierBoldOblique;
    if (isBold) return StandardFonts.CourierBold;
    if (isItalic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }

  if (isBold && isItalic) return StandardFonts.HelveticaBoldOblique;
  if (isBold) return StandardFonts.HelveticaBold;
  if (isItalic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/**
 * Checks whether all characters in `text` are representable in Standard WinAnsi Latin fonts.
 */
export function isTextSupportedByWinAnsi(text: string): {
  supported: boolean;
  unsupportedChars: string[];
} {
  const unsupportedChars: string[] = [];
  for (const ch of Array.from(text)) {
    if (ch === "\n" || ch === "\r") continue;
    const cp = ch.codePointAt(0);
    if (cp === undefined || !Encodings.WinAnsi.canEncodeUnicodeCodePoint(cp)) {
      if (!unsupportedChars.includes(ch)) unsupportedChars.push(ch);
    }
  }
  return {
    supported: unsupportedChars.length === 0,
    unsupportedChars,
  };
}

/**
 * Validates whether a chosen FontStyleSelection can encode every glyph in `text`.
 */
export function validateTextWithFontStyle(
  style: FontStyleSelection,
  text: string
): { valid: boolean; missingChars: string[]; message?: string } {
  // Custom uploaded TTF/OTF font
  const customFont =
    (style.customFontId && customFontRegistry.get(style.customFontId)) ||
    customFontRegistry.get(style.fontFamily);

  if (customFont) {
    const missing: string[] = [];
    for (const ch of Array.from(text)) {
      if (ch === "\n" || ch === "\r") continue;
      const cp = ch.codePointAt(0);
      if (cp === undefined || !customFont.parsedFont.hasGlyphForCodePoint(cp)) {
        if (!missing.includes(ch)) missing.push(ch);
      }
    }
    if (missing.length > 0) {
      return {
        valid: false,
        missingChars: missing,
        message: `Font "${customFont.name}" does not contain glyphs for ${missing
          .slice(0, 4)
          .map((c) => `'${c}'`)
          .join(", ")}.`,
      };
    }
    return { valid: true, missingChars: [] };
  }

  if (style.fontFamily === "LiberationSans") {
    const variant = getLiberationVariant(style.isBold, style.isItalic);
    const parsed = bundledTtfParsedCache.get(variant);
    if (parsed) {
      const missing: string[] = [];
      for (const ch of Array.from(text)) {
        if (ch === "\n" || ch === "\r") continue;
        const cp = ch.codePointAt(0);
        if (cp === undefined || !parsed.hasGlyphForCodePoint(cp)) {
          if (!missing.includes(ch)) missing.push(ch);
        }
      }
      if (missing.length > 0) {
        return {
          valid: false,
          missingChars: missing,
          message: `Liberation Sans (${variant}) does not contain glyphs for ${missing
            .slice(0, 4)
            .map((c) => `'${c}'`)
            .join(", ")}.`,
        };
      }
    }
    return { valid: true, missingChars: [] };
  }

  // Standard 14 Latin font (Helvetica, TimesRoman, Courier)
  const check = isTextSupportedByWinAnsi(text);
  if (!check.supported) {
    return {
      valid: false,
      missingChars: check.unsupportedChars,
      message: `Standard font "${style.fontFamily}" supports WinAnsi characters only. Switch to "Liberation Sans (Full Unicode TTF)" or a custom TTF to type ${check.unsupportedChars
        .slice(0, 4)
        .map((c) => `'${c}'`)
        .join(", ")}.`,
    };
  }
  return { valid: true, missingChars: [] };
}

/**
 * Recommends the closest built-in full-coverage substitute font for an existing PDF font.
 * Picks Liberation Sans TTF automatically if non-WinAnsi Unicode characters are needed.
 */
export function recommendSubstituteFont(
  originalFontName: string,
  requiredText: string = "",
  hintBold?: boolean,
  hintItalic?: boolean
): FontStyleSelection {
  const norm = normalizeFontFamily(originalFontName);
  const isBold = hintBold ?? norm.isBold;
  const isItalic = hintItalic ?? norm.isItalic;

  const winAnsiCheck = isTextSupportedByWinAnsi(requiredText);
  if (!winAnsiCheck.supported) {
    return {
      fontFamily: "LiberationSans",
      isBold,
      isItalic,
    };
  }

  const lower = norm.family.toLowerCase();
  if (
    lower.includes("times") ||
    lower.includes("georgia") ||
    lower.includes("garamond") ||
    lower.includes("cambria")
  ) {
    return { fontFamily: "TimesRoman", isBold, isItalic };
  }
  if (lower.includes("courier") || lower.includes("mono") || lower.includes("consolas")) {
    return { fontFamily: "Courier", isBold, isItalic };
  }
  return { fontFamily: "Helvetica", isBold, isItalic };
}

/**
 * Embeds (with document-level deduplication) the requested font style into `pdfDoc`
 * and guarantees its font dictionary is flushed into `pdfDoc.context`.
 */
export async function embedFontForStyle(
  pdfDoc: PDFDocument,
  style: FontStyleSelection
): Promise<{ pdfFont: PDFFont; isStandard14: boolean; displayName: string }> {
  let docMap = documentFontCache.get(pdfDoc);
  if (!docMap) {
    docMap = new Map<string, PDFFont>();
    documentFontCache.set(pdfDoc, docMap);
  }

  const customFont =
    (style.customFontId && customFontRegistry.get(style.customFontId)) ||
    customFontRegistry.get(style.fontFamily);

  if (customFont) {
    const cacheKey = `custom:${customFont.id}`;
    if (!docMap.has(cacheKey)) {
      pdfDoc.registerFontkit(getFontkit());
      // Keep tiny custom fonts unsubsetted so reopened PDFs remain freely editable
      const useSubset = customFont.bytes.byteLength > 400_000;
      const embedded = await pdfDoc.embedFont(customFont.bytes, {
        subset: useSubset,
      });
      await embedded.embed();
      docMap.set(cacheKey, embedded);
    }
    return {
      pdfFont: docMap.get(cacheKey)!,
      isStandard14: false,
      displayName: customFont.name,
    };
  }

  if (style.fontFamily === "LiberationSans") {
    const variant = getLiberationVariant(style.isBold, style.isItalic);
    const cacheKey = `liberation:${variant}`;
    if (!docMap.has(cacheKey)) {
      const { bytes } = await loadLiberationSansFont(style.isBold, style.isItalic);
      pdfDoc.registerFontkit(getFontkit());
      const embedded = await pdfDoc.embedFont(bytes, { subset: false });
      await embedded.embed();
      docMap.set(cacheKey, embedded);
    }
    return {
      pdfFont: docMap.get(cacheKey)!,
      isStandard14: false,
      displayName: `Liberation Sans ${variant}`,
    };
  }

  const stdEnum = getStandardFontEnum(
    style.fontFamily,
    style.isBold,
    style.isItalic
  );
  const cacheKey = `std:${stdEnum}`;
  if (!docMap.has(cacheKey)) {
    const embedded = await pdfDoc.embedFont(stdEnum);
    await embedded.embed();
    docMap.set(cacheKey, embedded);
  }
  return {
    pdfFont: docMap.get(cacheKey)!,
    isStandard14: true,
    displayName: stdEnum,
  };
}

