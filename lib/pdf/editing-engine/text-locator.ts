import { PDFTextBlock } from "@/types/pdf";
import {
  ExtractedStreamTextOp,
  FontResourceInfo,
  TextEditLocation,
} from "./types";

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function stripWhitespace(text: string): string {
  return text.replace(/\s+/g, "");
}

function getExpectedOrigin(block: PDFTextBlock): { x: number; y: number } {
  if (block.items && block.items.length > 0) {
    const first = block.items[0];
    return {
      x: first.transform[4] ?? block.bounds.x,
      y: first.transform[5] ?? block.bounds.y + block.style.fontSize * 0.2,
    };
  }
  return {
    x: block.bounds.x,
    y: block.bounds.y + block.style.fontSize * 0.2,
  };
}

/**
 * Correlates a PDF.js-extracted PDFTextBlock with its underlying content stream text operator(s).
 * Uses multi-signal matching: text string, baseline coordinates, font size, and reading sequence.
 */
export function locateTextBlockInStream(
  block: PDFTextBlock,
  streamOps: ExtractedStreamTextOp[],
  fontMap: Map<string, FontResourceInfo>,
  cropBoxOffset: { x: number; y: number } = { x: 0, y: 0 }
): TextEditLocation | null {
  const targetCollapsed = collapseWhitespace(block.text);
  const targetStripped = stripWhitespace(block.text);

  if (!targetStripped) {
    return null;
  }

  const expected = getExpectedOrigin(block);
  const maxPosTolerance = Math.max(25, block.style.fontSize * 2.5);
  const [a, b] = block.items?.[0]?.transform ?? [1, 0];
  const scale = Math.hypot(a, b);
  const alongX = scale ? a / scale : 1;
  const alongY = scale ? b / scale : 0;
  const lineLength =
    Math.abs(alongX) * block.bounds.width + Math.abs(alongY) * block.bounds.height;

  interface ScoredCandidate {
    ops: ExtractedStreamTextOp[];
    confidence: "exact" | "normalized" | "fallback";
    score: number;
  }

  const candidates: ScoredCandidate[] = [];

  // Pass 1: Single-operator match
  for (const op of streamOps) {
    const opCollapsed = collapseWhitespace(op.decodedText);
    const opStripped = stripWhitespace(op.decodedText);
    if (!opStripped) continue;

    let confidence: "exact" | "normalized" | "fallback" | null = null;
    if (opCollapsed === targetCollapsed) {
      confidence = "exact";
    } else if (opStripped === targetStripped) {
      confidence = "normalized";
    }

    if (!confidence) continue;

    const opX = op.baselineX - cropBoxOffset.x;
    const opY = op.baselineY - cropBoxOffset.y;
    const dist = Math.hypot(opX - expected.x, opY - expected.y);
    if (dist > maxPosTolerance) continue;

    const sizeDiff = Math.abs(op.effectiveFontSize - block.style.fontSize);
    const penalty = (confidence === "exact" ? 0 : 10) + dist + sizeDiff * 2;

    candidates.push({
      ops: [op],
      confidence,
      score: penalty,
    });
  }

  // Pass 2: Contiguous multi-operator sequence on the same text line
  const maxBaselineJitter = Math.max(4, block.style.fontSize * 0.65);

  for (let start = 0; start < streamOps.length; start++) {
    const firstOp = streamOps[start];
    const firstOpStripped = stripWhitespace(firstOp.decodedText);
    if (!firstOpStripped) continue;

    const firstX = firstOp.baselineX - cropBoxOffset.x;
    const firstY = firstOp.baselineY - cropBoxOffset.y;
    const startDist = Math.hypot(firstX - expected.x, firstY - expected.y);

    // Quick spatial filter: sequence must begin near the block's first item
    if (startDist > maxPosTolerance) continue;

    // Require prefix alignment to prune search
    if (!targetStripped.startsWith(firstOpStripped)) continue;

    let combinedRaw = firstOp.decodedText;
    let combinedStripped = firstOpStripped;
    const seq: ExtractedStreamTextOp[] = [firstOp];

    for (let end = start + 1; end < streamOps.length && seq.length < 256; end++) {
      const nextOp = streamOps[end];
      if ((nextOp.streamKey ?? "") !== (firstOp.streamKey ?? "")) break;
      const nextY = nextOp.baselineY - cropBoxOffset.y;
      const nextX = nextOp.baselineX - cropBoxOffset.x;

      const dx = nextX - firstX;
      const dy = nextY - firstY;
      if (Math.abs(dy * alongX - dx * alongY) > maxBaselineJitter) break;
      const advance = (nextX - expected.x) * alongX + (nextY - expected.y) * alongY;
      if (advance < -15 || advance > lineLength + 25) break;

      seq.push(nextOp);
      const nextRaw = nextOp.decodedText;
      if (
        nextRaw.length > 0 &&
        combinedRaw.length > 0 &&
        !combinedRaw.endsWith(" ") &&
        !nextRaw.startsWith(" ")
      ) {
        // Space might be implicit between horizontally gapped Tj ops
        combinedRaw += " " + nextRaw;
      } else {
        combinedRaw += nextRaw;
      }

      combinedStripped = stripWhitespace(combinedRaw);
      if (combinedStripped.length > targetStripped.length) {
        break;
      }

      if (combinedStripped === targetStripped) {
        const confidence: "exact" | "normalized" =
          collapseWhitespace(combinedRaw) === targetCollapsed
            ? "exact"
            : "normalized";
        const sizeDiff = Math.abs(
          firstOp.effectiveFontSize - block.style.fontSize
        );
        const penalty =
          (confidence === "exact" ? 1 : 12) +
          startDist +
          sizeDiff * 2 +
          seq.length * 0.25;
        candidates.push({
          ops: [...seq],
          confidence,
          score: penalty,
        });
        break;
      }

      if (!targetStripped.startsWith(combinedStripped)) {
        break;
      }
    }
  }

  // Pass 3: Relaxed coordinate fallback ONLY if a unique text match exists on page
  // (e.g., unusual CTM / vertical rotated text / CropBox anomaly)
  if (candidates.length === 0) {
    const uniqueTextMatches = streamOps.filter(
      (op) =>
        stripWhitespace(op.decodedText) === targetStripped &&
        stripWhitespace(op.decodedText).length > 0
    );
    if (uniqueTextMatches.length === 1) {
      candidates.push({
        ops: [uniqueTextMatches[0]],
        confidence: "fallback",
        score: 100,
      });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  const primaryOp = best.ops[0];
  const primaryStreamKey = primaryOp.streamKey ?? "";
  const fontInfo =
    primaryOp.resolvedFontInfo !== undefined
      ? primaryOp.resolvedFontInfo
      : primaryOp.fontKey
      ? fontMap.get(primaryOp.fontKey) ?? null
      : null;

  const matchedIndices = new Set(best.ops.map((o) => o.operatorIndex));
  const btIndices = new Set(
    best.ops.map((o) => o.btBlockIndex).filter((idx) => idx >= 0)
  );
  const btBlockSharedWithOtherText = streamOps.some(
    (other) =>
      (other.streamKey ?? "") === primaryStreamKey &&
      btIndices.has(other.btBlockIndex) &&
      !matchedIndices.has(other.operatorIndex)
  );

  return {
    pageIndex: block.pageIndex,
    blockId: block.id,
    matchedOps: best.ops,
    fontInfo,
    matchConfidence: best.confidence,
    btBlockSharedWithOtherText,
  };
}

