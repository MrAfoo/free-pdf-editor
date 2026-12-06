import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import EditorPage from "@/app/editor/page";
import { PDFImageItem, PDFTextBlock } from "@/types/pdf";
import type { EditingCapability } from "@/lib/pdf/editing-engine";

const mockLoadPDFDocument = vi.fn();
const mockExportModifiedPDF = vi.fn();
const mockDownloadPdfBytes = vi.fn();

const sampleBlock: PDFTextBlock = {
  id: "p0-b0",
  pageIndex: 0,
  pageNumber: 1,
  text: "Original Header",
  bounds: { x: 50, y: 700, width: 150, height: 16 },
  style: {
    fontName: "Helvetica",
    fontFamily: "Helvetica",
    fontSize: 16,
    color: "#000000",
  },
  items: [],
};

const sampleCap: EditingCapability = {
  canEditText: true,
  canDelete: true,
  canMove: true,
  canStyle: true,
  mode: "direct",
  fontInfo: {
    fontKey: "F1",
    baseFont: "Helvetica",
    subtype: "Type1",
    isSubset: false,
    isStandard14: true,
    encodingKind: "winansi",
    hasToUnicode: false,
    isTwoByteCID: false,
    byteToUnicode: new Map(
      "Original HeaderUpdated "
        .split("")
        .map((ch) => [ch.charCodeAt(0), ch] as [number, string])
    ),
    unicodeToCode: new Map(
      "Original HeaderUpdated "
        .split("")
        .map((ch) => [ch, ch.charCodeAt(0)] as [string, number])
    ),
  },
};

const sampleImage: PDFImageItem = {
  id: "p0-img0",
  pageIndex: 0,
  pageNumber: 1,
  imageKey: "Im1",
  occurrenceIndex: 0,
  isInlineImage: false,
  isImageMask: false,
  naturalWidth: 400,
  naturalHeight: 200,
  aspectRatio: 2,
  bounds: { x: 80, y: 400, width: 200, height: 100 },
  ctm: [200, 0, 0, 100, 80, 400],
  streamPath: [],
};

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: vi.fn(),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
  loadPDFDocument: (...args: unknown[]) => mockLoadPDFDocument(...args),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPDFPageToCanvas: vi.fn(() => Promise.resolve()),
  renderPageThumbnail: vi.fn(() =>
    Promise.resolve("data:image/png;base64,MOCKTHUMB")
  ),
}));

vi.mock("@/lib/pdf/text-extraction", () => ({
  extractPageText: vi.fn(() =>
    Promise.resolve({
      pageIndex: 0,
      pageNumber: 1,
      blocks: [sampleBlock],
    })
  ),
}));

vi.mock("@/lib/pdf/editing-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf/editing-engine")>();
  return {
    ...actual,
    analyzePageContent: vi.fn(() =>
      Promise.resolve({
        capabilitiesByBlockId: { "p0-b0": sampleCap },
        images: [sampleImage],
      })
    ),
    buildSinglePagePreviewPdf: vi.fn(() => Promise.resolve(new Uint8Array([1, 2]))),
  };
});

vi.mock("@/lib/pdf/export-pdf", () => ({
  exportModifiedPDF: (...args: unknown[]) => mockExportModifiedPDF(...args),
  downloadPdfBytes: (...args: unknown[]) => mockDownloadPdfBytes(...args),
}));

function buildLoadedMock(name = "sample.pdf") {
  const destroySpy = vi.fn(() => Promise.resolve());
  const proxy = {
    numPages: 2,
    getPage: vi.fn(() => Promise.resolve({})),
    destroy: destroySpy,
  } as unknown as PDFDocumentProxy;

  return {
    metadata: {
      id: "doc-1",
      name,
      size: 4096,
      pageCount: 2,
    },
    pages: [
      {
        pageIndex: 0,
        pageNumber: 1,
        rotation: 0 as const,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
      {
        pageIndex: 1,
        pageNumber: 2,
        rotation: 0 as const,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
    ],
    rawBytes: new Uint8Array([37, 80, 68, 70]),
    pdfDocProxy: proxy,
    destroy: destroySpy,
  };
}

async function openSamplePdf(container: HTMLElement, name = "sample.pdf") {
  const pdfFile = new File(["%PDF-1.4"], name, { type: "application/pdf" });
  const input = container.querySelector(
    'input[accept=".pdf,application/pdf"]'
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [pdfFile] } });
  await screen.findByText(name);
  await screen.findByTestId("text-block-p0-b0");
  await screen.findByTestId("pdf-image-p0-img0");
}

