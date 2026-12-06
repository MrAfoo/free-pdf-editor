import {
  PDFDocument,
  degrees,
  rgb,
  type PDFFont,
} from "pdf-lib";
import JSZip from "jszip";
import {
  Annotation,
  ExistingImageEdit,
  ExistingTextEdit,
  PDFPageInfo,
  TextAnnotation,
  ImageAnnotation,
  DrawingAnnotation,
  HighlightAnnotation,
} from "@/types/pdf";
import { hexToRgb, normalizeImageRotation, rotateOffset } from "@/lib/pdf/annotations";
import { getTextBoxFont, layoutTextBox } from "@/lib/pdf/text-box-layout";
import { prepareFormForExport } from "@/lib/pdf/fill-form";
import type { FormEdits } from "@/lib/pdf/form-fields";
import { matchesPageKey } from "@/lib/pdf/page-operations";
import {
  applyImageEditsToPageAsync,
  applyTextEditsToPageAsync,
  embedImageDataUrl,
} from "@/lib/pdf/editing-engine";

export interface ExportPdfOptions {
  originalBytes: Uint8Array;
  pages: PDFPageInfo[];
  annotations?: Annotation[];
  textEdits?: ExistingTextEdit[];
  imageEdits?: ExistingImageEdit[];
  formEdits?: FormEdits;
  flattenForms?: boolean;
}

/**
 * Generates an updated PDF binary by applying content-stream text edits, existing
 * embedded image edits, page reordering, rotations, deletions, and rendering all
 * user annotations (text overlays, drawings, highlights, images) using pdf-lib.
 */
