import { PDFTextBounds, PDFTextItem } from "@/types/pdf";

/**
 * Normalizes internal PDF font identifiers (e.g. "BAAAAA+ArialMT", "g_d0_f1")
 * into user-friendly font family names, detecting bold and italic styles.
 */
export function normalizeFontFamily(rawFontName: string): {
  family: string;
  isBold: boolean;
  isItalic: boolean;
} {
  if (!rawFontName) {
    return { family: "sans-serif", isBold: false, isItalic: false };
  }

  // Strip leading slash or subset prefix (e.g. "BAAAAA+Arial" -> "Arial")
  let cleanName = rawFontName.replace(/^\//, "");
  const plusIdx = cleanName.indexOf("+");
  if (plusIdx !== -1 && plusIdx <= 7) {
    cleanName = cleanName.slice(plusIdx + 1);
  }

  const isBold = /bold|black|heavy/i.test(cleanName);
  const isItalic = /italic|oblique/i.test(cleanName);

  // Common font mapping table
  const lower = cleanName.toLowerCase();
  let family = "sans-serif";

  if (lower.includes("arial")) {
    family = "Arial";
  } else if (lower.includes("helvetica")) {
    family = "Helvetica";
  } else if (lower.includes("times") || lower.includes("roman")) {
    family = "Times New Roman";
  } else if (lower.includes("courier")) {
    family = "Courier New";
  } else if (lower.includes("georgia")) {
    family = "Georgia";
  } else if (lower.includes("verdana")) {
    family = "Verdana";
  } else if (lower.includes("trebuchet")) {
    family = "Trebuchet MS";
  } else if (lower.includes("tahoma")) {
    family = "Tahoma";
  } else if (lower.includes("garamond")) {
    family = "Garamond";
  } else if (lower.includes("calibri")) {
    family = "Calibri";
  } else if (lower.includes("cambria")) {
    family = "Cambria";
  } else if (lower.includes("roboto")) {
    family = "Roboto";
  } else if (lower.includes("open") && lower.includes("sans")) {
    family = "Open Sans";
  } else {
    // Fallback: strip postfixes like "-Regular", "MT", "PSMT"
    const stripped = cleanName
      .replace(/-(Regular|Bold|Italic|BoldItalic|Oblique|Roman|PSMT|MT)$/i, "")
      .replace(/(PSMT|MT)$/i, "");
    family = stripped || "sans-serif";
  }

  return { family, isBold, isItalic };
}

/**
 * Computes an accurate bounding box in PDF point coordinates (bottom-left origin)
 * from a PDF.js text item transform matrix, dimensions, and font metrics.
 */
export function computeItemBounds(
  transform: number[],
  width: number,
  height: number,
  fontMetrics?: { ascent?: number; descent?: number }
): { bounds: PDFTextBounds; fontSize: number } {
  // Extract font scale from transformation matrix
  // transform = [scaleX, skewY, skewX, scaleY, transX, transY]
  const scaleX = Math.hypot(transform[0] || 0, transform[1] || 0);
  const scaleY = Math.hypot(transform[2] || 0, transform[3] || 0);
  const fontSize = scaleY || scaleX || (height > 0 ? height : 12);

  const transX = transform[4] || 0;
  const transY = transform[5] || 0;

  // Descent is typically negative (e.g. -0.2), representing baseline-to-bottom distance
  const descent = fontMetrics?.descent;
  const descentRatio =
    typeof descent === "number" && Number.isFinite(descent) ? -Math.abs(descent) : -0.2;

  const w = width > 0 ? width : Math.max(1, fontSize * 0.5);
  const h = height > 0 ? Math.max(height, fontSize) : fontSize;
  const advanceX = scaleX ? (transform[0] / scaleX) * w : w;
  const advanceY = scaleX ? (transform[1] / scaleX) * w : 0;
  const upX = scaleY ? transform[2] / scaleY : 0;
  const upY = scaleY ? transform[3] / scaleY : 1;
  const bottom = descentRatio * fontSize;
  const heightX = upX * h;
  const heightY = upY * h;

  return {
    bounds: {
      x: transX + upX * bottom + Math.min(0, advanceX) + Math.min(0, heightX),
      y: transY + upY * bottom + Math.min(0, advanceY) + Math.min(0, heightY),
      width: Math.abs(advanceX) + Math.abs(heightX),
      height: Math.abs(advanceY) + Math.abs(heightY),
    },
    fontSize: Number(fontSize.toFixed(2)),
  };
}

/**
 * Computes the union bounding box enclosing a list of individual bounds.
 */
export function unionBounds(boundsList: PDFTextBounds[]): PDFTextBounds {
  if (boundsList.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of boundsList) {
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  return {
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number(Math.max(0, maxX - minX).toFixed(2)),
    height: Number(Math.max(0, maxY - minY).toFixed(2)),
  };
}

/**
 * Determines whether two consecutive text items belong to the same text line
 * based on baseline alignment, font size similarity, and horizontal proximity.
 */
export function areItemsOnSameLine(a: PDFTextItem, b: PDFTextItem): boolean {
  // 1. Compare baselines (transY = transform[5])
  const baselineDiff = Math.abs((a.transform[5] || 0) - (b.transform[5] || 0));
  const maxBaselineTolerance = Math.max(3, Math.min(a.style.fontSize, b.style.fontSize) * 0.35);
  if (baselineDiff > maxBaselineTolerance) {
    return false;
  }

  // 2. Compare font sizes
  const sizeDiff = Math.abs(a.style.fontSize - b.style.fontSize);
  const maxSizeTolerance = Math.max(3, a.style.fontSize * 0.35);
  if (sizeDiff > maxSizeTolerance) {
    return false;
  }

  // 3. Compare horizontal reading order and proximity
  // Item b should follow item a
  const aRight = a.bounds.x + a.bounds.width;
  const gap = b.bounds.x - aRight;

  // Allow slight negative gap (kerning overlap), but prohibit large gaps or backwards items
  const maxOverlap = -Math.max(4, a.style.fontSize * 0.25);
  const maxGap = Math.max(16, a.style.fontSize * 1.5);

  return gap >= maxOverlap && gap <= maxGap;
}

