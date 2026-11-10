import type { PDFPageProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import {
  PDFTextBlock,
  PDFTextItem,
  PDFTextStyle,
} from "@/types/pdf";
import {
  computeItemBounds,
  normalizeFontFamily,
  unionBounds,
  areItemsOnSameLine,
} from "@/lib/pdf/text-bounds";

export interface PageTextExtractionResult {
  pageIndex: number;
  pageNumber: number;
  items: PDFTextItem[];
  blocks: PDFTextBlock[];
}

// In-memory cache for extracted page text per page proxy
const extractionCache = new WeakMap<PDFPageProxy, PageTextExtractionResult>();

export function clearTextExtractionCache(): void {
  // WeakMap entries are garbage collected automatically with pageProxy instances
}

/**
 * Extracts and clusters all text elements from a PDF page proxy into structured
 * PDFTextItems and cohesive PDFTextBlocks suitable for Acrobat-style selection.
 */
export async function extractPageText(
  pageProxy: PDFPageProxy,
  pageIndex: number,
  forceRefresh: boolean = false
): Promise<PageTextExtractionResult> {
  if (!forceRefresh && extractionCache.has(pageProxy)) {
    return extractionCache.get(pageProxy)!;
  }

  const pageNumber = pageIndex + 1;
  const textContent = await pageProxy.getTextContent({
    includeMarkedContent: true,
  });

  const styles = textContent.styles || {};
  const rawItems = textContent.items || [];

  const extractedItems: PDFTextItem[] = [];
  let itemCounter = 0;

  for (const raw of rawItems) {
    // Skip marked content boundaries (structural tags without text)
    if (!("str" in raw)) {
      continue;
    }

    const item = raw as TextItem;
    const text = item.str;

    // Skip empty items without visual footprint
    if (text === "" && item.width <= 0) {
      continue;
    }

    const fontStyle = styles[item.fontName];
    const { family, isBold, isItalic } = normalizeFontFamily(item.fontName);

    const { bounds, fontSize } = computeItemBounds(
      item.transform,
      item.width,
      item.height,
      fontStyle
        ? {
            ascent: fontStyle.ascent,
            descent: fontStyle.descent,
          }
        : undefined
    );

    const style: PDFTextStyle = {
      fontName: item.fontName || "Helvetica",
      fontFamily: family,
      fontSize,
      color: "#000000",
      isBold,
      isItalic,
      ascent: fontStyle?.ascent,
      descent: fontStyle?.descent,
    };

    const textItem: PDFTextItem = {
      id: `p${pageIndex}-i${itemCounter++}`,
      itemIndex: itemCounter - 1,
      pageIndex,
      pageNumber,
      text,
      fontName: item.fontName || "Helvetica",
      transform: Array.from(item.transform),
      width: Number(item.width.toFixed(2)),
      height: Number(item.height.toFixed(2)),
      dir: item.dir || "ltr",
      hasEOL: !!item.hasEOL,
      bounds,
      style,
    };

    extractedItems.push(textItem);
  }

  // Sort items in natural reading order:
  // Top-to-bottom (PDF y is descending), then left-to-right (PDF x is ascending)
  extractedItems.sort((a, b) => {
    const aY = a.transform[5] || a.bounds.y;
    const bY = b.transform[5] || b.bounds.y;

    // Check if on approximately the same line (within ~3 points)
    if (Math.abs(aY - bY) > 3) {
      return bY - aY; // Higher y comes first (higher on page)
    }

    // On same line, sort left to right
    return a.bounds.x - b.bounds.x;
  });

  // Cluster adjacent items into cohesive PDFTextBlocks
  const blocks = clusterItemsIntoBlocks(extractedItems, pageIndex, pageNumber);

  const result: PageTextExtractionResult = {
    pageIndex,
    pageNumber,
    items: extractedItems,
    blocks,
  };

  extractionCache.set(pageProxy, result);
  return result;
}

/**
 * Clusters an array of text items into lines and paragraphs (PDFTextBlocks).
 */
export function clusterItemsIntoBlocks(
  items: PDFTextItem[],
  pageIndex: number,
  pageNumber: number
): PDFTextBlock[] {
  if (items.length === 0) return [];

  const blocks: PDFTextBlock[] = [];
  let currentGroup: PDFTextItem[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    if (currentGroup.length === 0) {
      currentGroup.push(item);
      continue;
    }

    const prevItem = currentGroup[currentGroup.length - 1];

    if (areItemsOnSameLine(prevItem, item)) {
      currentGroup.push(item);
    } else {
      // Finalize current block and start new group
      blocks.push(buildBlockFromItems(currentGroup, pageIndex, pageNumber, blocks.length));
      currentGroup = [item];
    }
  }

  if (currentGroup.length > 0) {
    blocks.push(buildBlockFromItems(currentGroup, pageIndex, pageNumber, blocks.length));
  }

  return blocks;
}

/**
 * Helper to construct a PDFTextBlock from grouped items, handling word-spacing logic.
 */
function buildBlockFromItems(
  groupItems: PDFTextItem[],
  pageIndex: number,
  pageNumber: number,
  blockIndex: number
): PDFTextBlock {
  let combinedText = "";

  for (let i = 0; i < groupItems.length; i++) {
    const item = groupItems[i];
    if (i === 0) {
      combinedText = item.text;
    } else {
      const prev = groupItems[i - 1];
      const prevEnd = prev.bounds.x + prev.bounds.width;
      const gap = item.bounds.x - prevEnd;

      // Determine if a space character should be inserted between items
      const needsSpace =
        gap > Math.max(2, prev.style.fontSize * 0.2) &&
        !combinedText.endsWith(" ") &&
        !item.text.startsWith(" ");

      combinedText += (needsSpace ? " " : "") + item.text;
    }
  }

  const dominantItem = groupItems[0];
  const bounds = unionBounds(groupItems.map((i) => i.bounds));

  return {
    id: `p${pageIndex}-b${blockIndex}`,
    pageIndex,
    pageNumber,
    text: combinedText,
    bounds,
    style: dominantItem.style,
    items: groupItems,
  };
}