export async function exportModifiedPDF(
  options: ExportPdfOptions
): Promise<Uint8Array> {
  const {
    originalBytes,
    pages,
    annotations = [],
    textEdits = [],
    imageEdits = [],
    formEdits,
    flattenForms = false,
  } = options;

  if (!originalBytes || originalBytes.byteLength === 0) {
    throw new Error("No source document bytes provided for export.");
  }

  const activePages = pages.filter((p) => !p.isDeleted);
  if (activePages.length === 0) {
    throw new Error("Cannot export an empty PDF document (all pages deleted).");
  }

  // Load the source PDF
  const sourcePdfDoc = await PDFDocument.load(originalBytes, {
    ignoreEncryption: false,
  });

  const hasOriginalPageOrder =
    activePages.length === sourcePdfDoc.getPageCount() &&
    activePages.every((page, index) => page.pageIndex === index && page.sourceType !== "blank");
  const canKeepForm = await prepareFormForExport(
    sourcePdfDoc,
    formEdits,
    flattenForms || (!hasOriginalPageOrder && Boolean(formEdits?.size))
  );
  // Copying pages does not copy the catalog's AcroForm. Keep the source page
  // tree when saving an editable form with the original page structure.
  const keepSourcePages = hasOriginalPageOrder && canKeepForm;
  const newPdfDoc = keepSourcePages ? sourcePdfDoc : await PDFDocument.create();

  // Font cache for standard PDF fonts
  const fontCache = new Map<string, PDFFont>();
  const getStandardFont = async (
    fontFamily: "Helvetica" | "TimesRoman" | "Courier" = "Helvetica"
  ): Promise<PDFFont> => {
    const fontName = getTextBoxFont(fontFamily);

    if (!fontCache.has(fontName)) {
      const embedded = await newPdfDoc.embedFont(fontName);
      fontCache.set(fontName, embedded);
    }
    return fontCache.get(fontName)!;
  };

  // Copy non-blank source pages: batch first occurrences for speed, and use isolated
  // copyPages() calls for duplicates so each duplicate owns independent /Contents & /Resources.
  const seenOriginalIndices = new Set<number>();
  const batchIndices: number[] = [];
  for (const p of activePages) {
    if (p.sourceType !== "blank" && p.pageIndex >= 0 && !seenOriginalIndices.has(p.pageIndex)) {
      seenOriginalIndices.add(p.pageIndex);
      batchIndices.push(p.pageIndex);
    }
  }

  const batchCopied =
    !keepSourcePages && batchIndices.length > 0
      ? await newPdfDoc.copyPages(sourcePdfDoc, batchIndices)
      : [];
  const firstCopyBySourceIndex = new Map<number, (typeof batchCopied)[number]>();
  for (let b = 0; b < batchIndices.length; b++) {
    firstCopyBySourceIndex.set(batchIndices[b], batchCopied[b]);
  }
  const consumedFirstCopy = new Set<number>();

  for (let i = 0; i < activePages.length; i++) {
    const pageState = activePages[i];
    const isBlankPage =
      pageState.sourceType === "blank" || pageState.pageIndex < 0;

    let copiedPage;
    if (keepSourcePages) {
      copiedPage = sourcePdfDoc.getPage(pageState.pageIndex);
    } else if (isBlankPage) {
      copiedPage = newPdfDoc.addPage([
        pageState.dimensions.width || 612,
        pageState.dimensions.height || 792,
      ]);
    } else if (!consumedFirstCopy.has(pageState.pageIndex)) {
      consumedFirstCopy.add(pageState.pageIndex);
      copiedPage = firstCopyBySourceIndex.get(pageState.pageIndex)!;
    } else {
      const [isolatedDuplicate] = await newPdfDoc.copyPages(sourcePdfDoc, [
        pageState.pageIndex,
      ]);
      copiedPage = isolatedDuplicate;
    }

    if (!isBlankPage) {
      // Apply existing PDF content-stream text edits & typography styling (Phase 7.2 & 7.3)
      const pageTextEdits = textEdits.filter((e) =>
        matchesPageKey(e, pageState)
      );
      if (pageTextEdits.length > 0) {
        const editResult = await applyTextEditsToPageAsync(
          newPdfDoc,
          copiedPage,
          pageTextEdits
        );
        if (!editResult.success && editResult.errors.length > 0) {
          throw new Error(editResult.errors[0]);
        }
      }

      // Apply existing embedded PDF image edits (delete, move, resize, replace)
      const pageImageEdits = imageEdits.filter((e) =>
        matchesPageKey(e, pageState)
      );
      if (pageImageEdits.length > 0) {
        const imageEditResult = await applyImageEditsToPageAsync(
          newPdfDoc,
          copiedPage,
          pageImageEdits
        );
        if (!imageEditResult.success && imageEditResult.errors.length > 0) {
          throw new Error(imageEditResult.errors[0]);
        }
      }
    }

    // Find all annotations attached to this page instance (keyed by uid when present)
    const pageAnnotations = annotations.filter((a) =>
      matchesPageKey(a, pageState)
    );

    // Render annotations onto the page before finalizing page rotation
    for (const annot of pageAnnotations) {
      try {
        switch (annot.type) {
          case "text": {
            const textAnnot = annot as TextAnnotation;
            const font = await getStandardFont(textAnnot.fontFamily);
            const colorRgb = hexToRgb(textAnnot.color || "#000000");
            for (const line of layoutTextBox(textAnnot)) {
              if (line.text.length > 0) {
                copiedPage.drawText(line.text, {
                  x: textAnnot.x,
                  y: textAnnot.y + textAnnot.height - line.baseline,
                  size: textAnnot.fontSize || 16,
                  font,
                  color: rgb(colorRgb.r, colorRgb.g, colorRgb.b),
                });
              }
            }
            break;
          }

          case "image": {
            const imageAnnot = annot as ImageAnnotation;
            if (!imageAnnot.imageDataUrl) break;
            const embeddedImage = await embedImageDataUrl(newPdfDoc, imageAnnot.imageDataUrl);
            const { x, y, width, height } = imageAnnot;
            const angle = -normalizeImageRotation(imageAnnot.rotation ?? 0);
            const origin = rotateOffset({ x: -width / 2, y: -height / 2 }, angle);
            copiedPage.drawImage(embeddedImage, {
              x: x + width / 2 + origin.x,
              y: y + height / 2 + origin.y,
              width,
              height,
              rotate: degrees(angle),
            });
            break;
          }

          case "draw": {
            const drawAnnot = annot as DrawingAnnotation;
            const points = drawAnnot.points || [];
            const strokeRgb = hexToRgb(drawAnnot.strokeColor || "#000000");
            const thickness = drawAnnot.strokeWidth || 2;
            const color = rgb(strokeRgb.r, strokeRgb.g, strokeRgb.b);

            if (points.length > 1) {
              for (let p = 0; p < points.length - 1; p++) {
                copiedPage.drawLine({
                  start: { x: points[p].x, y: points[p].y },
                  end: { x: points[p + 1].x, y: points[p + 1].y },
                  thickness,
                  color,
                });
              }
            } else if (points.length === 1) {
              copiedPage.drawCircle({
                x: points[0].x,
                y: points[0].y,
                size: thickness / 2,
                color,
              });
            }
            break;
          }

          case "highlight": {
            const highlightAnnot = annot as HighlightAnnotation;
            const highlightRgb = hexToRgb(highlightAnnot.color || "#fbbf24");
            copiedPage.drawRectangle({
              x: highlightAnnot.x,
              y: highlightAnnot.y,
              width: highlightAnnot.width,
              height: highlightAnnot.height,
              color: rgb(highlightRgb.r, highlightRgb.g, highlightRgb.b),
              opacity: highlightAnnot.opacity ?? 0.35,
            });
            break;
          }
        }
      } catch (annotErr) {
        // Continue drawing other annotations even if one fails
        console.warn(`Could not render annotation ${annot.id}:`, annotErr);
      }
    }

    // Apply rotation
    copiedPage.setRotation(degrees(pageState.rotation));

    // addPage() already inserted blank pages into newPdfDoc; copied pages must be appended
    if (!isBlankPage && !keepSourcePages) {
      newPdfDoc.addPage(copiedPage);
    }
  }

  // Save the result
  return await newPdfDoc.save({ updateFieldAppearances: false });
}

