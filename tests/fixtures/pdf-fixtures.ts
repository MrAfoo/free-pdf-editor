import { PDFDocument, degrees } from "pdf-lib";

/**
 * Creates a valid single-page PDF binary.
 */
export async function createSinglePagePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([612, 792]);
  return await pdfDoc.save();
}

/**
 * Creates a valid multi-page PDF binary.
 */
export async function createMultiPagePdf(pageCount: number = 5): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = pdfDoc.addPage([612, 792]);
    page.drawText(`Page ${i + 1}`);
  }
  return await pdfDoc.save();
}

/**
 * Creates a PDF with rotated pages (e.g. 90 degrees).
 */
export async function createRotatedPagePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page1 = pdfDoc.addPage([612, 792]);
  page1.setRotation(degrees(90));
  const page2 = pdfDoc.addPage([612, 792]);
  page2.setRotation(degrees(180));
  return await pdfDoc.save();
}

/**
 * Creates a larger document with many pages.
 */
export async function createLargeDocumentPdf(pageCount: number = 25): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    pdfDoc.addPage([612, 792]);
  }
  return await pdfDoc.save();
}

/**
 * Creates a PDF with specific text elements at given coordinates.
 */
export async function createPdfWithCustomText(
  lines: { text: string; x: number; y: number; size?: number }[]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]);
  for (const line of lines) {
    page.drawText(line.text, {
      x: line.x,
      y: line.y,
      size: line.size || 12,
    });
  }
  return await pdfDoc.save();
}


