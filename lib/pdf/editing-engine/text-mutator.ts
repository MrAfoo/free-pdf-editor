import { degrees, PDFDocument, PDFFont, PDFPage } from "pdf-lib";
import { ExistingTextEdit, ExistingTextStyleEdit } from "@/types/pdf";
import { hexToRgb } from "@/lib/pdf/annotations";
import { embedFontForStyle } from "@/lib/pdf/font-manager";
import {
  bytesToLatin1,
  extractPageContentStreamBytes,
  extractStreamTextOps,
  getPageCropBoxOffset,
  inverseTransformDelta,
  multiplyMatrices,
  parseContentStream,
} from "./content-stream-parser";
import {
  applyStreamPatches,
  buildTextShowSequence,
  formatPdfNumber,
  formatTmOperator,
  writePageContentStream,
} from "./content-stream-writer";
import { evaluateBlockCapability } from "./editing-capabilities";
import {
  encodeTextToPdfBytes,
  inspectPageFonts,
  validateTextForFont,
} from "./encoding";
import { locateTextBlockInStream } from "./text-locator";
import {
  ContentStreamOperator,
  ExtractedStreamTextOp,
  FontResourceInfo,
  Matrix2D,
  StreamPatch,
  TextEditLocation,
  TextEditResult,
} from "./types";

export interface FontSubstitutionOverride {
  fontKey: string;
  pdfFont: PDFFont;
}

const FILL_COLOR_OPERATORS = new Set(["rg", "g", "k", "sc", "scn"]);

/**
 * Computes the inverse of an invertible 2D affine matrix [a, b, c, d, e, f].
 */
export function invertMatrix2D(m: Matrix2D): Matrix2D {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-8) {
    return [1, 0, 0, 1, 0, 0];
  }
  const invDet = 1 / det;
  const ia = d * invDet;
  const ib = -b * invDet;
  const ic = -c * invDet;
  const id = a * invDet;
  const ie = (c * f - d * e) * invDet;
  const ifVal = (b * e - a * f) * invDet;
  return [ia, ib, ic, id, ie, ifVal];
}

function findNextDependentSiblingOp(
  lastMatchedOp: ExtractedStreamTextOp,
  matchedIndices: Set<number>,
  textOps: ExtractedStreamTextOp[]
): ExtractedStreamTextOp | null {
  const pos = textOps.findIndex(
    (o) => o.operatorIndex === lastMatchedOp.operatorIndex
  );
  if (pos === -1 || pos + 1 >= textOps.length) return null;
  const next = textOps[pos + 1];
  if (
    next.btBlockIndex === lastMatchedOp.btBlockIndex &&
    !matchedIndices.has(next.operatorIndex) &&
    next.dependsOnPrevAdvance
  ) {
    return next;
  }
  return null;
}

function buildDeletionReplacementForSharedOp(
  astOp: ContentStreamOperator
): string {
  if (astOp.operator === "'") {
    return "T*";
  }
  if (astOp.operator === '"') {
    const aw = astOp.operands[0]?.raw ?? "0";
    const ac = astOp.operands[1]?.raw ?? "0";
    return `${aw} Tw ${ac} Tc T*`;
  }
  return "";
}

function extractRawTextShowFromOp(
  rawText: string,
  astOp: ContentStreamOperator
): string {
  if (astOp.operator === "'") {
    const strRaw = astOp.operands[0]?.raw ?? "()";
    return `${strRaw} Tj`;
  }
  if (astOp.operator === '"') {
    const strRaw = astOp.operands[2]?.raw ?? "()";
    return `${strRaw} Tj`;
  }
  return rawText.slice(astOp.startOffset, astOp.endOffset);
}

/**
 * Checks whether an edit contains any pending Phase 7.3 typography modifications.
 */
export function hasStyleChanges(
  style: ExistingTextStyleEdit | undefined,
  originalFontSize: number
): boolean {
  if (!style) return false;
  return Boolean(
    style.fontFamily ||
      style.customFontId ||
      style.color ||
      style.isBold !== undefined ||
      style.isItalic !== undefined ||
      (style.fontSize !== undefined &&
        Math.abs(style.fontSize - originalFontSize) > 0.05)
  );
}

