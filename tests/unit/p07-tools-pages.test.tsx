import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";

vi.mock("next/navigation", () => ({
  usePathname: () => "/tools/merge",
}));

const mockLoadPDFDocument = vi.fn();
vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
  loadPDFDocument: (...args: unknown[]) => mockLoadPDFDocument(...args),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPageThumbnail: vi.fn().mockResolvedValue("data:image/png;base64,THUMB"),
}));

import * as saveFileModule from "@/lib/pdf/save-file";
import * as toolsModule from "@/lib/pdf/tools";
import * as workerClientModule from "@/lib/pdf/worker-client";
import MergePdfPage from "@/app/tools/merge/page";
import SplitPdfPage from "@/app/tools/split/page";
import ImagesToPdfPage from "@/app/tools/images-to-pdf/page";

async function makeMinimalPdfFile(name: string): Promise<File> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const bytes = await doc.save();
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const file = new File([ab], name, { type: "application/pdf" });
  if (typeof file.arrayBuffer !== "function") {
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => ab,
    });
  }
  return file;
}

describe("P07 — Tool Pages Full Mount Tests (/tools/merge, /tools/split, /tools/images-to-pdf)", () => {
  const OriginalImage = globalThis.Image;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = vi.fn(() => "blob:mock-preview");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    globalThis.Image = OriginalImage;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("mounts /tools/merge, renders inline OutputFilenameInput, validates empty names, and saves with custom name", async () => {
    const mergeSpy = vi
      .spyOn(workerClientModule, "runMergePDFDocuments")
      .mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const saveSpy = vi
      .spyOn(saveFileModule, "savePdfBytes")
      .mockResolvedValue({
        saved: true,
        cancelled: false,
        filename: "combined-bundle.pdf",
      });

    const { container } = render(<MergePdfPage />);
    const fileInput = container.querySelector(
      'input[type="file"][accept=".pdf,application/pdf"]'
    ) as HTMLInputElement;

    const f1 = await makeMinimalPdfFile("a.pdf");
    const f2 = await makeMinimalPdfFile("b.pdf");
    fireEvent.change(fileInput, { target: { files: [f1, f2] } });

    const filenameInput = (await screen.findByLabelText(
      "Output PDF filename"
    )) as HTMLInputElement;
    expect(filenameInput.value).toBe("merged-document.pdf");

    const mergeBtn = screen.getByRole("button", {
      name: /Merge 2 PDFs/i,
    }) as HTMLButtonElement;
    expect(mergeBtn.disabled).toBe(false);

    // Empty filename rejects and disables CTA
    fireEvent.change(filenameInput, { target: { value: "   " } });
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be empty/i);
    expect(mergeBtn.disabled).toBe(true);

    // Enter custom name without .pdf -> saves sanitized output
    fireEvent.change(filenameInput, { target: { value: "combined:bundle" } });
    expect(mergeBtn.disabled).toBe(false);
    fireEvent.click(mergeBtn);

    await waitFor(() => {
      expect(mergeSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "combined-bundle.pdf"
      );
    });
    expect(
      await screen.findByText(/Successfully merged 2 documents .* "combined-bundle\.pdf"/i)
    ).toBeTruthy();
  });

  it("mounts /tools/split, pre-populates extracted filename, validates, and saves custom output", async () => {
    const proxy = {
      numPages: 2,
      destroy: vi.fn().mockResolvedValue(undefined),
    } as unknown as PDFDocumentProxy;

    mockLoadPDFDocument.mockResolvedValue({
      metadata: { id: "s1", name: "annual.pdf", size: 1200, pageCount: 2 },
      pages: [
        {
          pageIndex: 0,
          pageNumber: 1,
          rotation: 0,
          dimensions: { width: 612, height: 792 },
          isDeleted: false,
        },
        {
          pageIndex: 1,
          pageNumber: 2,
          rotation: 0,
          dimensions: { width: 612, height: 792 },
          isDeleted: false,
        },
      ],
      rawBytes: new Uint8Array([37, 80, 68, 70]),
      pdfDocProxy: proxy,
    });

    const splitSpy = vi
      .spyOn(toolsModule, "splitOrExtractPDF")
      .mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const saveSpy = vi
      .spyOn(saveFileModule, "savePdfBytes")
      .mockResolvedValue({
        saved: true,
        cancelled: false,
        filename: "summary-only.pdf",
      });

    const { container } = render(<SplitPdfPage />);
    const fileInput = container.querySelector(
      'input[type="file"][accept=".pdf,application/pdf"]'
    ) as HTMLInputElement;

    const pdfFile = new File(["%PDF-1.4"], "annual.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    const filenameInput = (await screen.findByLabelText(
      "Output PDF filename"
    )) as HTMLInputElement;
    expect(filenameInput.value).toBe("annual-extracted.pdf");

    const extractBtn = screen.getByRole("button", {
      name: /Extract 1 Page/i,
    }) as HTMLButtonElement;

    fireEvent.change(filenameInput, { target: { value: "" } });
    expect(extractBtn.disabled).toBe(true);

    fireEvent.change(filenameInput, { target: { value: "summary-only" } });
    expect(extractBtn.disabled).toBe(false);
    fireEvent.click(extractBtn);

    await waitFor(() => {
      expect(splitSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "summary-only.pdf"
      );
    });
    expect(
      await screen.findByText(/Successfully extracted 1 page into "summary-only\.pdf"/i)
    ).toBeTruthy();
  });

  it("mounts /tools/images-to-pdf, renders inline filename input, and saves custom output", async () => {
    class MockImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    vi.spyOn(toolsModule, "readImageFileAsBytes").mockResolvedValue({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: "image/png",
    });
    const convertSpy = vi
      .spyOn(toolsModule, "imagesToPDF")
      .mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const saveSpy = vi
      .spyOn(saveFileModule, "savePdfBytes")
      .mockResolvedValue({
        saved: true,
        cancelled: false,
        filename: "scans-pack.pdf",
      });

    const { container } = render(<ImagesToPdfPage />);
    const fileInput = container.querySelector(
      'input[type="file"][accept="image/png,image/jpeg,image/webp"]'
    ) as HTMLInputElement;

    const imgFile = new File([new Uint8Array([1, 2, 3])], "scan1.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [imgFile] } });

    const filenameInput = (await screen.findByLabelText(
      "Output PDF filename"
    )) as HTMLInputElement;
    expect(filenameInput.value).toBe("converted-images.pdf");

    const convertBtn = screen.getByRole("button", {
      name: /Convert 1 Image to PDF/i,
    }) as HTMLButtonElement;

    fireEvent.change(filenameInput, { target: { value: "scans/pack" } });
    fireEvent.click(convertBtn);

    await waitFor(() => {
      expect(convertSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "scans-pack.pdf"
      );
    });
    expect(
      await screen.findByText(/Successfully converted 1 image into "scans-pack\.pdf"/i)
    ).toBeTruthy();
  });

  it("imports all selected files in /tools/merge and /tools/images-to-pdf even when resetting input.value clears a live FileList", async () => {
    const mergeRender = render(<MergePdfPage />);
    const mergeInput = mergeRender.container.querySelector(
      'input[type="file"][accept=".pdf,application/pdf"]'
    ) as HTMLInputElement;

    const pdfs = [
      await makeMinimalPdfFile("one.pdf"),
      await makeMinimalPdfFile("two.pdf"),
      await makeMinimalPdfFile("three.pdf"),
    ];
    let livePdfs = [...pdfs];
    const livePdfList = {
      get length() {
        return livePdfs.length;
      },
      item: (i: number) => livePdfs[i] ?? null,
    } as unknown as FileList;
    Object.defineProperty(livePdfList, 0, { get: () => livePdfs[0], configurable: true });
    Object.defineProperty(livePdfList, 1, { get: () => livePdfs[1], configurable: true });
    Object.defineProperty(livePdfList, 2, { get: () => livePdfs[2], configurable: true });
    Object.defineProperty(mergeInput, "files", {
      get: () => livePdfList,
      configurable: true,
    });
    Object.defineProperty(mergeInput, "value", {
      set: (val: string) => {
        if (val === "") livePdfs = [];
      },
      configurable: true,
    });

    fireEvent.change(mergeInput);
    expect(await screen.findByText("3 documents")).toBeTruthy();
    mergeRender.unmount();

    class MockImage {
      naturalWidth = 100;
      naturalHeight = 80;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    const imgRender = render(<ImagesToPdfPage />);
    const imgInput = imgRender.container.querySelector(
      'input[type="file"][accept="image/png,image/jpeg,image/webp"]'
    ) as HTMLInputElement;

    const imgs = [
      new File([new Uint8Array([1])], "p1.png", { type: "image/png" }),
      new File([new Uint8Array([2])], "p2.png", { type: "image/png" }),
      new File([new Uint8Array([3])], "p3.png", { type: "image/png" }),
    ];
    let liveImgs = [...imgs];
    const liveImgList = {
      get length() {
        return liveImgs.length;
      },
      item: (i: number) => liveImgs[i] ?? null,
    } as unknown as FileList;
    Object.defineProperty(liveImgList, 0, { get: () => liveImgs[0], configurable: true });
    Object.defineProperty(liveImgList, 1, { get: () => liveImgs[1], configurable: true });
    Object.defineProperty(liveImgList, 2, { get: () => liveImgs[2], configurable: true });
    Object.defineProperty(imgInput, "files", {
      get: () => liveImgList,
      configurable: true,
    });
    Object.defineProperty(imgInput, "value", {
      set: (val: string) => {
        if (val === "") liveImgs = [];
      },
      configurable: true,
    });

    fireEvent.change(imgInput);
    expect(await screen.findByText("3 images")).toBeTruthy();
  });
});