/**
 * Triggers a browser download for a generated Blob and revokes the temporary object URL.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const objectUrl = URL.createObjectURL(blob);
  const downloadLink = document.createElement("a");
  downloadLink.href = objectUrl;
  downloadLink.download = filename;
  document.body.appendChild(downloadLink);
  downloadLink.click();
  document.body.removeChild(downloadLink);

  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

/**
 * Triggers a browser file download for arbitrary binary bytes and MIME type.
 */
export function downloadFileBytes(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([bytes as BlobPart], { type: mimeType });
  downloadBlob(blob, filename);
}

/**
 * Triggers a browser file download of PDF binary data.
 */
export function downloadPdfBytes(bytes: Uint8Array, filename: string): void {
  const resolvedName = filename.toLowerCase().endsWith(".pdf")
    ? filename
    : `${filename}.pdf`;
  downloadFileBytes(bytes, resolvedName, "application/pdf");
}

export interface ZipArchiveEntry {
  name: string;
  bytes: Uint8Array;
}

/**
 * Packages files into a ZIP archive incrementally and clears local buffer references
 * as entries are absorbed to minimize peak retained memory.
 */
export async function buildZipBytes(
  files: ZipArchiveEntry[],
  onProgress?: (percent: number) => void
): Promise<Uint8Array> {
  if (!files || files.length === 0) {
    throw new Error("No files provided to bundle into a ZIP archive.");
  }

  const zip = new JSZip();
  const working = files.map((entry) => ({ ...entry }));

  for (let i = 0; i < working.length; i++) {
    const entry = working[i];
    zip.file(entry.name, entry.bytes);
    // Release local wrapper reference immediately after JSZip registers the entry
    working[i] = { name: entry.name, bytes: new Uint8Array(0) };
  }

  return await zip.generateAsync(
    {
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      onProgress?.(Math.round(metadata.percent));
    }
  );
}

/**
 * Packages files into a `.zip` archive incrementally, releases intermediate buffers,
 * and triggers a browser download.
 */
export async function downloadFilesAsZip(
  files: ZipArchiveEntry[],
  zipName: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  if (!files || files.length === 0) {
    throw new Error("No files provided to download as ZIP.");
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const resolvedName = zipName.toLowerCase().endsWith(".zip")
    ? zipName
    : `${zipName}.zip`;
  const zipBytes = await buildZipBytes(files, onProgress);
  downloadFileBytes(zipBytes, resolvedName, "application/zip");
}
