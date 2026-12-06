import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFPageLeaf,
  PDFStream,
} from "pdf-lib";
import {
  computeTextAdvanceWidth,
  decodePdfStringBytes,
  inspectFontsFromResources,
} from "./encoding";
import {
  decodePdfStreamBytes,
  getXObjectSubtypesFromResources,
  readMatrixFromDict,
  resolveXObjectEntry,
} from "./form-xobject-utils";
import {
  ContentStreamOperator,
  ExtractedStreamTextOp,
  FontResourceInfo,
  Matrix2D,
  ParsedContentStream,
  PdfContentToken,
  StreamExtractionSummary,
  TextGraphicsSnapshot,
} from "./types";

/**
 * Converts Uint8Array to a binary-preserving Latin1 string (1:1 byte value 0x00..0xFF).
 * Uses chunks to avoid call stack limits on large content streams.
 */
export function bytesToLatin1(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const chunks: string[] = [];
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...slice));
  }
  return chunks.join("");
}

/**
 * Converts a Latin1 string back into raw Uint8Array bytes (0x00..0xFF).
 */
export function latin1ToBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Multiplies two 2D affine matrices [a, b, c, d, e, f] in PDF row-vector convention:
 * p_transformed = p * m1 * m2.
 */
export function multiplyMatrices(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

/**
 * Maps a page-space delta vector (dx, dy) into the inverse of a matrix (typically CTM).
 */
export function inverseTransformDelta(
  dx: number,
  dy: number,
  ctm: Matrix2D
): { dx: number; dy: number } {
  const [a, b, c, d] = ctm;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-8) {
    return { dx, dy };
  }
  return {
    dx: (dx * d - dy * c) / det,
    dy: (dy * a - dx * b) / det,
  };
}

/**
 * Extracts and decompresses all content streams from a PDFPageLeaf into a unified byte buffer.
 * Supports single PDFStream or PDFArray of streams (per PDF Spec 7.7.3.3).
 */
export function extractPageContentStreamBytes(pageLeaf: PDFPageLeaf): Uint8Array {
  const contents = pageLeaf.Contents();
  if (!contents) {
    return new Uint8Array(0);
  }

  if (contents instanceof PDFStream) {
    return decodePdfStreamBytes(contents);
  }

  if (contents instanceof PDFArray) {
    const parts: Uint8Array[] = [];
    let totalLength = 0;

    for (let i = 0; i < contents.size(); i++) {
      const resolved = contents.lookup(i);
      if (resolved instanceof PDFStream) {
        const decoded = decodePdfStreamBytes(resolved);
        if (decoded.length > 0) {
          parts.push(decoded);
          totalLength += decoded.length + 1; // +1 for newline separator
        }
      }
    }

    if (parts.length === 0) return new Uint8Array(0);

    const combined = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      combined.set(part, offset);
      offset += part.length;
      combined[offset++] = 0x0a; // '\n' whitespace separator between stream segments
    }
    return combined;
  }

  return new Uint8Array(0);
}

/**
 * Extracts the page's CropBox lower-left offset (default 0, 0) to correlate
 * PDF.js viewport/text coordinates accurately against content stream coordinates.
 */
export function getPageCropBoxOffset(pageLeaf: PDFPageLeaf): { x: number; y: number } {
  const box = pageLeaf.CropBox() || pageLeaf.MediaBox();
  if (!box || box.size() < 4) return { x: 0, y: 0 };
  const x0 = box.lookup(0);
  const y0 = box.lookup(1);
  const x = x0 && "asNumber" in x0 ? (x0 as { asNumber: () => number }).asNumber() : 0;
  const y = y0 && "asNumber" in y0 ? (y0 as { asNumber: () => number }).asNumber() : 0;
  return { x, y };
}

function isWhitespace(ch: number): boolean {
  return (
    ch === 0x00 ||
    ch === 0x09 ||
    ch === 0x0a ||
    ch === 0x0c ||
    ch === 0x0d ||
    ch === 0x20
  );
}

