import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFPageLeaf,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from "pdf-lib";
import { Encodings, Font, FontNames } from "@pdf-lib/standard-fonts";
import {
  FontResourceInfo,
  FontTextValidationResult,
  PdfFontEncodingKind,
} from "./types";

/**
 * Windows-1252 (WinAnsi) mapping for byte range 0x80..0x9F.
 * Bytes 0x20..0x7E and 0xA0..0xFF match Unicode code points U+0020..U+00FF.
 */
const WINANSI_0X80_TO_0X9F: Record<number, number> = {
  0x80: 0x20ac, // Euro sign
  0x82: 0x201a, // Single low-9 quotation mark
  0x83: 0x0192, // Latin small letter f with hook
  0x84: 0x201e, // Double low-9 quotation mark
  0x85: 0x2026, // Horizontal ellipsis
  0x86: 0x2020, // Dagger
  0x87: 0x2021, // Double dagger
  0x88: 0x02c6, // Modifier letter circumflex accent
  0x89: 0x2030, // Per mille sign
  0x8a: 0x0160, // Latin capital letter S with caron
  0x8b: 0x2039, // Single left-pointing angle quotation mark
  0x8c: 0x0152, // Latin capital ligature OE
  0x8e: 0x017d, // Latin capital letter Z with caron
  0x91: 0x2018, // Left single quotation mark
  0x92: 0x2019, // Right single quotation mark
  0x93: 0x201c, // Left double quotation mark
  0x94: 0x201d, // Right double quotation mark
  0x95: 0x2022, // Bullet
  0x96: 0x2013, // En dash
  0x97: 0x2014, // Em dash
  0x98: 0x02dc, // Small tilde
  0x99: 0x2122, // Trade mark sign
  0x9a: 0x0161, // Latin small letter s with caron
  0x9b: 0x203a, // Single right-pointing angle quotation mark
  0x9c: 0x0153, // Latin small ligature oe
  0x9e: 0x017e, // Latin small letter z with caron
  0x9f: 0x0178, // Latin capital letter Y with diaeresis
};

/**
 * MacRoman encoding byte range 0x80..0xFF -> Unicode codepoint
 */
const MACROMAN_HIGH_BYTES: number[] = [
  0x00c4, 0x00c5, 0x00c7, 0x00c9, 0x00d1, 0x00d6, 0x00dc, 0x00e1,
  0x00e0, 0x00e2, 0x00e4, 0x00e3, 0x00e5, 0x00e7, 0x00e9, 0x00e8,
  0x00ea, 0x00eb, 0x00ed, 0x00ec, 0x00ee, 0x00ef, 0x00f1, 0x00f3,
  0x00f2, 0x00f4, 0x00f6, 0x00f5, 0x00fa, 0x00f9, 0x00fb, 0x00fc,
  0x2020, 0x00b0, 0x00a2, 0x00a3, 0x00a7, 0x2022, 0x00b6, 0x00df,
  0x00ae, 0x00a9, 0x2122, 0x00b4, 0x00a8, 0x2260, 0x00c6, 0x00d8,
  0x221e, 0x00b1, 0x2264, 0x2265, 0x00a5, 0x00b5, 0x2202, 0x2211,
  0x220f, 0x03c0, 0x222b, 0x00aa, 0x00ba, 0x03a9, 0x00e6, 0x00f8,
  0x00bf, 0x00a1, 0x00ac, 0x221a, 0x0192, 0x2248, 0x2206, 0x00ab,
  0x00bb, 0x2026, 0x00a0, 0x00c0, 0x00c3, 0x00d5, 0x0152, 0x0153,
  0x2013, 0x2014, 0x201c, 0x201d, 0x2018, 0x2019, 0x00f7, 0x25ca,
  0x00ff, 0x0178, 0x2044, 0x20ac, 0x2039, 0x203a, 0xfb01, 0xfb02,
  0x2021, 0x00b7, 0x201a, 0x201e, 0x2030, 0x00c2, 0x00ca, 0x00c1,
  0x00cb, 0x00c8, 0x00cd, 0x00ce, 0x00cf, 0x00cc, 0x00d3, 0x00d4,
  0xf8ff, 0x00d2, 0x00da, 0x00db, 0x00d9, 0x0131, 0x02c6, 0x02dc,
  0x00af, 0x02d8, 0x02d9, 0x02da, 0x00b8, 0x02dd, 0x02db, 0x02c7,
];