/**
 * Encodes multi-line text with an embedded pdf-lib PDFFont into valid Tj/Td operators.
 */
function buildPdfFontShowSequence(
  text: string,
  pdfFont: PDFFont,
  lineHeight: number
): string {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length === 0) return "<> Tj";

  const stepY = formatPdfNumber(-Math.abs(lineHeight || 14));
  const parts: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      parts.push(`0 ${stepY} Td`);
    }
    const encoded = pdfFont.encodeText(lines[i]);
    parts.push(`${encoded.toString()} Tj`);
  }
  return parts.join("\n");
}

function buildRgbFillCommand(hexColor: string, renderingMode: number): string {
  const { r, g, b } = hexToRgb(hexColor);
  const fill = `${formatPdfNumber(r)} ${formatPdfNumber(g)} ${formatPdfNumber(b)} rg`;
  if (renderingMode === 1 || renderingMode === 2) {
    const stroke = `${formatPdfNumber(r)} ${formatPdfNumber(g)} ${formatPdfNumber(b)} RG`;
    return `${fill}\n${stroke}`;
  }
  return fill;
}

/**
 * Applies a single ExistingTextEdit (content replacement, deletion, movement,
 * and/or typography styling) onto a raw Latin1 content stream string.
 */
export function applySingleTextEditToRawStream(
  rawText: string,
  edit: ExistingTextEdit,
  fontMap: Map<string, FontResourceInfo>,
  pageNode?: PDFPage["node"],
  cropBoxOffset: { x: number; y: number } = { x: 0, y: 0 },
  fontSubstitution?: FontSubstitutionOverride
): { rawText: string; applied: boolean; warning?: string; error?: string } {
  const isDeleted = edit.isDeleted;
  const isReplaced = !isDeleted && edit.currentText !== edit.originalBlock.text;
  const isMoved =
    !isDeleted && (Math.abs(edit.deltaX) > 1e-3 || Math.abs(edit.deltaY) > 1e-3);
  const styleChanged =
    !isDeleted &&
    (Boolean(fontSubstitution) ||
      hasStyleChanges(edit.style, edit.originalBlock.style.fontSize));

  if (!isDeleted && !isReplaced && !isMoved && !styleChanged) {
    return { rawText, applied: false };
  }

  const parsed = parseContentStream(rawText);
  const summary = extractStreamTextOps(parsed, fontMap, pageNode);
  const location: TextEditLocation | null = locateTextBlockInStream(
    edit.originalBlock,
    summary.textOps,
    fontMap,
    cropBoxOffset
  );

  const capability = evaluateBlockCapability(location, summary);
  if (!location || capability.mode === "unsupported") {
    return {
      rawText,
      applied: false,
      error:
        capability.reason ||
        `Could not locate text block "${edit.originalBlock.text.slice(0, 30)}" in content stream.`,
    };
  }

  const matchedOps = [...location.matchedOps].sort(
    (a, b) => a.operatorIndex - b.operatorIndex
  );
  const matchedIndices = new Set(matchedOps.map((o) => o.operatorIndex));
  const firstOp = matchedOps[0];
  const lastOp = matchedOps[matchedOps.length - 1];
  const operators = parsed.operators;
  const patches: StreamPatch[] = [];

  if (isDeleted && !capability.canDelete) {
    return {
      rawText,
      applied: false,
      error: capability.reason || "Cannot delete this text block.",
    };
  }

  if (isMoved && !capability.canMove) {
    return {
      rawText,
      applied: false,
      error: capability.reason || "Cannot move this text block.",
    };
  }

  // Determine target typography state
  const targetFontKey = fontSubstitution?.fontKey ?? firstOp.fontKey;
  const scaleFactor =
    Math.abs(firstOp.fontSize) > 1e-4
      ? firstOp.effectiveFontSize / Math.abs(firstOp.fontSize)
      : 1;
  const validScale = scaleFactor > 1e-4 ? scaleFactor : 1;
  const desiredVisualSize =
    edit.style?.fontSize !== undefined
      ? Math.max(4, edit.style.fontSize)
      : firstOp.effectiveFontSize;
  const targetTfSize =
    edit.style?.fontSize !== undefined
      ? (Math.sign(firstOp.fontSize || 1) || 1) * (desiredVisualSize / validScale)
      : firstOp.fontSize;

  const hasFontSizeOverride =
    edit.style?.fontSize !== undefined &&
    Math.abs(edit.style.fontSize - firstOp.effectiveFontSize) > 0.05;
  const hasColorOverride = Boolean(edit.style?.color);
  const targetColorCmd = edit.style?.color
    ? buildRgbFillCommand(edit.style.color, firstOp.stateBefore.renderingMode)
    : firstOp.stateBefore.fillColorCommand;

  const lineHeight =
    hasFontSizeOverride
      ? desiredVisualSize * 1.2
      : firstOp.stateBefore.leading > 0
      ? firstOp.stateBefore.leading
      : Math.max(8, desiredVisualSize * 1.2);

  // Build re-encoded text sequence if text changed OR font was substituted
  const mustRewriteTextShow = isReplaced || Boolean(fontSubstitution);
  let encodedReplacementSeq = "";

  if (!isDeleted && mustRewriteTextShow) {
    if (fontSubstitution) {
      encodedReplacementSeq = buildPdfFontShowSequence(
        edit.currentText,
        fontSubstitution.pdfFont,
        lineHeight
      );
    } else {
      if (!capability.canEditText || !location.fontInfo) {
        return {
          rawText,
          applied: false,
          error:
            capability.fontWarning ||
            capability.reason ||
            "Character replacement is not supported for this font.",
        };
      }

      const validation = validateTextForFont(edit.currentText, location.fontInfo);
      if (!validation.valid) {
        return {
          rawText,
          applied: false,
          error: validation.reason,
        };
      }

      const { linesBytes, isTwoByteCID } = encodeTextToPdfBytes(
        edit.currentText,
        location.fontInfo
      );
      encodedReplacementSeq = buildTextShowSequence(
        linesBytes,
        isTwoByteCID,
        lineHeight
      );
    }
  }

  // Pin immediate following sibling op inside shared BT..ET if it relied on cursor advance
  const addSiblingAnchorIfNeeded = () => {
    const nextSibling = findNextDependentSiblingOp(
      lastOp,
      matchedIndices,
      summary.textOps
    );
    if (nextSibling) {
      const nextAst = operators[nextSibling.operatorIndex];
      patches.push({
        startOffset: nextAst.startOffset,
        endOffset: nextAst.startOffset,
        replacement: `${formatTmOperator(nextSibling.stateBefore.tm)}\n`,
      });
    }
  };

  // --- DELETE ---
  if (isDeleted) {
    if (!location.btBlockSharedWithOtherText && firstOp.btBlockIndex >= 0) {
      const startBt = operators[firstOp.btStartOpIndex];
      const endBt = operators[firstOp.btEndOpIndex];
      patches.push({
        startOffset: startBt.startOffset,
        endOffset: endBt.endOffset,
        replacement: "",
      });
    } else {
      for (const mOp of matchedOps) {
        const astOp = operators[mOp.operatorIndex];
        patches.push({
          startOffset: astOp.startOffset,
          endOffset: astOp.endOffset,
          replacement: buildDeletionReplacementForSharedOp(astOp),
        });
      }
      addSiblingAnchorIfNeeded();
    }

    return {
      rawText: applyStreamPatches(rawText, patches),
      applied: true,
    };
  }

  // --- EXTRACT TO ISOLATED q BT..ET Q IF SHARED BT..ET HAS MOVE OR STYLE CHANGE ---
  if (
    (isMoved || Boolean(fontSubstitution) || hasFontSizeOverride || hasColorOverride) &&
    (location.btBlockSharedWithOtherText || firstOp.btBlockIndex < 0)
  ) {
    // 1. Remove original matched ops from shared BT block without disturbing siblings
    for (const mOp of matchedOps) {
      const astOp = operators[mOp.operatorIndex];
      patches.push({
        startOffset: astOp.startOffset,
        endOffset: astOp.endOffset,
        replacement: buildDeletionReplacementForSharedOp(astOp),
      });
    }
    addSiblingAnchorIfNeeded();

    // 2. Append an isolated q BT ... ET Q block with updated coordinates and styles
    const snap = firstOp.stateBefore;
    const invEndCtm = invertMatrix2D(summary.endOfStreamCtm);
    const shiftedFirstEff: Matrix2D = [
      firstOp.effectiveMatrix[0],
      firstOp.effectiveMatrix[1],
      firstOp.effectiveMatrix[2],
      firstOp.effectiveMatrix[3],
      firstOp.effectiveMatrix[4] + edit.deltaX,
      firstOp.effectiveMatrix[5] + edit.deltaY,
    ];
    const targetTmFirst = multiplyMatrices(shiftedFirstEff, invEndCtm);

    const lines: string[] = [];
    lines.push("");
    lines.push("q");
    if (targetColorCmd) {
      lines.push(targetColorCmd);
    }
    lines.push("BT");
    if (targetFontKey) {
      lines.push(`/${targetFontKey} ${formatPdfNumber(targetTfSize)} Tf`);
    }
    if (snap.charSpacing !== 0) {
      lines.push(`${formatPdfNumber(snap.charSpacing)} Tc`);
    }
    if (snap.wordSpacing !== 0) {
      lines.push(`${formatPdfNumber(snap.wordSpacing)} Tw`);
    }
    if (snap.horizontalScaling !== 100) {
      lines.push(`${formatPdfNumber(snap.horizontalScaling)} Tz`);
    }
    if (snap.leading !== 0) {
      lines.push(`${formatPdfNumber(snap.leading)} TL`);
    }
    if (snap.textRise !== 0) {
      lines.push(`${formatPdfNumber(snap.textRise)} Ts`);
    }
    if (snap.renderingMode !== 0) {
      lines.push(`${formatPdfNumber(snap.renderingMode)} Tr`);
    }
    lines.push(formatTmOperator(targetTmFirst));

    if (mustRewriteTextShow) {
      lines.push(encodedReplacementSeq);
    } else {
      for (let k = 0; k < matchedOps.length; k++) {
        const frag = matchedOps[k];
        if (k > 0) {
          const fragShiftedEff: Matrix2D = [
            frag.effectiveMatrix[0],
            frag.effectiveMatrix[1],
            frag.effectiveMatrix[2],
            frag.effectiveMatrix[3],
            frag.effectiveMatrix[4] + edit.deltaX,
            frag.effectiveMatrix[5] + edit.deltaY,
          ];
          lines.push(formatTmOperator(multiplyMatrices(fragShiftedEff, invEndCtm)));
        }
        const astFrag = operators[frag.operatorIndex];
        lines.push(extractRawTextShowFromOp(rawText, astFrag));
      }
    }

    lines.push("ET");
    lines.push("Q");

    patches.push({
      startOffset: rawText.length,
      endOffset: rawText.length,
      replacement: lines.join("\n"),
    });

    return {
      rawText: applyStreamPatches(rawText, patches),
      applied: true,
    };
  }

  // --- ISOLATED BT..ET IN-PLACE UPDATES (Move, Replace, Font/Size/Color) ---
  if (isMoved) {
    const localDelta = inverseTransformDelta(
      edit.deltaX,
      edit.deltaY,
      firstOp.stateBefore.ctm
    );

    const patchedOpIndices = new Set<number>();

    const patchPositionOp = (
      posOpIndex: number,
      mOp: ExtractedStreamTextOp
    ): boolean => {
      if (patchedOpIndices.has(posOpIndex)) return false;
      const posAst = operators[posOpIndex];
      if (!posAst) return false;

      if (posAst.operator === "Tm" && posAst.operands.length >= 6) {
        const op4 = posAst.operands[4];
        const op5 = posAst.operands[5];
        const oldE = op4.type === "number" ? (op4.value as number) : 0;
        const oldF = op5.type === "number" ? (op5.value as number) : 0;
        const newE = formatPdfNumber(oldE + localDelta.dx);
        const newF = formatPdfNumber(oldF + localDelta.dy);
        patches.push({
          startOffset: op4.startOffset,
          endOffset: op5.endOffset,
          replacement: `${newE} ${newF}`,
        });
        patchedOpIndices.add(posOpIndex);
        return true;
      }

      if (
        (posAst.operator === "Td" || posAst.operator === "TD") &&
        posAst.operands.length >= 2
      ) {
        const effNoTranslate: Matrix2D = [
          mOp.effectiveMatrix[0],
          mOp.effectiveMatrix[1],
          mOp.effectiveMatrix[2],
          mOp.effectiveMatrix[3],
          0,
          0,
        ];
        const tdDelta = inverseTransformDelta(
          edit.deltaX,
          edit.deltaY,
          effNoTranslate
        );
        const op0 = posAst.operands[0];
        const op1 = posAst.operands[1];
        const oldTx = op0.type === "number" ? (op0.value as number) : 0;
        const oldTy = op1.type === "number" ? (op1.value as number) : 0;
        const newTx = formatPdfNumber(oldTx + tdDelta.dx);
        const newTy = formatPdfNumber(oldTy + tdDelta.dy);

        if (posAst.operator === "TD") {
          patches.push({
            startOffset: posAst.startOffset,
            endOffset: posAst.endOffset,
            replacement: `${formatPdfNumber(-oldTy)} TL ${newTx} ${newTy} Td`,
          });
        } else {
          patches.push({
            startOffset: op0.startOffset,
            endOffset: op1.endOffset,
            replacement: `${newTx} ${newTy}`,
          });
        }
        patchedOpIndices.add(posOpIndex);
        return true;
      }

      return false;
    };

    const posHandled =
      firstOp.precedingPositionOpIndex !== null &&
      patchPositionOp(firstOp.precedingPositionOpIndex, firstOp);

    if (!posHandled) {
      const shiftedEff: Matrix2D = [
        firstOp.effectiveMatrix[0],
        firstOp.effectiveMatrix[1],
        firstOp.effectiveMatrix[2],
        firstOp.effectiveMatrix[3],
        firstOp.effectiveMatrix[4] + edit.deltaX,
        firstOp.effectiveMatrix[5] + edit.deltaY,
      ];
      const newTm = multiplyMatrices(
        shiftedEff,
        invertMatrix2D(firstOp.stateBefore.ctm)
      );
      const firstAst = operators[firstOp.operatorIndex];
      patches.push({
        startOffset: firstAst.startOffset,
        endOffset: firstAst.startOffset,
        replacement: `${formatTmOperator(newTm)}\n`,
      });
    }

    if (!mustRewriteTextShow && matchedOps.length > 1) {
      for (let k = 1; k < matchedOps.length; k++) {
        const frag = matchedOps[k];
        if (frag.precedingPositionOpIndex !== null) {
          const pAst = operators[frag.precedingPositionOpIndex];
          if (pAst && pAst.operator === "Tm") {
            patchPositionOp(frag.precedingPositionOpIndex, frag);
          }
        }
      }
    }
  }

  // Patch Font/Size (`Tf`) and Color (`rg`) cleanly inside isolated BT..ET
  if (
    (Boolean(fontSubstitution) || hasFontSizeOverride || hasColorOverride) &&
    firstOp.btBlockIndex >= 0
  ) {
    const startBt = operators[firstOp.btStartOpIndex];
    const endBt = operators[firstOp.btEndOpIndex];
    const afterBtInjections: string[] = [];

    // 1. Color update (isolate color state with q..Q around BT..ET)
    if (hasColorOverride && targetColorCmd) {
      for (let k = firstOp.btStartOpIndex + 1; k < firstOp.operatorIndex; k++) {
        const opK = operators[k];
        if (FILL_COLOR_OPERATORS.has(opK.operator)) {
          patches.push({
            startOffset: opK.startOffset,
            endOffset: opK.endOffset,
            replacement: "",
          });
        }
      }
      afterBtInjections.push(targetColorCmd);

      // Wrap BT..ET in q ... Q so fill color never leaks to following blocks
      patches.push({
        startOffset: startBt.startOffset,
        endOffset: startBt.startOffset,
        replacement: "q\n",
      });
      patches.push({
        startOffset: endBt.endOffset,
        endOffset: endBt.endOffset,
        replacement: "\nQ",
      });
    }

    // 2. Font & fontSize update (`Tf`)
    if ((Boolean(fontSubstitution) || hasFontSizeOverride) && targetFontKey) {
      let lastTfOp: ContentStreamOperator | null = null;
      for (let k = firstOp.btStartOpIndex + 1; k < firstOp.operatorIndex; k++) {
        if (operators[k].operator === "Tf") {
          lastTfOp = operators[k];
        }
      }

      const newTfText = `/${targetFontKey} ${formatPdfNumber(targetTfSize)} Tf`;
      if (lastTfOp) {
        patches.push({
          startOffset: lastTfOp.startOffset,
          endOffset: lastTfOp.endOffset,
          replacement: newTfText,
        });
      } else {
        afterBtInjections.push(newTfText);
      }
    }

    if (afterBtInjections.length > 0) {
      patches.push({
        startOffset: startBt.endOffset,
        endOffset: startBt.endOffset,
        replacement: `\n${afterBtInjections.join("\n")}`,
      });
    }
  }

  if (mustRewriteTextShow) {
    const astFirst = operators[firstOp.operatorIndex];
    let replacement = encodedReplacementSeq;
    if (astFirst.operator === "'") {
      replacement = `T*\n${encodedReplacementSeq}`;
    } else if (astFirst.operator === '"') {
      const aw = astFirst.operands[0]?.raw ?? "0";
      const ac = astFirst.operands[1]?.raw ?? "0";
      replacement = `${aw} Tw ${ac} Tc T*\n${encodedReplacementSeq}`;
    }

    patches.push({
      startOffset: astFirst.startOffset,
      endOffset: astFirst.endOffset,
      replacement,
    });

    for (let k = 1; k < matchedOps.length; k++) {
      const fragAst = operators[matchedOps[k].operatorIndex];
      patches.push({
        startOffset: fragAst.startOffset,
        endOffset: fragAst.endOffset,
        replacement: buildDeletionReplacementForSharedOp(fragAst),
      });
    }

    if (location.btBlockSharedWithOtherText) {
      addSiblingAnchorIfNeeded();
    }
  }

  return {
    rawText: applyStreamPatches(rawText, patches),
    applied: true,
  };
}

