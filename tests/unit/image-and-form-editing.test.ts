import { describe, it, expect } from "vitest";
import { deflateSync } from "node:zlib";
import {
  PDFDocument,
  PDFName,
  StandardFonts,
  rgb,
} from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import {
  analyzePageContent,
  applyTextEditsToPageAsync,
  buildSinglePagePreviewPdf,
  bytesToLatin1,
  extractImagesFromPdfBytes,
  extractPageContentStreamBytes,
} from "@/lib/pdf/editing-engine";
import { ExistingImageEdit, ExistingTextEdit, PDFPageInfo } from "@/types/pdf";

function makePagesInfo(pageCount: number): PDFPageInfo[] {
  return Array.from({ length: pageCount }, (_, i) => ({
    pageIndex: i,
    pageNumber: i + 1,
    rotation: 0,
    dimensions: { width: 612, height: 792 },
    isDeleted: false,
  }));
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function createSolidPngBytes(
  width: number,
  height: number,
  color: [number, number, number] = [30, 120, 220]
): Uint8Array {
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const idx = y * stride + 1 + x * 3;
      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
    }
  }

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk("IHDR", ihdr);
  const idatChunk = makePngChunk("IDAT", new Uint8Array(deflateSync(raw)));
  const iendChunk = makePngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let pos = 0;
  for (const part of [sig, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function toPngDataUrl(pngBytes: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(pngBytes).toString("base64")}`;
}

describe("Embedded PDF Image & Form XObject Content Editing", () => {
  it("extracts existing PDF images and handles Chrome-style flipped CTMs cleanly", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const png1 = await doc.embedPng(createSolidPngBytes(20, 10, [200, 30, 30]));
    const png2 = await doc.embedPng(createSolidPngBytes(12, 12, [20, 180, 60]));

    page.drawImage(png1, { x: 60, y: 500, width: 160, height: 80 });
    const pdfBytes = await doc.save();

    const images = await extractImagesFromPdfBytes(pdfBytes, 0);
    expect(images).toHaveLength(1);
    expect(images[0].naturalWidth).toBe(20);
    expect(images[0].naturalHeight).toBe(10);
    expect(images[0].bounds.x).toBeCloseTo(60, 1);
    expect(images[0].bounds.y).toBeCloseTo(500, 1);
    expect(images[0].bounds.width).toBeCloseTo(160, 1);
    expect(images[0].bounds.height).toBeCloseTo(80, 1);

    // Inject Chrome/Skia-style negative-Y CTM image stream
    const doc2 = await PDFDocument.load(pdfBytes);
    const p2 = doc2.getPages()[0];
    const embedded2 = await doc2.embedPng(createSolidPngBytes(16, 8, [0, 0, 255]));
    const imKey = p2.node.newXObject("ImFlip", embedded2.ref);
    const keyClean = imKey.decodeText().replace(/^\//, "");
    const existingRaw = bytesToLatin1(extractPageContentStreamBytes(p2.node));
    const flippedStream =
      existingRaw +
      `\nq\n0.5 0 0 -0.5 0 792 cm\nq\n200 0 0 -100 100 300 cm\n/${keyClean} Do\nQ\nQ\n`;
    const newStream = doc2.context.flateStream(flippedStream);
    p2.node.set(PDFName.of("Contents"), doc2.context.register(newStream));
    const flippedBytes = await doc2.save();

    const flippedImages = await extractImagesFromPdfBytes(flippedBytes, 0);
    expect(flippedImages).toHaveLength(2);
    // Transformed flipped rect: x = 100*0.5 = 50, w = 200*0.5 = 100
    // y vertices: 300*-0.5 + 792 = 642, (300 - 100)*-0.5 + 792 = 692 => minY=642, h=50
    expect(flippedImages[1].bounds.x).toBeCloseTo(50, 1);
    expect(flippedImages[1].bounds.y).toBeCloseTo(642, 1);
    expect(flippedImages[1].bounds.width).toBeCloseTo(100, 1);
    expect(flippedImages[1].bounds.height).toBeCloseTo(50, 1);

    void png2;
  });

  it("deletes, moves, resizes, and replaces multiple PDF images without occurrence drift or stale refs", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const imgA = await doc.embedPng(createSolidPngBytes(10, 10, [255, 0, 0]));
    const imgB = await doc.embedPng(createSolidPngBytes(20, 10, [0, 128, 255]));
    const imgC = await doc.embedPng(createSolidPngBytes(8, 16, [0, 200, 50]));

    page.drawImage(imgA, { x: 40, y: 600, width: 80, height: 80 });
    page.drawImage(imgB, { x: 200, y: 550, width: 120, height: 60 });
    page.drawImage(imgC, { x: 400, y: 500, width: 60, height: 120 });
    const origBytes = await doc.save();
    const origSnapshot = origBytes.slice();

    const extracted = await extractImagesFromPdfBytes(origBytes, 0);
    expect(extracted).toHaveLength(3);

    const replacementDataUrl = toPngDataUrl(
      createSolidPngBytes(36, 18, [120, 60, 240])
    );

    const edits: ExistingImageEdit[] = [
      // Delete Image 0
      {
        id: "e-del",
        imageId: extracted[0].id,
        pageIndex: 0,
        originalImage: extracted[0],
        currentBounds: extracted[0].bounds,
        isDeleted: true,
        updatedAt: Date.now(),
      },
      // Move + Resize Image 1
      {
        id: "e-move",
        imageId: extracted[1].id,
        pageIndex: 0,
        originalImage: extracted[1],
        currentBounds: { x: 90, y: 310, width: 240, height: 120 },
        isDeleted: false,
        updatedAt: Date.now(),
      },
      // Replace Image 2 with a 36x18 PNG
      {
        id: "e-rep",
        imageId: extracted[2].id,
        pageIndex: 0,
        originalImage: extracted[2],
        currentBounds: { x: 350, y: 200, width: 144, height: 72 },
        isDeleted: false,
        replacementDataUrl,
        replacementNaturalWidth: 36,
        replacementNaturalHeight: 18,
        updatedAt: Date.now(),
      },
    ];

    // Check single-page live preview PDF first
    const previewBytes = await buildSinglePagePreviewPdf(
      origBytes,
      0,
      [],
      0,
      edits
    );
    const previewImgs = await extractImagesFromPdfBytes(previewBytes, 0);
    expect(previewImgs).toHaveLength(2);
    expect(previewImgs[0].bounds.x).toBeCloseTo(90, 1);
    expect(previewImgs[0].bounds.width).toBeCloseTo(240, 1);
    expect(previewImgs[1].naturalWidth).toBe(36);
    expect(previewImgs[1].naturalHeight).toBe(18);

    // Full export
    const exportedBytes = await exportModifiedPDF({
      originalBytes: origBytes,
      pages: makePagesInfo(1),
      imageEdits: edits,
    });

    // Source bytes stay untouched
    expect(origBytes).toEqual(origSnapshot);

    // Reopen exported PDF and verify exact image geometry + pixel dimensions
    const reopenedImgs = await extractImagesFromPdfBytes(exportedBytes, 0);
    expect(reopenedImgs).toHaveLength(2);

    // Former Image 1 (moved/resized)
    expect(reopenedImgs[0].naturalWidth).toBe(20);
    expect(reopenedImgs[0].naturalHeight).toBe(10);
    expect(reopenedImgs[0].bounds.x).toBeCloseTo(90, 1);
    expect(reopenedImgs[0].bounds.y).toBeCloseTo(310, 1);
    expect(reopenedImgs[0].bounds.width).toBeCloseTo(240, 1);
    expect(reopenedImgs[0].bounds.height).toBeCloseTo(120, 1);

    // Former Image 2 (replaced)
    expect(reopenedImgs[1].naturalWidth).toBe(36);
    expect(reopenedImgs[1].naturalHeight).toBe(18);
    expect(reopenedImgs[1].bounds.x).toBeCloseTo(350, 1);
    expect(reopenedImgs[1].bounds.y).toBeCloseTo(200, 1);
    expect(reopenedImgs[1].bounds.width).toBeCloseTo(144, 1);
    expect(reopenedImgs[1].bounds.height).toBeCloseTo(72, 1);

    // Old deleted image's /Do ref is gone from content stream
    const reopenedDoc = await PDFDocument.load(exportedBytes);
    const streamStr = bytesToLatin1(
      extractPageContentStreamBytes(reopenedDoc.getPages()[0].node)
    );
    expect(streamStr).not.toContain(`/${extracted[0].imageKey} Do`);
  });

  it("edits both text (with font/color) and images inside a shared Form XObject without leaking to sibling pages", async () => {
    // Build a 1-page template PDF with text and image, then embed it as Form XObject
    // onto TWO pages via pdfDoc.embedPage() so both pages share the Form XObject template!
    const tplDoc = await PDFDocument.create();
    const tplPage = tplDoc.addPage([400, 300]);
    const font = await tplDoc.embedFont(StandardFonts.Helvetica);
    const logo = await tplDoc.embedPng(createSolidPngBytes(14, 14, [240, 80, 20]));

    tplPage.drawText("Editable Form Headline", {
      x: 30,
      y: 220,
      size: 16,
      font,
      color: rgb(0, 0, 0),
    });
    tplPage.drawImage(logo, { x: 30, y: 80, width: 70, height: 70 });
    const tplBytes = await tplDoc.save();

    const hostDoc = await PDFDocument.create();
    const loadedTpl = await PDFDocument.load(tplBytes);
    const embeddedForm = await hostDoc.embedPage(loadedTpl.getPages()[0]);

    const p1 = hostDoc.addPage([612, 792]);
    p1.drawPage(embeddedForm, { x: 100, y: 350 });
    const p2 = hostDoc.addPage([612, 792]);
    p2.drawPage(embeddedForm, { x: 100, y: 350 });

    const hostedBytes = await hostDoc.save();

    // Load page 1 via PDF.js + inspect via analyzePageContent
    const loaded = await loadPDFDocument(hostedBytes);
    const page1Text = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );
    const block = page1Text.blocks.find((b) =>
      b.text.includes("Editable Form Headline")
    );
    expect(block).toBeDefined();

    const analysis = await analyzePageContent(hostedBytes, 0, page1Text.blocks);
    expect(analysis.capabilitiesByBlockId[block!.id].mode).toBe("direct");
    expect(analysis.capabilitiesByBlockId[block!.id].canEditText).toBe(true);
    expect(analysis.images).toHaveLength(1);
    expect(analysis.images[0].streamPath.length).toBeGreaterThan(0);
    // Embedded form placed at (100, 350) + image at (30, 80) -> page (130, 430)
    expect(analysis.images[0].bounds.x).toBeCloseTo(130, 1);
    expect(analysis.images[0].bounds.y).toBeCloseTo(430, 1);

    const textEdit: ExistingTextEdit = {
      id: "fx-txt-1",
      blockId: block!.id,
      pageIndex: 0,
      originalBlock: block!,
      currentText: "Updated Form Headline",
      currentBounds: {
        ...block!.bounds,
        x: block!.bounds.x + 20,
        y: block!.bounds.y + 40,
      },
      deltaX: 20,
      deltaY: 40,
      isDeleted: false,
      style: { color: "#1d4ed8", fontSize: 18 },
      updatedAt: Date.now(),
    };

    const newImgUrl = toPngDataUrl(createSolidPngBytes(28, 14, [15, 160, 90]));
    const imgEdit: ExistingImageEdit = {
      id: "fx-img-1",
      imageId: analysis.images[0].id,
      pageIndex: 0,
      originalImage: analysis.images[0],
      currentBounds: { x: 160, y: 460, width: 112, height: 56 },
      isDeleted: false,
      replacementDataUrl: newImgUrl,
      replacementNaturalWidth: 28,
      replacementNaturalHeight: 14,
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes: hostedBytes,
      pages: makePagesInfo(2),
      textEdits: [textEdit],
      imageEdits: [imgEdit],
    });
    await loaded.destroy();

    // Verify reopened Page 1 has edited Form text AND replaced Form image
    // while Page 2 retains the untouched original Form template!
    const reopened = await loadPDFDocument(exportedBytes);
    const p1TextAfter = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    const p2TextAfter = await extractPageText(
      await reopened.pdfDocProxy.getPage(2),
      1
    );
    await reopened.destroy();

    const p1Str = p1TextAfter.blocks.map((b) => b.text).join(" ");
    const p2Str = p2TextAfter.blocks.map((b) => b.text).join(" ");
    expect(p1Str).toContain("Updated Form Headline");
    expect(p1Str).not.toContain("Editable Form Headline");
    expect(p2Str).toContain("Editable Form Headline");
    expect(p2Str).not.toContain("Updated Form Headline");

    const p1ImgsAfter = await extractImagesFromPdfBytes(exportedBytes, 0);
    const p2ImgsAfter = await extractImagesFromPdfBytes(exportedBytes, 1);
    expect(p1ImgsAfter).toHaveLength(1);
    expect(p1ImgsAfter[0].naturalWidth).toBe(28);
    expect(p1ImgsAfter[0].naturalHeight).toBe(14);
    expect(p1ImgsAfter[0].bounds.x).toBeCloseTo(160, 1);
    expect(p1ImgsAfter[0].bounds.y).toBeCloseTo(460, 1);

    expect(p2ImgsAfter).toHaveLength(1);
    expect(p2ImgsAfter[0].naturalWidth).toBe(14);
    expect(p2ImgsAfter[0].naturalHeight).toBe(14);

    void applyTextEditsToPageAsync;
  });

  it("deletes inline images (BI ... ID ... EI) cleanly", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const inlineStream = doc.context.flateStream(
      "q 80 0 0 80 120 500 cm BI /W 2 /H 2 /BPC 8 /CS /G ID \x00\xff\xff\x00 EI Q\n"
    );
    page.node.set(PDFName.of("Contents"), doc.context.register(inlineStream));
    const bytes = await doc.save();

    const imgs = await extractImagesFromPdfBytes(bytes, 0);
    expect(imgs).toHaveLength(1);
    expect(imgs[0].isInlineImage).toBe(true);
    expect(imgs[0].naturalWidth).toBe(2);
    expect(imgs[0].bounds.x).toBeCloseTo(120, 1);
    expect(imgs[0].bounds.y).toBeCloseTo(500, 1);

    const exported = await exportModifiedPDF({
      originalBytes: bytes,
      pages: makePagesInfo(1),
      imageEdits: [
        {
          id: "del-inline",
          imageId: imgs[0].id,
          pageIndex: 0,
          originalImage: imgs[0],
          currentBounds: imgs[0].bounds,
          isDeleted: true,
          updatedAt: Date.now(),
        },
      ],
    });

    const imgsAfter = await extractImagesFromPdfBytes(exported, 0);
    expect(imgsAfter).toHaveLength(0);
  });
});