/**
 * Common Adobe Glyph List entries for /Differences encoding arrays
 */
const GLYPH_NAME_TO_UNICODE: Record<string, string> = {
  space: " ",
  exclam: "!",
  quotedbl: '"',
  numbersign: "#",
  dollar: "$",
  percent: "%",
  ampersand: "&",
  quotesingle: "'",
  quoteright: "\u2019",
  quoteleft: "\u2018",
  quotedblleft: "\u201c",
  quotedblright: "\u201d",
  quotedblbase: "\u201e",
  quotesinglbase: "\u201a",
  parenleft: "(",
  parenright: ")",
  asterisk: "*",
  plus: "+",
  comma: ",",
  hyphen: "-",
  minus: "-",
  period: ".",
  slash: "/",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  colon: ":",
  semicolon: ";",
  less: "<",
  equal: "=",
  greater: ">",
  question: "?",
  at: "@",
  bracketleft: "[",
  backslash: "\\",
  bracketright: "]",
  asciicircum: "^",
  underscore: "_",
  grave: "`",
  braceleft: "{",
  bar: "|",
  braceright: "}",
  asciitilde: "~",
  bullet: "\u2022",
  endash: "\u2013",
  emdash: "\u2014",
  ellipsis: "\u2026",
  Euro: "\u20ac",
  trademark: "\u2122",
  copyright: "\u00a9",
  registered: "\u00ae",
  degree: "\u00b0",
  plusminus: "\u00b1",
  multiply: "\u00d7",
  divide: "\u00f7",
  section: "\u00a7",
  paragraph: "\u00b6",
  dagger: "\u2020",
  daggerdbl: "\u2021",
  guillemotleft: "\u00ab",
  guillemotright: "\u00bb",
  guilsinglleft: "\u2039",
  guilsinglright: "\u203a",
  fi: "fi",
  fl: "fl",
  ff: "ff",
  ffi: "ffi",
  ffl: "ffl",
  nonbreakingspace: "\u00a0",
  nbspace: "\u00a0",
  emspace: " ",
  enspace: " ",
  aacute: "á",
  Aacute: "Á",
  agrave: "à",
  Agrave: "À",
  acircumflex: "â",
  Acircumflex: "Â",
  adieresis: "ä",
  Adieresis: "Ä",
  atilde: "ã",
  Atilde: "Ã",
  aring: "å",
  Aring: "Å",
  ae: "æ",
  AE: "Æ",
  ccedilla: "ç",
  Ccedilla: "Ç",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  Egrave: "È",
  ecircumflex: "ê",
  Ecircumflex: "Ê",
  edieresis: "ë",
  Edieresis: "Ë",
  iacute: "í",
  Iacute: "Í",
  igrave: "ì",
  Igrave: "Ì",
  icircumflex: "î",
  Icircumflex: "Î",
  idieresis: "ï",
  Idieresis: "Ï",
  ntilde: "ñ",
  Ntilde: "Ñ",
  oacute: "ó",
  Oacute: "Ó",
  ograve: "ò",
  Ograve: "Ò",
  ocircumflex: "ô",
  Ocircumflex: "Ô",
  odieresis: "ö",
  Odieresis: "Ö",
  otilde: "õ",
  Otilde: "Õ",
  oslash: "ø",
  Oslash: "Ø",
  oe: "œ",
  OE: "Œ",
  uacute: "ú",
  Uacute: "Ú",
  ugrave: "ù",
  Ugrave: "Ù",
  ucircumflex: "û",
  Ucircumflex: "Û",
  udieresis: "ü",
  Udieresis: "Ü",
  yacute: "ý",
  Yacute: "Ý",
  ydieresis: "ÿ",
  Ydieresis: "Ÿ",
  germandbls: "ß",
};

const STANDARD_14_NAMES = new Set<string>([
  "Helvetica",
  "Helvetica-Bold",
  "Helvetica-Oblique",
  "Helvetica-BoldOblique",
  "Times-Roman",
  "Times-Bold",
  "Times-Italic",
  "Times-BoldItalic",
  "Courier",
  "Courier-Bold",
  "Courier-Oblique",
  "Courier-BoldOblique",
  "Symbol",
  "ZapfDingbats",
]);