/**
 * Synchronous page edit applicator (kept for backwards compatibility when no async
 * font substitution is requested).
 */
export function applyTextEditsToPage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageEdits: ExistingTextEdit[]
): TextEditResult {
  const activeEdits = pageEdits.filter(
    (e) =>
      e.isDeleted ||
      e.currentText !== e.originalBlock.text ||
      Math.abs(e.deltaX) > 1e-3 ||
      Math.abs(e.deltaY) > 1e-3 ||
      hasStyleChanges(e.style, e.originalBlock.style.fontSize)
  );

  if (activeEdits.length === 0) {
    return {
      success: true,
      appliedEditsCount: 0,
      warnings: [],
      errors: [],
    };
  }

  const fontMap = inspectPageFonts(page.node);
  const cropBoxOffset = getPageCropBoxOffset(page.node);
  const initialBytes = extractPageContentStreamBytes(page.node);
  let currentRawText = bytesToLatin1(initialBytes);

  let appliedCount = 0;
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const edit of activeEdits) {
    const step = applySingleTextEditToRawStream(
      currentRawText,
      edit,
      fontMap,
      page.node,
      cropBoxOffset
    );

    if (step.error) errors.push(step.error);
    if (step.warning) warnings.push(step.warning);
    if (step.applied) {
      currentRawText = step.rawText;
      appliedCount++;
    }
  }

  if (appliedCount > 0) {
    writePageContentStream(pdfDoc, page, currentRawText);
  }

  return {
    success: errors.length === 0,
    appliedEditsCount: appliedCount,
    warnings,
    errors,
  };
}