function isDelimiter(ch: number): boolean {
  return (
    ch === 0x28 || // (
    ch === 0x29 || // )
    ch === 0x3c || // <
    ch === 0x3e || // >
    ch === 0x5b || // [
    ch === 0x5d || // ]
    ch === 0x7b || // {
    ch === 0x7d || // }
    ch === 0x2f || // /
    ch === 0x25 // %
  );
}

/**
 * Tokenizes a Latin1 PDF content stream into typed PDF tokens with exact character/byte offsets.
 */
export function tokenizeContentStream(rawText: string): {
  tokens: PdfContentToken[];
  hasInlineImages: boolean;
} {
  const tokens: PdfContentToken[] = [];
  const len = rawText.length;
  let pos = 0;
  let hasInlineImages = false;

  const skipWsAndComments = () => {
    while (pos < len) {
      const code = rawText.charCodeAt(pos);
      if (isWhitespace(code)) {
        pos++;
      } else if (code === 0x25 /* % */) {
        while (pos < len) {
          const c = rawText.charCodeAt(pos);
          if (c === 0x0a || c === 0x0d) break;
          pos++;
        }
      } else {
        break;
      }
    }
  };

  const readLiteralString = (): PdfContentToken => {
    const startOffset = pos;
    pos++; // consume '('
    let depth = 1;
    const bytes: number[] = [];

    while (pos < len && depth > 0) {
      const code = rawText.charCodeAt(pos);
      if (code === 0x5c /* \ */) {
        pos++;
        if (pos >= len) break;
        const esc = rawText.charCodeAt(pos);
        if (esc === 0x6e /* n */) {
          bytes.push(0x0a);
          pos++;
        } else if (esc === 0x72 /* r */) {
          bytes.push(0x0d);
          pos++;
        } else if (esc === 0x74 /* t */) {
          bytes.push(0x09);
          pos++;
        } else if (esc === 0x62 /* b */) {
          bytes.push(0x08);
          pos++;
        } else if (esc === 0x66 /* f */) {
          bytes.push(0x0c);
          pos++;
        } else if (esc === 0x0d /* CR */) {
          // Line continuation: skip CR and optional LF
          pos++;
          if (pos < len && rawText.charCodeAt(pos) === 0x0a) pos++;
        } else if (esc === 0x0a /* LF */) {
          // Line continuation: skip LF
          pos++;
        } else if (esc >= 0x30 && esc <= 0x37 /* '0'..'7' */) {
          let oct = rawText[pos++];
          if (pos < len && rawText.charCodeAt(pos) >= 0x30 && rawText.charCodeAt(pos) <= 0x37) {
            oct += rawText[pos++];
            if (pos < len && rawText.charCodeAt(pos) >= 0x30 && rawText.charCodeAt(pos) <= 0x37) {
              oct += rawText[pos++];
            }
          }
          bytes.push(parseInt(oct, 8) & 0xff);
        } else {
          bytes.push(esc & 0xff);
          pos++;
        }
      } else if (code === 0x28 /* ( */) {
        depth++;
        bytes.push(code);
        pos++;
      } else if (code === 0x29 /* ) */) {
        depth--;
        if (depth > 0) bytes.push(code);
        pos++;
      } else if (code === 0x0d) {
        // Unescaped CR or CRLF normalized to LF per PDF spec 7.3.4.2
        bytes.push(0x0a);
        pos++;
        if (pos < len && rawText.charCodeAt(pos) === 0x0a) pos++;
      } else {
        bytes.push(code & 0xff);
        pos++;
      }
    }

    return {
      type: "literal_string",
      raw: rawText.slice(startOffset, pos),
      startOffset,
      endOffset: pos,
      value: bytes,
    };
  };

  const readHexString = (): PdfContentToken => {
    const startOffset = pos;
    pos++; // consume '<'
    let hexDigits = "";
    while (pos < len) {
      const code = rawText.charCodeAt(pos);
      if (code === 0x3e /* > */) {
        pos++;
        break;
      }
      const ch = rawText[pos];
      if (!isWhitespace(code) && /[0-9A-Fa-f]/.test(ch)) {
        hexDigits += ch;
      }
      pos++;
    }
    if (hexDigits.length % 2 === 1) {
      hexDigits += "0";
    }
    const bytes: number[] = [];
    for (let i = 0; i < hexDigits.length; i += 2) {
      bytes.push(parseInt(hexDigits.slice(i, i + 2), 16));
    }
    return {
      type: "hex_string",
      raw: rawText.slice(startOffset, pos),
      startOffset,
      endOffset: pos,
      value: bytes,
    };
  };

  const readDict = (): PdfContentToken => {
    const startOffset = pos;
    pos += 2; // consume '<<'
    let depth = 1;
    while (pos < len && depth > 0) {
      const code = rawText.charCodeAt(pos);
      if (code === 0x28 /* ( */) {
        readLiteralString();
      } else if (code === 0x3c /* < */ && rawText.charCodeAt(pos + 1) === 0x3c) {
        depth++;
        pos += 2;
      } else if (code === 0x3e /* > */ && rawText.charCodeAt(pos + 1) === 0x3e) {
        depth--;
        pos += 2;
      } else {
        pos++;
      }
    }
    const raw = rawText.slice(startOffset, pos);
    return {
      type: "dict",
      raw,
      startOffset,
      endOffset: pos,
      value: raw,
    };
  };

  const readName = (): PdfContentToken => {
    const startOffset = pos;
    pos++; // consume '/'
    while (pos < len) {
      const c = rawText.charCodeAt(pos);
      if (isWhitespace(c) || isDelimiter(c)) break;
      pos++;
    }
    const raw = rawText.slice(startOffset, pos);
    // Decode #XX escapes in PDF name
    const body = raw.slice(1).replace(/#([0-9A-Fa-f]{2})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16))
    );
    return {
      type: "name",
      raw,
      startOffset,
      endOffset: pos,
      value: body,
    };
  };

  const readSingleToken = (): PdfContentToken | null => {
    skipWsAndComments();
    if (pos >= len) return null;

    const code = rawText.charCodeAt(pos);

    if (code === 0x28 /* ( */) {
      return readLiteralString();
    }

    if (code === 0x3c /* < */) {
      if (rawText.charCodeAt(pos + 1) === 0x3c) {
        return readDict();
      }
      return readHexString();
    }

    if (code === 0x5b /* [ */) {
      const startOffset = pos;
      pos++; // consume '['
      const items: PdfContentToken[] = [];
      while (pos < len) {
        skipWsAndComments();
        if (pos >= len) break;
        if (rawText.charCodeAt(pos) === 0x5d /* ] */) {
          pos++;
          break;
        }
        const nested = readSingleToken();
        if (nested) {
          items.push(nested);
        } else {
          pos++;
        }
      }
      return {
        type: "array",
        raw: rawText.slice(startOffset, pos),
        startOffset,
        endOffset: pos,
        value: items,
      };
    }

    if (code === 0x2f /* / */) {
      return readName();
    }

    if (code === 0x5d /* ] */ || code === 0x3e /* > */ || code === 0x29 /* ) */ || code === 0x7b /* { */ || code === 0x7d /* } */) {
      // Unmatched delimiter recovery
      const startOffset = pos;
      pos++;
      const ch = rawText.slice(startOffset, pos);
      return {
        type: "operator",
        raw: ch,
        startOffset,
        endOffset: pos,
        value: ch,
      };
    }

    // Regular token (number, boolean, null, or operator)
    const startOffset = pos;
    while (pos < len) {
      const c = rawText.charCodeAt(pos);
      if (isWhitespace(c) || isDelimiter(c)) break;
      pos++;
    }
    const raw = rawText.slice(startOffset, pos);

    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)) {
      return {
        type: "number",
        raw,
        startOffset,
        endOffset: pos,
        value: parseFloat(raw),
      };
    }
    if (raw === "true" || raw === "false") {
      return {
        type: "boolean",
        raw,
        startOffset,
        endOffset: pos,
        value: raw === "true",
      };
    }
    if (raw === "null") {
      return {
        type: "null",
        raw,
        startOffset,
        endOffset: pos,
        value: null,
      };
    }

    return {
      type: "operator",
      raw,
      startOffset,
      endOffset: pos,
      value: raw,
    };
  };

  while (pos < len) {
    const token = readSingleToken();
    if (!token) break;
    tokens.push(token);

    // Handle Inline Images: BI ... ID <binary stream> EI safely
    if (token.type === "operator" && token.value === "ID") {
      hasInlineImages = true;
      // Consume mandatory single whitespace char after 'ID'
      if (pos < len && isWhitespace(rawText.charCodeAt(pos))) {
        if (rawText.charCodeAt(pos) === 0x0d && rawText.charCodeAt(pos + 1) === 0x0a) {
          pos += 2;
        } else {
          pos++;
        }
      }
      const dataStart = pos;
      // Scan forward for whitespace + "EI" followed by whitespace or EOF
      while (pos < len - 1) {
        const c = rawText.charCodeAt(pos);
        if (
          isWhitespace(c) &&
          rawText[pos + 1] === "E" &&
          rawText[pos + 2] === "I" &&
          (pos + 3 >= len ||
            isWhitespace(rawText.charCodeAt(pos + 3)) ||
            isDelimiter(rawText.charCodeAt(pos + 3)))
        ) {
          tokens.push({
            type: "inline_image",
            raw: rawText.slice(dataStart, pos),
            startOffset: dataStart,
            endOffset: pos,
            value: "[inline-image-bytes]",
          });
          pos += 1; // position at 'E' of 'EI' so next token reads 'EI'
          break;
        }
        pos++;
      }
    }
  }

  return { tokens, hasInlineImages };
}

