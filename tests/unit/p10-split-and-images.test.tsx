import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import type { PDFDocumentProxy } from "pdfjs-dist";

const mockGetDocument = vi.fn();
const mockLoadPDFDocument = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/tools/pdf-to-images",
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: (...args: unknown[]) => mockGetDocument(...args),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
  loadPDFDocument: (...args: unknown[]) => mockLoadPDFDocument(...args),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPageThumbnail: vi.fn().mockResolvedValue("data:image/png;base64,THUMB"),
}));

import {
  splitPdfIntoChunks,
  getPresetPageIndices,
  exportPdfPagesToImages,
} from "@/lib/pdf/tools";
import * as toolsModule from "@/lib/pdf/tools";
import * as exportPdfModule from "@/lib/pdf/export-pdf";
import SplitPdfPage from "@/app/tools/split/page";
import PdfToImagesPage from "@/app/tools/pdf-to-images/page";

async function createMultiPagePdf(count: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Page ${i + 1}`, { x: 50, y: 700, size: 12 });
  }
  return doc.save();
}

describe("P10 — splitPdfIntoChunks, getPresetPageIndices & ZIP packaging", () => {
  it("computes odd and even 0-based page indices accurately", () => {
    expect(getPresetPageIndices(10, "odd")).toEqual([0, 2, 4, 6, 8]);
    expect(getPresetPageIndices(10, "even")).toEqual([1, 3, 5, 7, 9]);
    expect(getPresetPageIndices(1, "even")).toEqual([]);
    expect(getPresetPageIndices(0, "odd")).toEqual([]);
  });

  it("splits 10-page PDF into [3, 3, 3, 1] chunks, packages a valid zip, and handles edge chunk sizes", async () => {
    const srcBytes = await createMultiPagePdf(10);
    const progressCalls: Array<[number, number]> = [];

    const chunks = await splitPdfIntoChunks(srcBytes, 3, {
      baseName: "book",
      onProgress: (c, t) => progressCalls.push([c, t]),
    });

    expect(chunks).toHaveLength(4);
    expect(progressCalls).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);

    const chunkPageCounts: number[] = [];
    for (const c of chunks) {
      const reloaded = await PDFDocument.load(c.bytes);
      chunkPageCounts.push(reloaded.getPageCount());
    }
    expect(chunkPageCounts).toEqual([3, 3, 3, 1]);
    expect(chunks[0].name).toBe("book-part-01-pages-1-3.pdf");
    expect(chunks[3].name).toBe("book-part-04-page-10.pdf");

    // Package into real ZIP and verify contents via JSZip.loadAsync
    const zipBytes = await exportPdfModule.buildZipBytes(chunks);
    const unzipped = await JSZip.loadAsync(zipBytes);
    const archivedNames = Object.keys(unzipped.files).sort();
    expect(archivedNames).toEqual([
      "book-part-01-pages-1-3.pdf",
      "book-part-02-pages-4-6.pdf",
      "book-part-03-pages-7-9.pdf",
      "book-part-04-page-10.pdf",
    ]);
    const part4Bytes = await unzipped.files["book-part-04-page-10.pdf"].async(
      "uint8array"
    );
    const part4Doc = await PDFDocument.load(part4Bytes);
    expect(part4Doc.getPageCount()).toBe(1);

    // Edge cases: chunkSize <= 0 throws; chunkSize > pageCount yields single 10-page chunk
    await expect(splitPdfIntoChunks(srcBytes, 0)).rejects.toThrow(/at least 1/i);
    await expect(splitPdfIntoChunks(srcBytes, -2)).rejects.toThrow(/at least 1/i);
    const singleChunk = await splitPdfIntoChunks(srcBytes, 25);
    expect(singleChunk).toHaveLength(1);
    expect(singleChunk[0].pageIndices).toHaveLength(10);
  });
});

describe("P10 — exportPdfPagesToImages dimensions, cleanup, & 300 DPI clamping", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockGetDocument.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders 612x792 page at 144 DPI as 1224x1584, cleans up canvas & pageProxy, and clamps huge 300 DPI pages", async () => {
    const createdCanvases: Array<{
      el: HTMLCanvasElement;
      renderedWidth: number;
      renderedHeight: number;
      toBlobFormat?: string;
      toBlobQuality?: number;
    }> = [];

    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(
      (tagName: string, opts?: ElementCreationOptions) => {
        const el = realCreate(tagName, opts);
        if (tagName.toLowerCase() === "canvas") {
          const canvasEl = el as HTMLCanvasElement;
          const record: {
            el: HTMLCanvasElement;
            renderedWidth: number;
            renderedHeight: number;
            toBlobFormat?: string;
            toBlobQuality?: number;
          } = { el: canvasEl, renderedWidth: 0, renderedHeight: 0 };
          createdCanvases.push(record);

          Object.defineProperty(canvasEl, "getContext", {
            value: () => ({
              fillStyle: "#ffffff",
              fillRect: vi.fn(),
            }),
          });
          Object.defineProperty(canvasEl, "toBlob", {
            value: (
              cb: BlobCallback,
              type?: string,
              quality?: number
            ) => {
              record.renderedWidth = canvasEl.width;
              record.renderedHeight = canvasEl.height;
              record.toBlobFormat = type;
              record.toBlobQuality = quality;
              const ab = new ArrayBuffer(4);
              new Uint8Array(ab).set([1, 2, 3, 4]);
              cb({
                arrayBuffer: async () => ab,
              } as unknown as Blob);
            },
          });
        }
        return el;
      }
    );

    const cleanupSpy = vi.fn();
    const destroySpy = vi.fn().mockResolvedValue(undefined);
    let pageWidth = 612;
    let pageHeight = 792;

    mockGetDocument.mockImplementation(() => ({
      promise: Promise.resolve({
        numPages: 1,
        getPage: vi.fn(async () => ({
          rotate: 0,
          getViewport: ({ scale }: { scale: number }) => ({
            width: pageWidth * scale,
            height: pageHeight * scale,
          }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup: cleanupSpy,
        })),
        destroy: destroySpy,
      }),
    }));

    // 1. 612x792 at 144 DPI (scale = 2.0) => 1224x1584
    const res144 = await exportPdfPagesToImages(new Uint8Array([37, 80, 68, 70]), {
      format: "png",
      dpi: 144,
      baseName: "letter",
    });

    expect(res144.warnings).toEqual([]);
    expect(res144.files).toHaveLength(1);
    expect(res144.files[0].width).toBe(1224);
    expect(res144.files[0].height).toBe(1584);
    expect(res144.files[0].name).toBe("letter-page-01.png");
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(createdCanvases[0].renderedWidth).toBe(1224);
    expect(createdCanvases[0].renderedHeight).toBe(1584);
    // Canvas was cleared to 0x0 in finally block
    expect(createdCanvases[0].el.width).toBe(0);
    expect(createdCanvases[0].el.height).toBe(0);

    // 2. Huge 3000x3000 pt page at 300 DPI (12500x12500 > 8192) => clamped + warning
    pageWidth = 3000;
    pageHeight = 3000;
    const resHuge = await exportPdfPagesToImages(
      new Uint8Array([37, 80, 68, 70]),
      {
        format: "jpeg",
        dpi: 300,
        quality: 0.8,
        baseName: "blueprint",
        maxCanvasDimension: 8192,
        maxCanvasPixels: 32_000_000,
      }
    );

    expect(resHuge.warnings.length).toBe(1);
    expect(resHuge.warnings[0]).toMatch(/exceeded browser canvas size limits/i);
    expect(resHuge.files[0].width).toBeLessThanOrEqual(8192);
    expect(
      resHuge.files[0].width * resHuge.files[0].height
    ).toBeLessThanOrEqual(32_000_000);
    expect(resHuge.files[0].name).toBe("blueprint-page-01.jpg");
    expect(createdCanvases[1].toBlobFormat).toBe("image/jpeg");
    expect(createdCanvases[1].toBlobQuality).toBe(0.8);
    expect(createdCanvases[1].el.width).toBe(0);
    expect(createdCanvases[1].el.height).toBe(0);
  });
});

describe("P10 — /tools/split (modes & presets) and /tools/pdf-to-images UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLoadPDFDocument.mockReset();
  });

  function mockLoadDoc(pageCount: number, name: string) {
    const proxy = {
      numPages: pageCount,
      destroy: vi.fn().mockResolvedValue(undefined),
    } as unknown as PDFDocumentProxy;

    mockLoadPDFDocument.mockResolvedValue({
      metadata: { id: "d-p10", name, size: 1024, pageCount },
      pages: Array.from({ length: pageCount }, (_, i) => ({
        uid: `u-${i}`,
        sourceType: "original" as const,
        pageIndex: i,
        pageNumber: i + 1,
        rotation: 0 as const,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      })),
      rawBytes: new Uint8Array([37, 80, 68, 70]),
      pdfDocProxy: proxy,
      destroy: vi.fn().mockResolvedValue(undefined),
    });
  }

  it("supports Odd/Even presets, Every N Pages, and Individual Pages ZIP download in /tools/split", async () => {
    mockLoadDoc(4, "report.pdf");
    const splitChunksSpy = vi
      .spyOn(toolsModule, "splitPdfIntoChunks")
      .mockResolvedValue([
        {
          name: "report-part-01.pdf",
          bytes: new Uint8Array([1]),
          pageIndices: [0, 1],
          pageRange: "1-2",
        },
        {
          name: "report-part-02.pdf",
          bytes: new Uint8Array([2]),
          pageIndices: [2, 3],
          pageRange: "3-4",
        },
      ]);
    const zipSpy = vi
      .spyOn(exportPdfModule, "downloadFilesAsZip")
      .mockResolvedValue(undefined);

    const { container } = render(<SplitPdfPage />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(["%PDF-1.4"], "report.pdf", { type: "application/pdf" })],
      },
    });
    await screen.findByText("report.pdf");

    // Odd & Even preset buttons
    fireEvent.click(screen.getByRole("button", { name: "Odd" }));
    expect(screen.getByText(/Selected Pages \(2 of 4\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Even" }));
    expect(screen.getByText(/Selected Pages \(2 of 4\)/i)).toBeTruthy();

    // Switch to Every N Pages mode
    fireEvent.click(screen.getByRole("tab", { name: "Every N Pages" }));
    const chunkInput = screen.getByLabelText("Pages per PDF chunk:") as HTMLInputElement;
    fireEvent.change(chunkInput, { target: { value: "2" } });
    expect(screen.getByText(/Produces 2 PDF files \(\.zip\)/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Split & Download ZIP/i }));
    await waitFor(() => {
      expect(splitChunksSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        2,
        expect.any(Object)
      );
      expect(zipSpy).toHaveBeenCalledWith(expect.any(Array), "report-split-chunks.zip");
    });

    // Switch to Individual Pages mode
    fireEvent.click(screen.getByRole("tab", { name: "Individual Pages" }));
    expect(screen.getByText(/4 individual 1-page PDF files/i)).toBeTruthy();
  });

  it("downloads single image directly on 1-page PDF and bundles ZIP on multi-page PDF in /tools/pdf-to-images", async () => {
    const downloadFileSpy = vi
      .spyOn(exportPdfModule, "downloadFileBytes")
      .mockImplementation(() => {});
    const downloadZipSpy = vi
      .spyOn(exportPdfModule, "downloadFilesAsZip")
      .mockResolvedValue(undefined);
    const exportImagesSpy = vi.spyOn(toolsModule, "exportPdfPagesToImages");

    // Single page => direct PNG download
    mockLoadDoc(1, "flyer.pdf");
    exportImagesSpy.mockResolvedValueOnce({
      files: [
        {
          name: "flyer-page-01.png",
          bytes: new Uint8Array([1, 2, 3]),
          mimeType: "image/png",
          width: 1275,
          height: 1650,
          pageNumber: 1,
        },
      ],
      warnings: [],
    });

    const { container, unmount } = render(<PdfToImagesPage />);
    const input1 = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input1, {
      target: {
        files: [new File(["%PDF-1.4"], "flyer.pdf", { type: "application/pdf" })],
      },
    });
    await screen.findByText("flyer.pdf");

    fireEvent.click(screen.getByRole("button", { name: /Export PNG/i }));
    await waitFor(() => {
      expect(downloadFileSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "flyer.png",
        "image/png"
      );
      expect(downloadZipSpy).not.toHaveBeenCalled();
    });
    unmount();

    // Multi page at 300 DPI JPEG => ZIP download
    mockLoadDoc(2, "slides.pdf");
    exportImagesSpy.mockResolvedValueOnce({
      files: [
        {
          name: "slides-page-01.jpg",
          bytes: new Uint8Array([1]),
          mimeType: "image/jpeg",
          width: 2550,
          height: 3300,
          pageNumber: 1,
        },
        {
          name: "slides-page-02.jpg",
          bytes: new Uint8Array([2]),
          mimeType: "image/jpeg",
          width: 2550,
          height: 3300,
          pageNumber: 2,
        },
      ],
      warnings: [],
    });

    const second = render(<PdfToImagesPage />);
    const input2 = second.container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    fireEvent.change(input2, {
      target: {
        files: [new File(["%PDF-1.4"], "slides.pdf", { type: "application/pdf" })],
      },
    });
    await screen.findByText("slides.pdf");

    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("button", { name: "300 DPI" }));
    fireEvent.click(screen.getByRole("button", { name: /Export 2 Images \(\.zip\)/i }));

    await waitFor(() => {
      expect(exportImagesSpy).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        expect.objectContaining({ format: "jpeg", dpi: 300 })
      );
      expect(downloadZipSpy).toHaveBeenCalledWith(
        expect.any(Array),
        "slides.zip"
      );
    });
  });
});