/**
 * Async Phase 7.3 page edit applicator supporting Standard 14 and @pdf-lib/fontkit
 * TTF/OTF font embedding, font substitution, color, size, bold, and italic styling.
 */
export async function applyTextEditsToPageAsync(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageEdits: ExistingTextEdit[]
): Promise<TextEditResult> {
  const activeEdits = pageEdits.filter(
    (e) =>
      e.isDeleted ||
      e.currentText !== e.originalBlock.text ||
      Math.abs(e.deltaX) > 1e-3 ||
      Math.abs(e.deltaY) > 1e-3 ||
      hasStyleChanges(e.style, e.originalBlock.style.fontSize)
  );

  if (activeEdits.length === 0) {
    return {
      success: true,
      appliedEditsCount: 0,
      warnings: [],
      errors: [],
    };
  }

  const cropBoxOffset = getPageCropBoxOffset(page.node);
  const initialBytes = extractPageContentStreamBytes(page.node);
  let currentRawText = bytesToLatin1(initialBytes);

  // Cache newly registered font resource keys per embedded PDFFont on this page
  const pageFontKeyCache = new Map<PDFFont, string>();
  let appliedCount = 0;
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const edit of activeEdits) {
    const style = edit.style;
    const needsFontSubstitution =
      !edit.isDeleted &&
      Boolean(
        style &&
          (style.fontFamily ||
            style.customFontId ||
            style.isBold !== undefined ||
            style.isItalic !== undefined)
      );

    let substitution: FontSubstitutionOverride | undefined;

    if (needsFontSubstitution && style) {
      const targetFamily =
        style.fontFamily ||
        edit.originalBlock.style.fontFamily ||
        "Helvetica";
      const embedded = await embedFontForStyle(pdfDoc, {
        fontFamily: targetFamily,
        isBold: style.isBold ?? edit.originalBlock.style.isBold,
        isItalic: style.isItalic ?? edit.originalBlock.style.isItalic,
        customFontId: style.customFontId,
      });

      let fontKey = pageFontKeyCache.get(embedded.pdfFont);
      if (!fontKey) {
        const fontNameObj = page.node.newFontDictionary(
          embedded.pdfFont.name,
          embedded.pdfFont.ref
        );
        fontKey = fontNameObj.decodeText().replace(/^\//, "");
        pageFontKeyCache.set(embedded.pdfFont, fontKey);
      }

      substitution = {
        fontKey,
        pdfFont: embedded.pdfFont,
      };
    }

    const fontMap = inspectPageFonts(page.node);
    const step = applySingleTextEditToRawStream(
      currentRawText,
      edit,
      fontMap,
      page.node,
      cropBoxOffset,
      substitution
    );

    if (step.error) errors.push(step.error);
    if (step.warning) warnings.push(step.warning);
    if (step.applied) {
      currentRawText = step.rawText;
      appliedCount++;
    }
  }

  if (appliedCount > 0) {
    writePageContentStream(pdfDoc, page, currentRawText);
  }

  return {
    success: errors.length === 0,
    appliedEditsCount: appliedCount,
    warnings,
    errors,
  };
}

/**
 * Generates a lightweight single-page PDF binary with current page edits and styles applied
 * for true WYSIWYG live preview rendering via PDF.js without touching original bytes.
 */
export async function buildSinglePagePreviewPdf(
  originalBytes: Uint8Array,
  pageIndex: number,
  pageEdits: ExistingTextEdit[],
  rotation: number = 0
): Promise<Uint8Array> {
  const sourceDoc = await PDFDocument.load(originalBytes, {
    ignoreEncryption: false,
  });
  const previewDoc = await PDFDocument.create();
  const [copiedPage] = await previewDoc.copyPages(sourceDoc, [pageIndex]);

  const result = await applyTextEditsToPageAsync(
    previewDoc,
    copiedPage,
    pageEdits
  );
  if (!result.success && result.appliedEditsCount === 0 && result.errors.length > 0) {
    throw new Error(result.errors[0]);
  }

  copiedPage.setRotation(degrees(rotation));
  previewDoc.addPage(copiedPage);
  return await previewDoc.save();
}
