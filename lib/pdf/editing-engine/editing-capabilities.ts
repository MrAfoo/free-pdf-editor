import { PDFPage } from "pdf-lib";
import { ExistingTextStyleEdit, PDFTextBlock } from "@/types/pdf";
import { getCachedSourcePdfDocument } from "./source-doc-cache";
import { validateTextWithFontStyle } from "@/lib/pdf/font-manager";
import {
  bytesToLatin1,
  extractPageContentStreamBytes,
  extractStreamTextOps,
  getPageCropBoxOffset,
  parseContentStream,
} from "./content-stream-parser";
import { inspectPageFonts, validateTextForFont } from "./encoding";
import { extractPageImagesFromLeaf } from "./image-extractor";
import { locateTextBlockInStream } from "./text-locator";
import {
  EditingCapability,
  FontResourceInfo,
  PageContentAnalysis,
  StreamExtractionSummary,
  TextEditLocation,
} from "./types";

/**
 * Evaluates whether a located text block supports direct replacement, deletion, movement,
 * and typography styling without glyph corruption or unintended side effects.
 */
export function evaluateBlockCapability(
  location: TextEditLocation | null,
  summary: StreamExtractionSummary
): EditingCapability {
  if (!location) {
    let reason =
      "This text block could not be unambiguously matched to a top-level content stream operator.";
    if (summary.formXObjectCount > 0 && summary.textOps.length === 0) {
      reason = `Text is rendered inside an embedded Form XObject (${summary.invokedFormXObjects[0]}), which is unsupported for direct stream editing.`;
    } else if (summary.formXObjectCount > 0) {
      reason =
        "This text may reside inside an embedded Form XObject or complex vector sequence and cannot be safely edited yet.";
    }
    return {
      canEditText: false,
      canDelete: false,
      canMove: false,
      canStyle: false,
      mode: "unsupported",
      reason,
      location: null,
    };
  }

  const fontInfo: FontResourceInfo | null = location.fontInfo;
  const detectedColorHex =
    location.matchedOps[0]?.stateBefore.fillColorHex || "#000000";

  if (!fontInfo) {
    return {
      canEditText: false,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      detectedColorHex,
      fontWarning:
        "Original font resource could not be resolved. Substitute a font in Style controls to edit characters cleanly.",
      fontInfo: null,
      location,
    };
  }

  if (fontInfo.subtype === "Type3" || fontInfo.encodingKind === "type3") {
    return {
      canEditText: false,
      useReplacementFontOnEdit: true,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      detectedColorHex,
      fontWarning:
        "The embedded Type 3 font needs a replacement font when you edit this text.",
      fontInfo,
      location,
    };
  }

  if (location.matchedOps.some((op) => op.fontKey !== fontInfo.fontKey)) {
    return {
      canEditText: false,
      useReplacementFontOnEdit: true,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      detectedColorHex,
      fontWarning: "This line uses multiple fonts. Editing it will use a single replacement font.",
      fontInfo,
      location,
    };
  }

  if (
    fontInfo.baseFont === "Symbol" ||
    fontInfo.baseFont === "ZapfDingbats" ||
    fontInfo.encodingKind === "unknown" ||
    (fontInfo.encodingKind === "identity" && !fontInfo.hasToUnicode)
  ) {
    return {
      canEditText: false,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      detectedColorHex,
      fontWarning: `Font "${fontInfo.baseFont}" uses custom glyph encoding without reversible Unicode tables. Substitute a font in Style controls to rewrite characters cleanly.`,
      fontInfo,
      location,
    };
  }

  // Subsetted fonts (e.g. "BAAAAA+Calibri") may only encode characters already present in the PDF
  if (fontInfo.isSubset || fontInfo.isTwoByteCID) {
    return {
      canEditText: true,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "direct",
      detectedColorHex,
      fontWarning: `Subset font "${fontInfo.baseFont}" embeds only limited characters. Use "Substitute Font" if adding new characters.`,
      fontInfo,
      location,
    };
  }

  // Validate baseline capability with a standard ASCII sample character
  const probe = validateTextForFont("A", fontInfo);
  if (!probe.valid && fontInfo.unicodeToCode.size === 0) {
    return {
      canEditText: false,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      detectedColorHex,
      fontWarning: probe.reason,
      fontInfo,
      location,
    };
  }

  return {
    canEditText: true,
    canDelete: true,
    canMove: true,
    canStyle: true,
    mode: "direct",
    detectedColorHex,
    fontInfo,
    location,
  };
}