function buildWinAnsiTables(): {
  byteToUnicode: Map<number, string>;
  unicodeToCode: Map<string, number>;
} {
  const byteToUnicode = new Map<number, string>();
  const unicodeToCode = new Map<string, number>();

  for (let code = 0x20; code <= 0xff; code++) {
    if (code >= 0x7f && code <= 0x9f) {
      const mapped = WINANSI_0X80_TO_0X9F[code];
      if (mapped !== undefined) {
        const ch = String.fromCodePoint(mapped);
        byteToUnicode.set(code, ch);
        if (!unicodeToCode.has(ch)) unicodeToCode.set(ch, code);
      }
      continue;
    }
    const ch = String.fromCharCode(code);
    byteToUnicode.set(code, ch);
    if (!unicodeToCode.has(ch)) unicodeToCode.set(ch, code);
  }
  return { byteToUnicode, unicodeToCode };
}

function buildMacRomanTables(): {
  byteToUnicode: Map<number, string>;
  unicodeToCode: Map<string, number>;
} {
  const byteToUnicode = new Map<number, string>();
  const unicodeToCode = new Map<string, number>();

  for (let code = 0x20; code <= 0x7e; code++) {
    const ch = String.fromCharCode(code);
    byteToUnicode.set(code, ch);
    unicodeToCode.set(ch, code);
  }
  for (let code = 0x80; code <= 0xff; code++) {
    const mapped = MACROMAN_HIGH_BYTES[code - 0x80];
    if (mapped !== undefined) {
      const ch = String.fromCodePoint(mapped);
      byteToUnicode.set(code, ch);
      if (!unicodeToCode.has(ch)) unicodeToCode.set(ch, code);
    }
  }
  return { byteToUnicode, unicodeToCode };
}

const WINANSI_TABLES = buildWinAnsiTables();
const MACROMAN_TABLES = buildMacRomanTables();

function resolveGlyphNameToUnicode(glyphName: string): string | null {
  const clean = glyphName.replace(/^\//, "");
  if (clean.length === 1 && /^[A-Za-z]$/.test(clean)) {
    return clean;
  }
  if (GLYPH_NAME_TO_UNICODE[clean]) {
    return GLYPH_NAME_TO_UNICODE[clean];
  }
  // Support uniXXXX / uXXXX Adobe glyph names
  const uniMatch = clean.match(/^uni([0-9A-Fa-f]{4})$/);
  if (uniMatch) {
    return String.fromCodePoint(parseInt(uniMatch[1], 16));
  }
  const uMatch = clean.match(/^u([0-9A-Fa-f]{4,6})$/);
  if (uMatch) {
    return String.fromCodePoint(parseInt(uMatch[1], 16));
  }
  return null;
}

/**
 * Decodes a UTF-16BE hex string from a PDF ToUnicode CMap into a Unicode string.
 */
function decodeHexToUnicode(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length === 0) return "";
  if (clean.length <= 2) {
    const cp = parseInt(clean, 16);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
  }
  let result = "";
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const unit = parseInt(clean.slice(i, i + 4), 16);
    result += String.fromCharCode(unit);
  }
  return result;
}

/**
 * Parses a /ToUnicode CMap stream into code -> Unicode string mappings.
 */