/**
 * Parses a Latin1 content stream string into a structured sequence of PDF operators
 * with exact byte-span offsets.
 */
export function parseContentStream(rawText: string): ParsedContentStream {
  const { tokens, hasInlineImages } = tokenizeContentStream(rawText);
  const operators: ContentStreamOperator[] = [];
  let pendingOperands: PdfContentToken[] = [];

  for (const token of tokens) {
    if (token.type === "operator") {
      const startOffset =
        pendingOperands.length > 0 ? pendingOperands[0].startOffset : token.startOffset;
      operators.push({
        index: operators.length,
        operator: String(token.value),
        operands: pendingOperands,
        startOffset,
        endOffset: token.endOffset,
      });
      pendingOperands = [];
    } else {
      pendingOperands.push(token);
    }
  }

  return {
    rawText,
    operators,
    hasInlineImages,
  };
}

function rgbUnitToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${clampByte(r)}${clampByte(g)}${clampByte(b)}`;
}

function getNumberOperand(op: ContentStreamOperator, idx: number, fallback = 0): number {
  const tok = op.operands[idx];
  return tok && tok.type === "number" ? (tok.value as number) : fallback;
}

function cloneSnapshot(snap: TextGraphicsSnapshot): TextGraphicsSnapshot {
  return {
    ctm: [...snap.ctm] as Matrix2D,
    tm: [...snap.tm] as Matrix2D,
    tlm: [...snap.tlm] as Matrix2D,
    fontKey: snap.fontKey,
    fontSize: snap.fontSize,
    leading: snap.leading,
    charSpacing: snap.charSpacing,
    wordSpacing: snap.wordSpacing,
    horizontalScaling: snap.horizontalScaling,
    textRise: snap.textRise,
    renderingMode: snap.renderingMode,
    paint: snap.paint,
    fillColorCommand: snap.fillColorCommand,
    fillColorHex: snap.fillColorHex,
  };
}

export interface ExtractStreamOpsOptions {
  initialCtm?: Matrix2D;
  initialPaint?: TextGraphicsSnapshot["paint"];
  streamKey?: string;
  streamPath?: string[];
  formDoOpIndices?: number[];
  traverseFormXObjects?: boolean;
  _resources?: PDFDict;
  _visitedStreams?: Set<PDFStream>;
  _depth?: number;
}

/**
 * Walks parsed PDF content stream operators, interpreting graphics/text state
 * to extract every text-showing operator (`Tj`, `TJ`, `'`, `"`) with accurate
 * page-space coordinates, active font, enclosing BT..ET block bounds, and any
 * nested Form XObject (`Subtype /Form`) text streams.
 */