/**
 * Validates whether a candidate replacement string is safe for a given block capability,
 * factoring in any active Phase 7.3 font substitution.
 */
export function validateReplacementForCapability(
  newText: string,
  capability: EditingCapability | undefined,
  styleOverride?: ExistingTextStyleEdit | null
): { valid: boolean; message?: string } {
  if (styleOverride && (styleOverride.fontFamily || styleOverride.customFontId)) {
    return validateTextWithFontStyle(
      {
        fontFamily: styleOverride.fontFamily || "Helvetica",
        isBold: styleOverride.isBold,
        isItalic: styleOverride.isItalic,
        customFontId: styleOverride.customFontId,
      },
      newText
    );
  }

  if (!capability) {
    return { valid: true };
  }
  if (!capability.canEditText) {
    return {
      valid: false,
      message:
        capability.fontWarning ||
        capability.reason ||
        "Text replacement is not supported for this block.",
    };
  }
  if (!capability.fontInfo) {
    return {
      valid: false,
      message: "Missing font encoding table for replacement text.",
    };
  }
  const res = validateTextForFont(newText, capability.fontInfo);
  if (!res.valid) {
    return { valid: false, message: res.reason };
  }
  return { valid: true };
}

function computeTextCapabilitiesForPage(
  page: PDFPage,
  blocks: PDFTextBlock[]
): Record<string, EditingCapability> {
  const result: Record<string, EditingCapability> = {};
  if (blocks.length === 0) return result;

  const fontMap = inspectPageFonts(page.node);
  const streamBytes = extractPageContentStreamBytes(page.node);
  const rawStreamText = bytesToLatin1(streamBytes);
  const parsed = parseContentStream(rawStreamText);
  const summary = extractStreamTextOps(parsed, fontMap, page.node);
  const cropBoxOffset = getPageCropBoxOffset(page.node);

  for (const block of blocks) {
    const location = locateTextBlockInStream(
      block,
      summary.textOps,
      fontMap,
      cropBoxOffset
    );
    result[block.id] = evaluateBlockCapability(location, summary);
  }

  return result;
}

/**
 * Analyzes all extracted PDFTextBlocks on a page against its actual PDF content stream
 * (non-destructively; never mutates rawBytes) and returns a capability map keyed by block.id.
 */
export async function analyzePageTextCapabilities(
  rawBytes: Uint8Array,
  pageIndex: number,
  blocks: PDFTextBlock[]
): Promise<Record<string, EditingCapability>> {
  const result: Record<string, EditingCapability> = {};
  if (!rawBytes || rawBytes.byteLength === 0 || blocks.length === 0) {
    return result;
  }

  const pdfDoc = await getCachedSourcePdfDocument(rawBytes);
  const pages = pdfDoc.getPages();
  if (pageIndex < 0 || pageIndex >= pages.length) {
    for (const block of blocks) {
      result[block.id] = {
        canEditText: false,
        canDelete: false,
        canMove: false,
        canStyle: false,
        mode: "unsupported",
        reason: "Page index out of bounds in PDF binary.",
      };
    }
    return result;
  }

  return computeTextCapabilitiesForPage(pages[pageIndex], blocks);
}

/**
 * Inspects a single PDF page in one pass, returning BOTH text editing capabilities
 * and all painted embedded images (including nested Form XObjects).
 */
export async function analyzePageContent(
  rawBytes: Uint8Array,
  pageIndex: number,
  blocks: PDFTextBlock[]
): Promise<PageContentAnalysis> {
  if (!rawBytes || rawBytes.byteLength === 0) {
    return { capabilitiesByBlockId: {}, images: [] };
  }

  const pdfDoc = await getCachedSourcePdfDocument(rawBytes);
  const pages = pdfDoc.getPages();
  if (pageIndex < 0 || pageIndex >= pages.length) {
    const outOfBounds: Record<string, EditingCapability> = {};
    for (const block of blocks) {
      outOfBounds[block.id] = {
        canEditText: false,
        canDelete: false,
        canMove: false,
        canStyle: false,
        mode: "unsupported",
        reason: "Page index out of bounds in PDF binary.",
      };
    }
    return { capabilitiesByBlockId: outOfBounds, images: [] };
  }

  const page = pages[pageIndex];
  const capabilitiesByBlockId = computeTextCapabilitiesForPage(page, blocks);
  const { imageItems } = extractPageImagesFromLeaf(page.node, pageIndex);

  return {
    capabilitiesByBlockId,
    images: imageItems,
  };
}

