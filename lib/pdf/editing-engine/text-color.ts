import type { TextColorRange } from "@/types/pdf";
import { hexToRgb } from "@/lib/pdf/annotations";
import { formatPdfHexString, formatPdfNumber } from "./content-stream-writer";
import { decodePdfStringBytes } from "./encoding";
import type {
  ContentStreamOperator,
  ExtractedStreamTextOp,
  FontResourceInfo,
  PdfContentToken,
  TextGraphicsSnapshot,
} from "./types";

export function buildRgbFillCommand(hex: string, renderingMode: number): string {
  const { r, g, b } = hexToRgb(hex);
  const rgb = [r, g, b].map(formatPdfNumber).join(" ");
  return usesStroke(renderingMode) ? `${rgb} rg\n${rgb} RG` : `${rgb} rg`;
}

function usesStroke(renderingMode: number): boolean {
  const mode = renderingMode & 3;
  return mode === 1 || mode === 2;
}

export function restorePaint(snapshot: TextGraphicsSnapshot): string {
  const { paint, renderingMode } = snapshot;
  const commands = [paint.fillSpace, paint.fill];
  if (usesStroke(renderingMode)) commands.push(paint.strokeSpace, paint.stroke);
  return commands.filter(Boolean).join("\n");
}

export function buildColoredReplacementSequence(
  text: string,
  ranges: TextColorRange[],
  encode: (text: string) => string,
  lineHeight: number,
  snapshot: TextGraphicsSnapshot,
  baseColor?: string
): string {
  const base = baseColor ? buildRgbFillCommand(baseColor, snapshot.renderingMode) : restorePaint(snapshot);
  const commands: string[] = [];
  let offset = 0;
  let color: string | undefined;

  for (const line of text.split(/(\r\n|\r|\n)/)) {
    if (/^[\r\n]/.test(line)) {
      commands.push(`0 ${formatPdfNumber(-Math.abs(lineHeight || 14))} Td`);
    } else if (line) {
      const end = offset + line.length;
      let start = offset;
      const show = (to: number, nextColor?: string) => {
        if (to <= start) return;
        if (color !== nextColor) {
          commands.push(nextColor ? buildRgbFillCommand(nextColor, snapshot.renderingMode) : base);
          color = nextColor;
        }
        commands.push(`${encode(text.slice(start, to))} Tj`);
        start = to;
      };
      for (const range of ranges) {
        if (range.end <= start || range.start >= end) continue;
        show(Math.min(range.start, end));
        show(Math.min(range.end, end), range.color);
      }
      show(end);
    }
    offset += line.length;
  }

  if (color) commands.push(base);
  return commands.join("\n");
}

/**
 * Splits existing strings at glyph boundaries and leaves TJ adjustments in
 * their original order. The line keeps its encoded glyphs and text advance.
 */
export function buildOriginalColorSequences(
  operators: ContentStreamOperator[],
  matchedOps: ExtractedStreamTextOp[],
  fontMap: Map<string, FontResourceInfo>,
  text: string,
  ranges: TextColorRange[],
  baseColor?: string
): Map<number, string> | null {
  const positions: Array<{ char: string; offset: number }> = [];
  let offset = 0;
  for (const char of text) {
    if (!/\s/u.test(char)) positions.push({ char, offset });
    offset += char.length;
  }

  let position = 0;
  let matchedColor = false;
  const replacements = new Map<number, string>();

  for (const op of matchedOps) {
    const ast = operators[op.operatorIndex];
    const isArray = ast.operator === "TJ";
    const tokens = isArray ? ast.operands[0]?.value as PdfContentToken[] | undefined
      : [ast.operands[ast.operator === '"' ? 2 : 0]];
    const fontInfo = op.resolvedFontInfo ?? (op.fontKey ? fontMap.get(op.fontKey) : undefined);
    const byteWidth = fontInfo?.isTwoByteCID ? 2 : 1;
    const { renderingMode } = op.stateBefore;
    const base = baseColor ? buildRgbFillCommand(baseColor, renderingMode) : restorePaint(op.stateBefore);
    const commands: string[] = [];
    let operands: string[] = [];
    let color: string | undefined;
    let hasColor = false;

    const flush = () => {
      if (operands.length === 0) return;
      commands.push(isArray ? `[${operands.join(" ")}] TJ` : `${operands[0]} Tj`);
      operands = [];
    };

    for (const token of tokens ?? []) {
      if (!token) return null;
      if (token.type === "number" && isArray) {
        operands.push(token.raw);
        continue;
      }
      if (token.type !== "literal_string" && token.type !== "hex_string") return null;
      const bytes = token.value as number[];
      if (bytes.length % byteWidth !== 0) return null;
      let start = 0;

      for (let end = 0; end < bytes.length; end += byteWidth) {
        const glyph = decodePdfStringBytes(bytes.slice(end, end + byteWidth), fontInfo);
        let nextColor: string | undefined;
        for (const char of glyph) {
          if (/\s/u.test(char)) continue;
          const source = positions[position++];
          if (source?.char !== char) return null;
          nextColor ??= ranges.find((range) =>
            range.start < source.offset + char.length && range.end > source.offset
          )?.color;
        }
        if (color === nextColor) continue;
        if (end > start) operands.push(formatPdfHexString(bytes.slice(start, end)));
        flush();
        commands.push(nextColor ? buildRgbFillCommand(nextColor, renderingMode) : base);
        start = end;
        color = nextColor;
        hasColor ||= Boolean(color);
      }

      if (bytes.length > start) operands.push(formatPdfHexString(bytes.slice(start)));
    }

    if (!hasColor) continue;
    flush();
    if (color) commands.push(base);
    replacements.set(op.operatorIndex, commands.join("\n"));
    matchedColor = true;
  }

  return position === positions.length && matchedColor ? replacements : null;
}
