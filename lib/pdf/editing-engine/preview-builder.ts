import { degrees, PDFDocument } from "pdf-lib";
import { ExistingImageEdit, ExistingTextEdit } from "@/types/pdf";
import { applyImageEditsToPageAsync } from "./image-mutator";
import { getCachedSourcePdfDocument } from "./source-doc-cache";
import { applyTextEditsToPageAsync } from "./text-mutator";

/**
 * Generates a lightweight single-page PDF binary with current page text edits,
 * typography styles, and embedded image edits applied for true WYSIWYG live
 * preview rendering via PDF.js without touching original bytes.
 */
export async function buildSinglePagePreviewPdf(
  originalBytes: Uint8Array,
  pageIndex: number,
  pageTextEdits: ExistingTextEdit[],
  rotation: number = 0,
  pageImageEdits: ExistingImageEdit[] = []
): Promise<Uint8Array> {
  const sourceDoc = await getCachedSourcePdfDocument(originalBytes);
  const previewDoc = await PDFDocument.create();
  const [copiedPage] = await previewDoc.copyPages(sourceDoc, [pageIndex]);

  let totalApplied = 0;
  const errors: string[] = [];

  if (pageTextEdits.length > 0) {
    const textRes = await applyTextEditsToPageAsync(
      previewDoc,
      copiedPage,
      pageTextEdits
    );
    totalApplied += textRes.appliedEditsCount;
    errors.push(...textRes.errors);
  }

  if (pageImageEdits.length > 0) {
    const imgRes = await applyImageEditsToPageAsync(
      previewDoc,
      copiedPage,
      pageImageEdits
    );
    totalApplied += imgRes.appliedEditsCount;
    errors.push(...imgRes.errors);
  }

  if (totalApplied === 0 && errors.length > 0) {
    throw new Error(errors[0]);
  }

  copiedPage.setRotation(degrees(rotation));
  previewDoc.addPage(copiedPage);
  return await previewDoc.save();
}