export function extractStreamTextOps(
  stream: ParsedContentStream,
  fontMap: Map<string, FontResourceInfo>,
  pageLeaf?: PDFPageLeaf,
  options: ExtractStreamOpsOptions = {}
): StreamExtractionSummary {
  const operators = stream.operators;
  const textOps: ExtractedStreamTextOp[] = [];
  const invokedFormXObjects: string[] = [];

  const outerCtm: Matrix2D = options.initialCtm
    ? ([...options.initialCtm] as Matrix2D)
    : [1, 0, 0, 1, 0, 0];
  const outerPaint = options.initialPaint ?? { fill: "0 g", stroke: "0 G" };
  const streamKey = options.streamKey ?? "";
  const streamPath = options.streamPath ? [...options.streamPath] : [];
  const formDoOpIndices = options.formDoOpIndices
    ? [...options.formDoOpIndices]
    : [];

  // Resolve XObject subtypes from the active /Resources dictionary
  const activeResources = options._resources ?? pageLeaf?.Resources();
  const xObjectSubtypes = getXObjectSubtypesFromResources(activeResources);

  const stack: Array<{
    ctm: Matrix2D;
    paint: TextGraphicsSnapshot["paint"];
    fillColorCommand?: string;
    fillColorHex: string;
    charSpacing: number;
    wordSpacing: number;
    horizontalScaling: number;
    leading: number;
    fontKey: string | null;
    fontSize: number;
    textRise: number;
    renderingMode: number;
  }> = [];

  const state: TextGraphicsSnapshot = {
    ctm: [...outerCtm] as Matrix2D,
    tm: [1, 0, 0, 1, 0, 0],
    tlm: [1, 0, 0, 1, 0, 0],
    fontKey: null,
    fontSize: 12,
    leading: 0,
    charSpacing: 0,
    wordSpacing: 0,
    horizontalScaling: 100,
    textRise: 0,
    renderingMode: 0,
    paint: outerPaint,
    fillColorCommand: undefined,
    fillColorHex: "#000000",
  };

  let inTextObject = false;
  let btBlockCounter = -1;
  let currentBtStartIndex = -1;
  let opsInCurrentBt: ExtractedStreamTextOp[] = [];
  let hadPositionOpSinceLastText = true;
  let lastPositionOpIndex: number | null = null;

  for (let i = 0; i < operators.length; i++) {
    const op = operators[i];

    switch (op.operator) {
      case "q": {
        stack.push({
          ctm: [...state.ctm] as Matrix2D,
          paint: state.paint,
          fillColorCommand: state.fillColorCommand,
          fillColorHex: state.fillColorHex,
          charSpacing: state.charSpacing,
          wordSpacing: state.wordSpacing,
          horizontalScaling: state.horizontalScaling,
          leading: state.leading,
          fontKey: state.fontKey,
          fontSize: state.fontSize,
          textRise: state.textRise,
          renderingMode: state.renderingMode,
        });
        break;
      }

      case "Q": {
        const restored = stack.pop();
        if (restored) {
          state.ctm = restored.ctm;
          state.paint = restored.paint;
          state.fillColorCommand = restored.fillColorCommand;
          state.fillColorHex = restored.fillColorHex;
          state.charSpacing = restored.charSpacing;
          state.wordSpacing = restored.wordSpacing;
          state.horizontalScaling = restored.horizontalScaling;
          state.leading = restored.leading;
          state.fontKey = restored.fontKey;
          state.fontSize = restored.fontSize;
          state.textRise = restored.textRise;
          state.renderingMode = restored.renderingMode;
        }
        break;
      }

      case "cm": {
        if (op.operands.length >= 6) {
          const m: Matrix2D = [
            getNumberOperand(op, 0, 1),
            getNumberOperand(op, 1, 0),
            getNumberOperand(op, 2, 0),
            getNumberOperand(op, 3, 1),
            getNumberOperand(op, 4, 0),
            getNumberOperand(op, 5, 0),
          ];
          state.ctm = multiplyMatrices(m, state.ctm);
        }
        break;
      }

      case "rg": {
        state.fillColorCommand = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, fill: state.fillColorCommand, fillSpace: undefined };
        if (op.operands.length >= 3) {
          state.fillColorHex = rgbUnitToHex(
            getNumberOperand(op, 0, 0),
            getNumberOperand(op, 1, 0),
            getNumberOperand(op, 2, 0)
          );
        }
        break;
      }

      case "g": {
        state.fillColorCommand = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, fill: state.fillColorCommand, fillSpace: undefined };
        if (op.operands.length >= 1) {
          const gray = getNumberOperand(op, 0, 0);
          state.fillColorHex = rgbUnitToHex(gray, gray, gray);
        }
        break;
      }

      case "k": {
        state.fillColorCommand = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, fill: state.fillColorCommand, fillSpace: undefined };
        if (op.operands.length >= 4) {
          const c = getNumberOperand(op, 0, 0);
          const m = getNumberOperand(op, 1, 0);
          const y = getNumberOperand(op, 2, 0);
          const k = getNumberOperand(op, 3, 0);
          state.fillColorHex = rgbUnitToHex(
            (1 - c) * (1 - k),
            (1 - m) * (1 - k),
            (1 - y) * (1 - k)
          );
        }
        break;
      }

      case "sc":
      case "scn": {
        state.fillColorCommand = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, fill: state.fillColorCommand };
        if (op.operands.length >= 3) {
          state.fillColorHex = rgbUnitToHex(
            getNumberOperand(op, 0, 0),
            getNumberOperand(op, 1, 0),
            getNumberOperand(op, 2, 0)
          );
        }
        break;
      }

      case "cs": {
        const command = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, fillSpace: command, fill: "" };
        break;
      }

      case "CS": {
        const command = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, strokeSpace: command, stroke: "" };
        break;
      }

      case "RG":
      case "G":
      case "K": {
        const command = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, stroke: command, strokeSpace: undefined };
        break;
      }

      case "SC":
      case "SCN": {
        const command = stream.rawText.slice(op.startOffset, op.endOffset);
        state.paint = { ...state.paint, stroke: command };
        break;
      }

      case "BT": {
        inTextObject = true;
        btBlockCounter++;
        currentBtStartIndex = op.index;
        opsInCurrentBt = [];
        state.tm = [1, 0, 0, 1, 0, 0];
        state.tlm = [1, 0, 0, 1, 0, 0];
        hadPositionOpSinceLastText = true;
        lastPositionOpIndex = null;
        break;
      }

      case "ET": {
        for (const tOp of opsInCurrentBt) {
          tOp.btEndOpIndex = op.index;
          tOp.isOnlyTextInBtBlock = opsInCurrentBt.length === 1;
        }
        inTextObject = false;
        opsInCurrentBt = [];
        lastPositionOpIndex = null;
        break;
      }

      case "Tf": {
        if (op.operands.length >= 2) {
          const nameTok = op.operands[0];
          state.fontKey =
            nameTok.type === "name"
              ? String(nameTok.value)
              : nameTok.raw.replace(/^\//, "");
          state.fontSize = getNumberOperand(op, 1, 12);
        }
        break;
      }

      case "TL": {
        state.leading = getNumberOperand(op, 0, state.leading);
        break;
      }

      case "Tc": {
        state.charSpacing = getNumberOperand(op, 0, 0);
        break;
      }

      case "Tw": {
        state.wordSpacing = getNumberOperand(op, 0, 0);
        break;
      }

      case "Tz": {
        state.horizontalScaling = getNumberOperand(op, 0, 100);
        break;
      }

      case "Ts": {
        state.textRise = getNumberOperand(op, 0, 0);
        break;
      }

      case "Tr": {
        state.renderingMode = getNumberOperand(op, 0, 0);
        break;
      }

      case "Tm": {
        if (op.operands.length >= 6) {
          const m: Matrix2D = [
            getNumberOperand(op, 0, 1),
            getNumberOperand(op, 1, 0),
            getNumberOperand(op, 2, 0),
            getNumberOperand(op, 3, 1),
            getNumberOperand(op, 4, 0),
            getNumberOperand(op, 5, 0),
          ];
          state.tm = [...m] as Matrix2D;
          state.tlm = [...m] as Matrix2D;
          hadPositionOpSinceLastText = true;
          lastPositionOpIndex = op.index;
        }
        break;
      }

      case "Td":
      case "TD": {
        if (op.operands.length >= 2) {
          const tx = getNumberOperand(op, 0, 0);
          const ty = getNumberOperand(op, 1, 0);
          if (op.operator === "TD") {
            state.leading = -ty;
          }
          state.tlm = multiplyMatrices([1, 0, 0, 1, tx, ty], state.tlm);
          state.tm = [...state.tlm] as Matrix2D;
          hadPositionOpSinceLastText = true;
          lastPositionOpIndex = op.index;
        }
        break;
      }

      case "T*": {
        state.tlm = multiplyMatrices([1, 0, 0, 1, 0, -state.leading], state.tlm);
        state.tm = [...state.tlm] as Matrix2D;
        hadPositionOpSinceLastText = true;
        lastPositionOpIndex = op.index;
        break;
      }

      case "Tj":
      case "'":
      case '"':
      case "TJ": {
        if (op.operator === "'") {
          state.tlm = multiplyMatrices([1, 0, 0, 1, 0, -state.leading], state.tlm);
          state.tm = [...state.tlm] as Matrix2D;
          hadPositionOpSinceLastText = true;
        } else if (op.operator === '"') {
          if (op.operands.length >= 3) {
            state.wordSpacing = getNumberOperand(op, 0, state.wordSpacing);
            state.charSpacing = getNumberOperand(op, 1, state.charSpacing);
          }
          state.tlm = multiplyMatrices([1, 0, 0, 1, 0, -state.leading], state.tlm);
          state.tm = [...state.tlm] as Matrix2D;
          hadPositionOpSinceLastText = true;
        }

        const fontInfo = state.fontKey ? fontMap.get(state.fontKey) ?? null : null;
        const snapshotBefore = cloneSnapshot(state);
        const effMatrix = multiplyMatrices(state.tm, state.ctm);
        const effFontSize =
          Math.abs(state.fontSize) * Math.hypot(effMatrix[2], effMatrix[3]);

        let decodedText = "";
        let totalAdvance = 0;

        if (op.operator === "TJ") {
          const arrTok = op.operands[0];
          const items =
            arrTok && arrTok.type === "array"
              ? (arrTok.value as PdfContentToken[])
              : [];

          for (const elem of items) {
            if (elem.type === "literal_string" || elem.type === "hex_string") {
              const bytes = elem.value as number[];
              const part = decodePdfStringBytes(bytes, fontInfo);
              decodedText += part;
              totalAdvance += computeTextAdvanceWidth(
                bytes,
                fontInfo,
                state.fontSize,
                state.charSpacing,
                state.wordSpacing,
                state.horizontalScaling
              );
            } else if (elem.type === "number") {
              const kern = elem.value as number;
              // Negative values shift rightward; large gaps behave as spaces
              if (
                kern <= -120 &&
                decodedText.length > 0 &&
                !decodedText.endsWith(" ")
              ) {
                decodedText += " ";
              }
              totalAdvance +=
                (-kern / 1000) *
                state.fontSize *
                (state.horizontalScaling / 100);
            }
          }
        } else {
          const strTok =
            op.operator === '"' ? op.operands[2] : op.operands[0];
          if (
            strTok &&
            (strTok.type === "literal_string" || strTok.type === "hex_string")
          ) {
            const bytes = strTok.value as number[];
            decodedText = decodePdfStringBytes(bytes, fontInfo);
            totalAdvance = computeTextAdvanceWidth(
              bytes,
              fontInfo,
              state.fontSize,
              state.charSpacing,
              state.wordSpacing,
              state.horizontalScaling
            );
          }
        }

        const extractedOp: ExtractedStreamTextOp = {
          operatorIndex: op.index,
          operator: op.operator,
          btBlockIndex: inTextObject ? btBlockCounter : -1,
          btStartOpIndex: inTextObject ? currentBtStartIndex : op.index,
          btEndOpIndex: op.index, // backfilled on ET
          decodedText,
          fontKey: state.fontKey,
          fontSize: state.fontSize,
          effectiveFontSize: Number((effFontSize || state.fontSize || 12).toFixed(2)),
          effectiveMatrix: effMatrix,
          baselineX: effMatrix[4],
          baselineY: effMatrix[5],
          stateBefore: snapshotBefore,
          estimatedTextAdvance: totalAdvance,
          dependsOnPrevAdvance: !hadPositionOpSinceLastText,
          precedingPositionOpIndex: lastPositionOpIndex,
          isOnlyTextInBtBlock: true, // updated on ET
          streamKey,
          streamPath,
          formDoOpIndices,
          outerCtm,
          outerPaint,
          resolvedFontInfo: fontInfo,
        };

        textOps.push(extractedOp);
        if (inTextObject) {
          opsInCurrentBt.push(extractedOp);
        }

        // Advance text matrix Tm (Tlm does not advance during Tj/TJ)
        state.tm = multiplyMatrices([1, 0, 0, 1, totalAdvance, 0], state.tm);
        hadPositionOpSinceLastText = false;
        lastPositionOpIndex = null;
        break;
      }

      case "Do": {
        if (op.operands.length >= 1) {
          const nameTok = op.operands[0];
          const xName =
            nameTok.type === "name"
              ? String(nameTok.value)
              : nameTok.raw.replace(/^\//, "");
          const subtype = xObjectSubtypes.get(xName);
          if (subtype === "Form") {
            if (!invokedFormXObjects.includes(xName)) {
              invokedFormXObjects.push(xName);
            }
            const depth = options._depth ?? 0;
            const shouldTraverse =
              options.traverseFormXObjects !== false && depth < 8;
            if (shouldTraverse && activeResources) {
              const formEntry = resolveXObjectEntry(activeResources, xName);
              const visited = options._visitedStreams ?? new Set<PDFStream>();
              if (
                formEntry &&
                formEntry.subtype === "Form" &&
                !visited.has(formEntry.stream)
              ) {
                visited.add(formEntry.stream);
                try {
                  const formMatrix = readMatrixFromDict(
                    formEntry.stream.dict,
                    "Matrix"
                  );
                  const childInitialCtm = multiplyMatrices(formMatrix, state.ctm);
                  const formRes =
                    formEntry.stream.dict.lookupMaybe(
                      PDFName.of("Resources"),
                      PDFDict
                    ) ?? activeResources;
                  const childFontMap = inspectFontsFromResources(formRes, fontMap);
                  const childBytes = decodePdfStreamBytes(formEntry.stream);
                  const childRaw = bytesToLatin1(childBytes);
                  const childParsed = parseContentStream(childRaw);
                  const nextKey = `${streamKey}/${xName}#${op.index}`;
                  const childSummary = extractStreamTextOps(
                    childParsed,
                    childFontMap,
                    pageLeaf,
                    {
                      initialCtm: childInitialCtm,
                      initialPaint: state.paint,
                      streamKey: nextKey,
                      streamPath: [...streamPath, xName],
                      formDoOpIndices: [...formDoOpIndices, op.index],
                      traverseFormXObjects: true,
                      _resources: formRes,
                      _visitedStreams: visited,
                      _depth: depth + 1,
                    }
                  );

                  for (const nestedOp of childSummary.textOps) {
                    textOps.push(nestedOp);
                  }
                  for (const nestedForm of childSummary.invokedFormXObjects) {
                    if (!invokedFormXObjects.includes(nestedForm)) {
                      invokedFormXObjects.push(nestedForm);
                    }
                  }
                } finally {
                  visited.delete(formEntry.stream);
                }
              }
            }
          }
        }
        break;
      }

      default:
        break;
    }
  }

  // Handle unclosed BT block gracefully if malformed stream
  for (const tOp of opsInCurrentBt) {
    tOp.isOnlyTextInBtBlock = opsInCurrentBt.length === 1;
  }

  return {
    stream,
    textOps,
    invokedFormXObjects,
    formXObjectCount: invokedFormXObjects.length,
    endOfStreamCtm: [...state.ctm] as Matrix2D,
  };
}