describe("app/editor/page.tsx — Integration (Undo/Redo, Shortcuts, Unsaved Confirm, Export)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadPDFDocument.mockImplementation((file: File) =>
      Promise.resolve(buildLoadedMock(file.name))
    );
    mockExportModifiedPDF.mockResolvedValue(new Uint8Array([9, 8, 7]));
  });

  it("supports Undo/Redo across page operations, textEdits, imageEdits, and annotations", async () => {
    const { container } = render(<EditorPage />);
    await openSamplePdf(container);

    // 1. Page Op: Rotate page 1 -> Undo -> Redo
    fireEvent.click(screen.getByLabelText("Rotate Clockwise"));
    expect(screen.getByText("Page 1 (90°)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText("Page 1 (90°)")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText("Page 1 (90°)")).toBeTruthy();

    // 2. textEdits: Edit existing PDF text block -> Undo -> Redo
    fireEvent.click(screen.getByTestId("text-block-p0-b0"));
    fireEvent.click(screen.getByRole("button", { name: /Edit Text/i }));
    const textEditor = screen.getByLabelText("Edit PDF text content") as HTMLTextAreaElement;
    fireEvent.change(textEditor, { target: { value: "Updated Header" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply Text/i }));
    expect(screen.getByText(/1 stream edit pending/i)).toBeTruthy();

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByText(/stream edit pending/i)).toBeNull();
    });

    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByText(/1 stream edit pending/i)).toBeTruthy();
    });

    // 3. imageEdits: Resize existing PDF image -> Undo -> Redo
    fireEvent.click(screen.getByTestId("pdf-image-p0-img0"));
    const widthInput = screen.getByLabelText("Width (pt)") as HTMLInputElement;
    fireEvent.change(widthInput, { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply/i }));
    expect(screen.getByText(/2 stream edits pending/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText(/1 stream edit pending/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText(/2 stream edits pending/i)).toBeTruthy();

    // 4. Annotation overlay: Switch to Text tool (T), place & edit overlay -> Undo -> Redo
    fireEvent.keyDown(window, { key: "t" });
    const layer = container.querySelector(".cursor-text") as HTMLElement;
    expect(layer).toBeTruthy();
    fireEvent.pointerDown(layer, { button: 0, clientX: 120, clientY: 120 });
    expect(screen.getByText("New Text Overlay")).toBeTruthy();
    const overlayEditor = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    fireEvent.change(overlayEditor, { target: { value: "Saved Overlay" } });
    fireEvent.click(screen.getByLabelText("Save text edit"));
    expect(screen.getByText("Saved Overlay")).toBeTruthy();

    // First Undo reverts edit ("Saved Overlay" -> "New Text Overlay"), second removes overlay
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText("Saved Overlay")).toBeNull();
    expect(screen.getByText("New Text Overlay")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText("New Text Overlay")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText("New Text Overlay")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText("Saved Overlay")).toBeTruthy();
  }, 30000);

  it("dismisses the PDF-loaded notice after 1.5 seconds", async () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<EditorPage />);
      const file = new File(["%PDF-1.4"], "sample.pdf", { type: "application/pdf" });
      const input = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]');
      await act(async () => {
        fireEvent.change(input!, { target: { files: [file] } });
      });

      const message = 'Successfully loaded "sample.pdf" (2 pages).';
      expect(screen.getByText(message)).toBeTruthy();
      act(() => vi.advanceTimersByTime(1499));
      expect(screen.getByText(message)).toBeTruthy();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByText(message)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  }, 15000);

  it("replaces an embedded image when resetting the picker clears its live file list", async () => {
    class DecodedImage {
      naturalWidth = 60;
      naturalHeight = 30;
      onload?: () => void;

      set src(_value: string) {
        Promise.resolve().then(() => this.onload?.());
      }
    }
    class ReadImageFile {
      result = "data:image/png;base64,aW1hZ2U=";
      onload?: () => void;

      readAsDataURL() {
        Promise.resolve().then(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", DecodedImage);
    vi.stubGlobal("FileReader", ReadImageFile);
    try {
      const { container } = render(<EditorPage />);
      await openSamplePdf(container);
      const image = screen.getByTestId("pdf-image-p0-img0");
      fireEvent.click(image);
      fireEvent.click(screen.getByRole("button", { name: "Replace Image" }));

      const picker = screen.getByLabelText<HTMLInputElement>("Replacement image file");
      let chosen: File | undefined = new File(["image"], "replacement.png", { type: "image/png" });
      const liveList = {
        get 0() { return chosen; },
        get length() { return chosen ? 1 : 0; },
      };
      Object.defineProperty(picker, "files", { get: () => liveList });
      Object.defineProperty(picker, "value", { set: () => { chosen = undefined; } });
      vi.useFakeTimers();
      await act(async () => { fireEvent.change(picker); });
      const notice = "Image replaced. Use Ctrl+Z to undo.";
      expect(screen.getByText(notice)).toBeTruthy();
      act(() => vi.advanceTimersByTime(1499));
      expect(screen.getByText(notice)).toBeTruthy();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByText(notice)).toBeNull();
      vi.useRealTimers();

      fireEvent.click(screen.getByRole("img", { name: "PDF page 1" }));
      expect(image.getAttribute("aria-pressed")).toBe("false");
      expect(image.classList.contains("border-transparent")).toBe(true);
      expect(image.classList.contains("border-emerald-500/70")).toBe(false);
      fireEvent.click(image);
      expect(image.getAttribute("aria-pressed")).toBe("true");
      fireEvent.keyDown(window, { key: "h" });
      expect(image.getAttribute("aria-pressed")).toBe("false");
      expect(screen.queryByRole("complementary", { name: "Editing properties" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
      fireEvent.click(await screen.findByRole("button", { name: /^Save PDF$/i }));
      await waitFor(() => expect(mockExportModifiedPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          imageEdits: [expect.objectContaining({
            imageId: sampleImage.id,
            replacementDataUrl: "data:image/png;base64,aW1hZ2U=",
            replacementNaturalWidth: 60,
            replacementNaturalHeight: 30,
          })],
        })
      ));
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  }, 15000);

  it("removes the outline from edited text when clicking blank space or changing tools", async () => {
    const { container } = render(<EditorPage />);
    await openSamplePdf(container);
    const block = screen.getByTestId("text-block-p0-b0");
    fireEvent.click(block);
    fireEvent.click(screen.getByRole("button", { name: "Quick style selected text" }));
    fireEvent.click(screen.getByRole("button", { name: "Set color Red" }));
    expect(block.getAttribute("aria-pressed")).toBe("true");
    expect(block.classList.contains("border-blue-600")).toBe(true);

    fireEvent.click(screen.getByRole("img", { name: "PDF page 1" }));
    expect(block.getAttribute("aria-pressed")).toBe("false");
    expect(block.classList.contains("border-emerald-500/60")).toBe(false);
    expect(block.classList.contains("border-transparent")).toBe(true);

    fireEvent.click(block);
    fireEvent.click(screen.getByRole("button", { name: "Pan Hand" }));
    expect(block.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "Quick style selected text" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(block.getAttribute("aria-pressed")).toBe("false");
  }, 15000);

  it("handles keyboard shortcuts, unsaved-changes confirmation, and export flow (success & failure)", async () => {
    const { container } = render(<EditorPage />);
    await openSamplePdf(container, "contract.pdf");

    // Keyboard shortcuts: H -> Hand, D -> Draw, V -> Select, + -> Zoom In, 0 -> Reset, ? -> Shortcuts Dialog
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByRole("button", { name: "Pan Hand" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(window, { key: "d" });
    expect(screen.getByRole("button", { name: "Freehand Pen" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(window, { key: "v" });
    expect(screen.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(window, { key: "=" });
    expect(screen.getAllByText("110%").length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: "0" });
    expect(screen.getAllByText("100%").length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByText("Keyboard Shortcuts")).toBeTruthy();
    const shortcutsDialog = screen.getByRole("dialog");
    fireEvent.click(within(shortcutsDialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Keyboard Shortcuts")).toBeNull();

    // Mutate state so hasUnsavedChanges becomes true
    fireEvent.click(screen.getByLabelText("Rotate Clockwise"));
    expect(screen.getByText("Unsaved Changes")).toBeTruthy();

    // Export failure keeps Unsaved Changes and surfaces error message
    mockExportModifiedPDF.mockRejectedValueOnce(new Error("Stream write failed"));
    fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^Save PDF$/i }));
    expect(await screen.findByText("Stream write failed")).toBeTruthy();
    expect(screen.getByText("Unsaved Changes")).toBeTruthy();

    // Export success calls exportModifiedPDF & downloadPdfBytes, clearing Unsaved Changes
    mockExportModifiedPDF.mockResolvedValueOnce(new Uint8Array([37, 80, 68, 70]));
    fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^Save PDF$/i }));
    await waitFor(() => {
      expect(mockExportModifiedPDF).toHaveBeenCalledTimes(2);
      expect(mockDownloadPdfBytes).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "contract-edited.pdf"
      );
    });
    expect(screen.queryByText("Unsaved Changes")).toBeNull();
    expect(screen.getByText(/Successfully exported "contract-edited\.pdf"/i)).toBeTruthy();

    // Mutate again and test Unsaved Changes Confirmation Dialog -> Cancel then Discard
    fireEvent.click(screen.getByLabelText("Rotate Clockwise"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText(/You have unsaved changes/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("contract.pdf")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Discard Changes" }));
    await waitFor(() => {
      expect(screen.getByText("No document loaded")).toBeTruthy();
    });
  }, 30000);
});
