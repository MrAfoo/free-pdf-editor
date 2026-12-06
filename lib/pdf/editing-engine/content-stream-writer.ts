import { PDFDocument, PDFName, PDFPage } from "pdf-lib";
import { Matrix2D, StreamPatch } from "./types";

/**
 * Formats a numeric operand in strict PDF syntax (never emits scientific notation like 1e-7).
 */
export function formatPdfNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-6) {
    return "0";
  }
  const rounded = Number(value.toFixed(4));
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  return String(rounded);
}

/**
 * Formats a 2D affine matrix [a, b, c, d, e, f] followed by the `Tm` operator.
 */
export function formatTmOperator(matrix: Matrix2D): string {
  return `${matrix.map(formatPdfNumber).join(" ")} Tm`;
}

/**
 * Formats raw single-byte character codes as an ASCII-safe PDF literal string `(...)`.
 */
export function formatPdfLiteralString(bytes: number[]): string {
  let out = "(";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] & 0xff;
    if (b === 0x0a) {
      out += "\\n";
    } else if (b === 0x0d) {
      out += "\\r";
    } else if (b === 0x09) {
      out += "\\t";
    } else if (b === 0x08) {
      out += "\\b";
    } else if (b === 0x0c) {
      out += "\\f";
    } else if (b === 0x28 /* ( */) {
      out += "\\(";
    } else if (b === 0x29 /* ) */) {
      out += "\\)";
    } else if (b === 0x5c /* \ */) {
      out += "\\\\";
    } else if (b >= 0x20 && b <= 0x7e) {
      out += String.fromCharCode(b);
    } else {
      // Encode control/high WinAnsi bytes cleanly via 3-digit octal escape
      out += "\\" + b.toString(8).padStart(3, "0");
    }
  }
  out += ")";
  return out;
}

/**
 * Formats raw byte codes as a PDF hex string `<...>`.
 */
export function formatPdfHexString(bytes: number[]): string {
  let hex = "<";
  for (let i = 0; i < bytes.length; i++) {
    hex += (bytes[i] & 0xff).toString(16).padStart(2, "0");
  }
  hex += ">";
  return hex;
}

/**
 * Encodes one or more text lines into a valid sequence of PDF Tj / Td operators.
 */
export function buildTextShowSequence(
  linesBytes: number[][],
  isTwoByteCID: boolean,
  lineHeight: number
): string {
  const formatStr = (bytes: number[]) =>
    isTwoByteCID ? formatPdfHexString(bytes) : formatPdfLiteralString(bytes);

  if (linesBytes.length === 0) {
    return "() Tj";
  }

  if (linesBytes.length === 1) {
    return `${formatStr(linesBytes[0])} Tj`;
  }

  const parts: string[] = [];
  const stepY = formatPdfNumber(-Math.abs(lineHeight || 14));
  for (let i = 0; i < linesBytes.length; i++) {
    if (i > 0) {
      parts.push(`0 ${stepY} Td`);
    }
    parts.push(`${formatStr(linesBytes[i])} Tj`);
  }
  return parts.join("\n");
}

/**
 * Applies a set of non-overlapping byte-span replacements to a Latin1 stream string.
 * Rejects overlapping edits safely rather than silently corrupting stream structure.
 */
export function applyStreamPatches(
  originalRawText: string,
  patches: StreamPatch[]
): string {
  if (patches.length === 0) return originalRawText;

  // Check and resolve ascending first to verify non-overlap
  const ascending = [...patches].sort((a, b) =>
    a.startOffset !== b.startOffset
      ? a.startOffset - b.startOffset
      : a.endOffset - b.endOffset
  );

  for (let i = 1; i < ascending.length; i++) {
    const prev = ascending[i - 1];
    const curr = ascending[i];
    if (curr.startOffset < prev.endOffset) {
      throw new Error(
        `Conflicting overlapping stream edits detected at byte offset ${curr.startOffset}.`
      );
    }
  }

  // Apply patches from highest offset to lowest so earlier indices stay valid
  let result = originalRawText;
  for (let i = ascending.length - 1; i >= 0; i--) {
    const patch = ascending[i];
    const before = result.slice(0, patch.startOffset);
    const after = result.slice(patch.endOffset);
    // Preserve clean token separation if replacement sits adjacent to identifier characters
    const needsLeadingSpace =
      patch.replacement.length > 0 &&
      before.length > 0 &&
      /[A-Za-z0-9*/]$/.test(before) &&
      /^[A-Za-z0-9]/.test(patch.replacement);
    const needsTrailingSpace =
      patch.replacement.length > 0 &&
      after.length > 0 &&
      /[A-Za-z0-9]$/.test(patch.replacement) &&
      /^[A-Za-z0-9]/.test(after);

    result =
      before +
      (needsLeadingSpace ? " " : "") +
      patch.replacement +
      (needsTrailingSpace ? " " : "") +
      after;
  }

  return result;
}

/**
 * Replaces a PDFPage's /Contents entry with a newly Flate-compressed content stream.
 */
export function writePageContentStream(
  pdfDoc: PDFDocument,
  page: PDFPage,
  mutatedRawText: string
): void {
  const newStream = pdfDoc.context.flateStream(mutatedRawText);
  const newStreamRef = pdfDoc.context.register(newStream);
  // The page may already be normalized. pdf-lib appends later drawings to
  // the Contents array without normalizing it again.
  page.node.set(PDFName.of("Contents"), pdfDoc.context.obj([newStreamRef]));
}