export function parseToUnicodeCMap(cmapText: string): {
  byteToUnicode: Map<number, string>;
  unicodeToCode: Map<string, number>;
  isTwoByte: boolean;
} {
  const byteToUnicode = new Map<number, string>();
  const unicodeToCode = new Map<string, number>();
  let isTwoByte = false;

  // Match beginbfchar ... endbfchar sections
  const bfcharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let sectionMatch: RegExpExecArray | null;
  while ((sectionMatch = bfcharRegex.exec(cmapText)) !== null) {
    const body = sectionMatch[1];
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairRegex.exec(body)) !== null) {
      const srcHex = pairMatch[1];
      const dstHex = pairMatch[2];
      if (srcHex.length > 2) isTwoByte = true;
      const code = parseInt(srcHex, 16);
      const uni = decodeHexToUnicode(dstHex);
      if (uni.length > 0 && Number.isFinite(code)) {
        byteToUnicode.set(code, uni);
        if (!unicodeToCode.has(uni)) unicodeToCode.set(uni, code);
      }
    }
  }

  // Match beginbfrange ... endbfrange sections
  const bfrangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((sectionMatch = bfrangeRegex.exec(cmapText)) !== null) {
    const body = sectionMatch[1];
    const rangeRegex =
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
    let rangeMatch: RegExpExecArray | null;
    while ((rangeMatch = rangeRegex.exec(body)) !== null) {
      const startHex = rangeMatch[1];
      const endHex = rangeMatch[2];
      if (startHex.length > 2 || endHex.length > 2) isTwoByte = true;

      const startCode = parseInt(startHex, 16);
      const endCode = parseInt(endHex, 16);
      if (!Number.isFinite(startCode) || !Number.isFinite(endCode) || endCode < startCode) {
        continue;
      }

      // Guard against pathological ranges
      const maxSpan = Math.min(endCode - startCode, 4096);

      if (rangeMatch[3] !== undefined) {
        // Sequential Unicode codepoints starting at base
        const dstStartHex = rangeMatch[3];
        let baseCodePoint = parseInt(dstStartHex, 16);
        if (dstStartHex.length <= 4) {
          for (let offset = 0; offset <= maxSpan; offset++) {
            const code = startCode + offset;
            const uni = String.fromCharCode(baseCodePoint);
            byteToUnicode.set(code, uni);
            if (!unicodeToCode.has(uni)) unicodeToCode.set(uni, code);
            baseCodePoint++;
          }
        }
      } else if (rangeMatch[4] !== undefined) {
        // Array of explicit hex targets
        const targetHexMatches = rangeMatch[4].match(/<([0-9A-Fa-f]+)>/g) || [];
        for (let offset = 0; offset <= maxSpan && offset < targetHexMatches.length; offset++) {
          const hexVal = targetHexMatches[offset].slice(1, -1);
          const code = startCode + offset;
          const uni = decodeHexToUnicode(hexVal);
          if (uni.length > 0) {
            byteToUnicode.set(code, uni);
            if (!unicodeToCode.has(uni)) unicodeToCode.set(uni, code);
          }
        }
      }
    }
  }

  return { byteToUnicode, unicodeToCode, isTwoByte };
}

function decodePdfStreamToLatin1(streamObj: PDFStream): string {
  let bytes: Uint8Array;
  if (streamObj instanceof PDFRawStream) {
    bytes = decodePDFRawStream(streamObj).decode();
  } else if ("getUnencodedContents" in streamObj && typeof (streamObj as { getUnencodedContents?: () => Uint8Array }).getUnencodedContents === "function") {
    bytes = (streamObj as { getUnencodedContents: () => Uint8Array }).getUnencodedContents();
  } else {
    bytes = streamObj.getContents();
  }

  let out = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    out += String.fromCharCode(...slice);
  }
  return out;
}

/**
 * Inspects a PDF /Resources dictionary's /Font entries (with optional parent fallback
 * for nested Form XObjects) to build encoding metadata and glyph tables.
 */
