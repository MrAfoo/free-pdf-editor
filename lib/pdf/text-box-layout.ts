import { StandardFontEmbedder } from "pdf-lib";
import type { TextAnnotation } from "@/types/pdf";

const fonts = {
  Helvetica: "Helvetica",
  TimesRoman: "Times-Roman",
  Courier: "Courier",
} as const;

export const textBoxCssFonts = {
  Helvetica: "Helvetica, Arial, sans-serif",
  TimesRoman: '"Times New Roman", Times, serif',
  Courier: '"Courier New", Courier, monospace',
};

const metrics = new Map<string, StandardFontEmbedder>();

export function getTextBoxFont(family: TextAnnotation["fontFamily"]) {
  return fonts[family] ?? fonts.Helvetica;
}

export function layoutTextBox(box: Pick<TextAnnotation, "text" | "fontFamily" | "fontSize" | "width" | "height">) {
  const fontName = getTextBoxFont(box.fontFamily);
  let font = metrics.get(fontName);
  if (!font) {
    // The embedder declares a separate enum for the same Standard 14 names.
    font = StandardFontEmbedder.for(fontName as Parameters<typeof StandardFontEmbedder.for>[0]);
    metrics.set(fontName, font);
  }

  const size = box.fontSize || 16;
  const measure = (text: string) => {
    // Let the browser display unsupported glyphs while editing a Standard 14 text box.
    const measurable = Array.from(text, (character) =>
      font.encoding.canEncodeUnicodeCodePoint(character.codePointAt(0)!) ? character : "?"
    ).join("");
    return font.widthOfTextAtSize(measurable, size);
  };
  const lines: string[] = [];
  const width = Math.max(0, box.width);

  const text = (box.text ?? "").replace(/\t|\u0085|\u2028|\u2029/g, "    ").replace(/[\b\v]/g, "");
  for (const paragraph of text.split(/\r\n?|\n|\f/)) {
    let line = "";
    let spacing = "";
    for (const token of paragraph.match(/ +|[^ ]+/g) ?? []) {
      if (token.startsWith(" ") && line) {
        spacing = token;
        continue;
      }
      const candidate = line + spacing + token;
      if (line && measure(candidate) > width) {
        lines.push(line);
        line = "";
      } else if (line) {
        line = candidate;
        spacing = "";
        continue;
      }
      spacing = "";
      for (const character of token) {
        if (line && measure(line + character) > width) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line + spacing);
  }

  return lines.map((text, index) => ({
    text,
    width: measure(text),
    baseline: Math.min(box.height, size) + index * size * 1.25,
  }));
}