export function inspectFontsFromResources(
  resources: PDFDict | undefined,
  inheritedFonts?: Map<string, FontResourceInfo>
): Map<string, FontResourceInfo> {
  const result = new Map<string, FontResourceInfo>(inheritedFonts ?? []);
  if (!resources) return result;

  const fontDict = resources.lookupMaybe(PDFName.of("Font"), PDFDict);
  if (!fontDict) return result;

  const context = fontDict.context;

  for (const [keyName, val] of fontDict.entries()) {
    const fontKey = keyName.decodeText().replace(/^\//, "");
    const fDict = context.lookupMaybe(val, PDFDict);
    if (!fDict) continue;

    const subtypeObj = fDict.lookupMaybe(PDFName.of("Subtype"), PDFName);
    const subtype = subtypeObj ? subtypeObj.decodeText().replace(/^\//, "") : "Unknown";

    const baseFontObj = fDict.lookupMaybe(PDFName.of("BaseFont"), PDFName);
    const baseFont = baseFontObj ? baseFontObj.decodeText().replace(/^\//, "") : fontKey;

    const isSubset = /^[A-Z]{6}\+/.test(baseFont);
    const cleanBase = isSubset ? baseFont.slice(7) : baseFont;
    const isStandard14 = !isSubset && STANDARD_14_NAMES.has(cleanBase);

    let encodingKind: PdfFontEncodingKind = "unknown";
    let byteToUnicode = new Map<number, string>();
    let unicodeToCode = new Map<string, number>();
    let isTwoByteCID = subtype === "Type0";
    let hasToUnicode = false;

    if (subtype === "Type3") {
      encodingKind = "type3";
    } else {
      // Check Encoding entry
      const encRaw = fDict.lookup(PDFName.of("Encoding"));
      if (encRaw instanceof PDFName) {
        const encName = encRaw.decodeText().replace(/^\//, "");
        if (encName === "WinAnsiEncoding") {
          encodingKind = "winansi";
          byteToUnicode = new Map(WINANSI_TABLES.byteToUnicode);
          unicodeToCode = new Map(WINANSI_TABLES.unicodeToCode);
        } else if (encName === "MacRomanEncoding") {
          encodingKind = "macroman";
          byteToUnicode = new Map(MACROMAN_TABLES.byteToUnicode);
          unicodeToCode = new Map(MACROMAN_TABLES.unicodeToCode);
        } else if (encName === "StandardEncoding") {
          encodingKind = "standard";
          byteToUnicode = new Map(WINANSI_TABLES.byteToUnicode);
          unicodeToCode = new Map(WINANSI_TABLES.unicodeToCode);
        } else if (encName === "Identity-H" || encName === "Identity-V") {
          encodingKind = "identity";
          isTwoByteCID = true;
        }
      } else if (encRaw instanceof PDFDict) {
        encodingKind = "differences";
        const baseEnc = encRaw.lookupMaybe(PDFName.of("BaseEncoding"), PDFName);
        const baseName = baseEnc ? baseEnc.decodeText().replace(/^\//, "") : "WinAnsiEncoding";
        const baseTables =
          baseName === "MacRomanEncoding" ? MACROMAN_TABLES : WINANSI_TABLES;
        byteToUnicode = new Map(baseTables.byteToUnicode);
        unicodeToCode = new Map(baseTables.unicodeToCode);

        const diffs = encRaw.lookupMaybe(PDFName.of("Differences"), PDFArray);
        if (diffs) {
          let currentCode = 0;
          for (let i = 0; i < diffs.size(); i++) {
            const item = diffs.lookup(i);
            if (item instanceof PDFNumber) {
              currentCode = item.asNumber();
            } else if (item instanceof PDFName) {
              const glyphStr = resolveGlyphNameToUnicode(item.decodeText());
              if (glyphStr !== null) {
                byteToUnicode.set(currentCode, glyphStr);
                unicodeToCode.set(glyphStr, currentCode);
              }
              currentCode++;
            }
          }
        }
      } else if (isStandard14 && cleanBase !== "Symbol" && cleanBase !== "ZapfDingbats") {
        // Default encoding for Latin Standard14 fonts supports ASCII/WinAnsi cleanly
        encodingKind = "standard";
        byteToUnicode = new Map(WINANSI_TABLES.byteToUnicode);
        unicodeToCode = new Map(WINANSI_TABLES.unicodeToCode);
      }

      // Check ToUnicode CMap (overrides or supplements tables for matching and CID lookup)
      const toUnicodeStream = fDict.lookupMaybe(PDFName.of("ToUnicode"), PDFStream);
      if (toUnicodeStream) {
        try {
          const cmapText = decodePdfStreamToLatin1(toUnicodeStream);
          const parsed = parseToUnicodeCMap(cmapText);
          if (parsed.byteToUnicode.size > 0) {
            hasToUnicode = true;
            if (parsed.isTwoByte) isTwoByteCID = true;
            if (subtype === "Type0" || isSubset) {
              encodingKind = "tounicode";
              byteToUnicode = parsed.byteToUnicode;
              unicodeToCode = parsed.unicodeToCode;
            } else {
              // Merge CMap entries for decoding accuracy
              for (const [k, v] of parsed.byteToUnicode.entries()) {
                byteToUnicode.set(k, v);
              }
              for (const [u, k] of parsed.unicodeToCode.entries()) {
                if (!unicodeToCode.has(u)) unicodeToCode.set(u, k);
              }
            }
          }
        } catch {
          // Ignore malformed ToUnicode stream and continue safely
        }
      }
    }

    // Extract optional /FirstChar, /LastChar, /Widths for single-byte fonts
    const firstCharNum = fDict.lookupMaybe(PDFName.of("FirstChar"), PDFNumber)?.asNumber();
    const lastCharNum = fDict.lookupMaybe(PDFName.of("LastChar"), PDFNumber)?.asNumber();
    const widthsArr = fDict.lookupMaybe(PDFName.of("Widths"), PDFArray);
    let widths: number[] | undefined;
    if (widthsArr) {
      widths = [];
      for (let i = 0; i < widthsArr.size(); i++) {
        const w = widthsArr.lookup(i);
        widths.push(w instanceof PDFNumber ? w.asNumber() : 0);
      }
    }

    result.set(fontKey, {
      fontKey,
      baseFont,
      subtype,
      isSubset,
      isStandard14,
      encodingKind,
      hasToUnicode,
      isTwoByteCID,
      byteToUnicode,
      unicodeToCode,
      firstChar: firstCharNum,
      lastChar: lastCharNum,
      widths,
    });
  }

  return result;
}

/**
 * Inspects a PDFPageLeaf's inherited /Resources /Font dictionary to build encoding
 * metadata and glyph tables for every font referenced in the page content stream.
 */
export function inspectPageFonts(pageLeaf: PDFPageLeaf): Map<string, FontResourceInfo> {
  return inspectFontsFromResources(pageLeaf.Resources());
}

/**
 * Decodes raw byte values from a PDF literal/hex string operator using font metadata.
 */
export function decodePdfStringBytes(
  bytes: number[],
  fontInfo?: FontResourceInfo | null
): string {
  if (bytes.length === 0) return "";

  if (fontInfo?.isTwoByteCID && fontInfo.byteToUnicode.size > 0) {
    let out = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const cid = (bytes[i] << 8) | bytes[i + 1];
      out += fontInfo.byteToUnicode.get(cid) ?? "";
    }
    return out;
  }

  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (fontInfo && fontInfo.byteToUnicode.size > 0) {
      const mapped = fontInfo.byteToUnicode.get(b);
      if (mapped !== undefined) {
        out += mapped;
        continue;
      }
    }
    // Fallback to printable WinAnsi/Latin1
    if (b >= 0x80 && b <= 0x9f && WINANSI_0X80_TO_0X9F[b] !== undefined) {
      out += String.fromCodePoint(WINANSI_0X80_TO_0X9F[b]);
    } else if (b >= 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

/**
 * Validates whether a replacement text string can be encoded without missing glyphs
 * or silent corruption using the target font.
 */
export function validateTextForFont(
  newText: string,
  fontInfo: FontResourceInfo | null
): FontTextValidationResult {
  if (!fontInfo) {
    return {
      valid: false,
      missingChars: [],
      reason: "Font dictionary could not be resolved for this text block.",
    };
  }

  if (fontInfo.subtype === "Type3" || fontInfo.encodingKind === "type3") {
    return {
      valid: false,
      missingChars: [],
      reason: "Type3 bitmap/vector fonts are not supported for direct text editing.",
    };
  }

  if (fontInfo.baseFont === "Symbol" || fontInfo.baseFont === "ZapfDingbats") {
    return {
      valid: false,
      missingChars: [],
      reason: `Symbol font "${fontInfo.baseFont}" uses non-Latin glyph codes and cannot be safely rewritten with plain text.`,
    };
  }

  if (fontInfo.encodingKind === "unknown" || (fontInfo.encodingKind === "identity" && !fontInfo.hasToUnicode)) {
    return {
      valid: false,
      missingChars: [],
      reason: `Font "${fontInfo.baseFont}" uses a custom encoding without Unicode character mappings.`,
    };
  }

  const missingChars: string[] = [];
  const chars = Array.from(newText);

  for (const ch of chars) {
    if (ch === "\n" || ch === "\r") continue;

    const code = fontInfo.unicodeToCode.get(ch);
    if (code === undefined) {
      if (!missingChars.includes(ch)) missingChars.push(ch);
      continue;
    }

    // For embedded non-Standard14 single-byte fonts with explicit FirstChar/LastChar/Widths,
    // verify the character code actually has a glyph entry when subsetted.
    if (fontInfo.isSubset && !fontInfo.isTwoByteCID) {
      if (
        fontInfo.firstChar !== undefined &&
        fontInfo.lastChar !== undefined &&
        (code < fontInfo.firstChar || code > fontInfo.lastChar)
      ) {
        if (!missingChars.includes(ch)) missingChars.push(ch);
        continue;
      }
      if (
        fontInfo.widths &&
        fontInfo.firstChar !== undefined &&
        fontInfo.widths[code - fontInfo.firstChar] === 0 &&
        ch !== " "
      ) {
        if (!missingChars.includes(ch)) missingChars.push(ch);
        continue;
      }
    }
  }

  if (missingChars.length > 0) {
    const preview = missingChars.slice(0, 5).map((c) => `'${c}'`).join(", ");
    const suffix = fontInfo.isSubset
      ? ` Font "${fontInfo.baseFont}" is a subset font that only embeds characters present in the original PDF (full font substitution arrives in Phase 7.3).`
      : ` Font encoding (${fontInfo.encodingKind}) does not support ${preview}.`;

    return {
      valid: false,
      missingChars,
      reason: `Cannot encode ${preview}.${suffix}`,
    };
  }

  return { valid: true, missingChars: [] };
}

/**
 * Encodes replacement string into PDF character byte codes for the given font.
 * Throws or returns null bytes if unsupported.
 */
export function encodeTextToPdfBytes(
  text: string,
  fontInfo: FontResourceInfo
): { linesBytes: number[][]; isTwoByteCID: boolean } {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const linesBytes: number[][] = [];

  for (const line of lines) {
    const bytes: number[] = [];
    for (const ch of Array.from(line)) {
      const code = fontInfo.unicodeToCode.get(ch);
      if (code === undefined) {
        throw new Error(
          `Character '${ch}' is not encodeable in font "${fontInfo.baseFont}".`
        );
      }
      if (fontInfo.isTwoByteCID) {
        bytes.push((code >> 8) & 0xff, code & 0xff);
      } else {
        bytes.push(code & 0xff);
      }
    }
    linesBytes.push(bytes);
  }

  return { linesBytes, isTwoByteCID: fontInfo.isTwoByteCID };
}

// Cache loaded Standard14 width lookup fonts lazily
const standardFontWidthCache = new Map<string, Font>();

function getStandardFontMetric(baseFont: string): Font | null {
  const clean = baseFont.replace(/^[A-Z]{6}\+/, "");
  if (standardFontWidthCache.has(clean)) {
    return standardFontWidthCache.get(clean)!;
  }
  const match = Object.values(FontNames).find((name) => name === clean);
  if (!match) return null;
  try {
    const f = Font.load(match);
    standardFontWidthCache.set(clean, f);
    return f;
  } catch {
    return null;
  }
}

/**
 * Estimates horizontal advance width in unscaled text-space units for a byte sequence
 * rendered with the given font (used to preserve sibling Tj positions in shared BT..ET blocks).
 */
export function computeTextAdvanceWidth(
  bytes: number[],
  fontInfo: FontResourceInfo | null,
  fontSize: number,
  charSpacing: number = 0,
  wordSpacing: number = 0,
  horizontalScaling: number = 100
): number {
  if (bytes.length === 0) return 0;

  let totalTextUnits = 0;
  const scaleFactor = horizontalScaling / 100;

  if (fontInfo?.isTwoByteCID) {
    // Heuristic fallback for CID width
    const glyphCount = Math.floor(bytes.length / 2);
    return glyphCount * 0.55 * fontSize * scaleFactor;
  }

  const stdFont = fontInfo ? getStandardFontMetric(fontInfo.baseFont) : null;

  for (let i = 0; i < bytes.length; i++) {
    const code = bytes[i];
    let widthThousandths = 500;

    if (
      fontInfo?.widths &&
      fontInfo.firstChar !== undefined &&
      code >= fontInfo.firstChar &&
      code - fontInfo.firstChar < fontInfo.widths.length
    ) {
      widthThousandths = fontInfo.widths[code - fontInfo.firstChar];
    } else if (stdFont) {
      const ch = fontInfo?.byteToUnicode.get(code) ?? String.fromCharCode(code);
      const cp = ch.codePointAt(0);
      let glyphName = ch;
      if (cp !== undefined && Encodings.WinAnsi.canEncodeUnicodeCodePoint(cp)) {
        glyphName = Encodings.WinAnsi.encodeUnicodeCodePoint(cp).name;
      } else if (ch === " ") {
        glyphName = "space";
      }
      const w = stdFont.getWidthOfGlyph(glyphName);
      if (typeof w === "number" && w > 0) {
        widthThousandths = w;
      }
    } else if (code === 0x20) {
      widthThousandths = 278;
    }

    let charAdvance = (widthThousandths / 1000) * fontSize + charSpacing;
    if (code === 0x20) {
      charAdvance += wordSpacing;
    }
    totalTextUnits += charAdvance * scaleFactor;
  }

  return totalTextUnits;
}
