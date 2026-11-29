import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";

const mockLoadPDFDocument = vi.fn();
const mockExportModifiedPDF = vi.fn();
const mockPrintPdfBytes = vi.fn();

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: vi.fn(),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
  loadPDFDocument: (...args: unknown[]) => mockLoadPDFDocument(...args),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPDFPageToCanvas: vi.fn(() => Promise.resolve()),
  renderPageThumbnail: vi.fn(() => Promise.resolve("data:image/png;base64,MOCK")),
}));

vi.mock("@/lib/pdf/text-extraction", () => ({
  extractPageText: vi.fn(() =>
    Promise.resolve({ pageIndex: 0, pageNumber: 1, items: [], blocks: [] })
  ),
}));

vi.mock("@/lib/pdf/editing-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf/editing-engine")>();
  return {
    ...actual,
    analyzePageContent: vi.fn(() =>
      Promise.resolve({ capabilitiesByBlockId: {}, images: [] })
    ),
    buildSinglePagePreviewPdf: vi.fn(() => Promise.resolve(new Uint8Array([1, 2]))),
  };
});

vi.mock("@/lib/pdf/export-pdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf/export-pdf")>();
  return {
    ...actual,
    exportModifiedPDF: (...args: unknown[]) => mockExportModifiedPDF(...args),
  };
});

import * as printPdfModule from "@/lib/pdf/print-pdf";
import { EditorTopBar } from "@/components/editor/top-bar";
import EditorPage from "@/app/editor/page";

function buildLoadedMock() {
  const destroySpy = vi.fn(() => Promise.resolve());
  const proxy = {
    numPages: 1,
    getPage: vi.fn(() => Promise.resolve({})),
    destroy: destroySpy,
  } as unknown as PDFDocumentProxy;

  return {
    metadata: {
      id: "doc-print-1",
      name: "printable.pdf",
      size: 2048,
      pageCount: 1,
    },
    pages: [
      {
        pageIndex: 0,
        pageNumber: 1,
        rotation: 0 as const,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
    ],
    rawBytes: new Uint8Array([37, 80, 68, 70, 49]),
    pdfDocProxy: proxy,
    destroy: destroySpy,
  };
}

describe("P08 — printPdfBytes unit lifecycle", () => {
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  const origUserAgent = navigator.userAgent;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => "blob:print-pdf-url");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    Object.defineProperty(navigator, "userAgent", {
      value: origUserAgent,
      configurable: true,
    });
    document.querySelectorAll("iframe").forEach((el) => el.remove());
  });

  it("loads PDF blob into hidden iframe, calls contentWindow.print() on load, and revokes URL on afterprint", async () => {
    const afterPrintHandlers: Array<() => void> = [];
    const printSpy = vi.fn();
    const focusSpy = vi.fn();

    const realCreateElement = document.createElement.bind(document);
    const createSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tagName: string, options?: ElementCreationOptions) => {
        const el = realCreateElement(tagName, options);
        if (tagName.toLowerCase() === "iframe") {
          Object.defineProperty(el, "contentWindow", {
            value: {
              focus: focusSpy,
              print: printSpy,
              addEventListener: (ev: string, fn: () => void) => {
                if (ev === "afterprint") afterPrintHandlers.push(fn);
              },
            },
            configurable: true,
          });
        }
        return el;
      });

    const sampleBytes = new Uint8Array([37, 80, 68, 70]);
    const printPromise = printPdfModule.printPdfBytes(sampleBytes);

    const iframe = document.querySelector("iframe") as HTMLIFrameElement;
    expect(iframe).toBeTruthy();
    expect(iframe.style.visibility).toBe("hidden");
    expect(iframe.src).toBe("blob:print-pdf-url");
    expect(printSpy).not.toHaveBeenCalled();

    fireEvent(iframe, new Event("load"));
    await printPromise;

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    // afterprint triggers immediate iframe removal & URL revocation
    afterPrintHandlers.forEach((fn) => fn());
    expect(document.querySelector("iframe")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:print-pdf-url");

    createSpy.mockRestore();
  });

  it("falls back to opening Blob URL in a new tab when iframe printing is unsupported or on mobile UA", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      configurable: true,
    });

    await printPdfModule.printPdfBytes(new Uint8Array([37, 80, 68, 70]));
    expect(document.querySelector("iframe")).toBeNull();
    expect(openSpy).toHaveBeenCalledWith(
      "blob:print-pdf-url",
      "_blank",
      "noopener,noreferrer"
    );

    vi.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:print-pdf-url");
  });
});

describe("P08 — EditorTopBar & EditorPage Print Integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLoadPDFDocument.mockReset();
    mockExportModifiedPDF.mockReset();
    mockPrintPdfBytes.mockReset();
    vi.spyOn(printPdfModule, "printPdfBytes").mockImplementation((...args) =>
      mockPrintPdfBytes(...args)
    );
  });

  it("renders Print PDF button in EditorTopBar and respects disabled state", () => {
    const onPrint = vi.fn();
    const { rerender } = render(
      <EditorTopBar
        document={null}
        selectedPageIndex={0}
        onOpenFileClick={vi.fn()}
        onPrintClick={onPrint}
        isSidebarOpen={true}
        onToggleSidebar={vi.fn()}
      />
    );

    const btn = screen.getByRole("button", { name: "Print PDF" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);

    rerender(
      <EditorTopBar
        document={{ id: "1", name: "a.pdf", size: 100, pageCount: 1 }}
        selectedPageIndex={0}
        onOpenFileClick={vi.fn()}
        onPrintClick={onPrint}
        isExporting={true}
        isSidebarOpen={true}
        onToggleSidebar={vi.fn()}
      />
    );
    expect((screen.getByRole("button", { name: "Print PDF" }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("handles Ctrl+P cleanly, prints current edited PDF when modified, and blocks double triggers", async () => {
    mockLoadPDFDocument.mockResolvedValue(buildLoadedMock());
    mockPrintPdfBytes.mockResolvedValue(undefined);

    const { container } = render(<EditorPage />);

    // Ctrl+P with no document open must NOT call preventDefault
    const emptyEvent = new KeyboardEvent("keydown", {
      key: "p",
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(emptyEvent);
    expect(emptyEvent.defaultPrevented).toBe(false);
    expect(mockPrintPdfBytes).not.toHaveBeenCalled();

    // Open sample PDF
    const pdfFile = new File(["%PDF-1.4"], "printable.pdf", {
      type: "application/pdf",
    });
    const input = container.querySelector(
      'input[accept=".pdf,application/pdf"]'
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [pdfFile] } });
    await screen.findByText("printable.pdf");

    // Ctrl+P on unedited PDF calls preventDefault and prints rawBytes without exportModifiedPDF
    const openEvent = new KeyboardEvent("keydown", {
      key: "p",
      ctrlKey: true,
      cancelable: true,
    });
    await act(async () => {
      window.dispatchEvent(openEvent);
    });
    expect(openEvent.defaultPrevented).toBe(true);
    expect(mockExportModifiedPDF).not.toHaveBeenCalled();
    expect(mockPrintPdfBytes).toHaveBeenCalledWith(
      new Uint8Array([37, 80, 68, 70, 49])
    );

    // Rotate page so edits exist, then hold export unresolved to test double-trigger prevention
    fireEvent.click(screen.getByLabelText("Rotate Clockwise"));
    mockPrintPdfBytes.mockClear();

    let resolvePrintExport!: (bytes: Uint8Array) => void;
    mockExportModifiedPDF.mockImplementation(
      () =>
        new Promise<Uint8Array>((resolve) => {
          resolvePrintExport = resolve;
        })
    );

    const printBtn = screen.getByRole("button", { name: "Print PDF" });
    fireEvent.click(printBtn);
    // Second trigger while in-flight must be ignored
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "p", ctrlKey: true, cancelable: true })
    );
    fireEvent.click(printBtn);

    expect(mockExportModifiedPDF).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePrintExport(new Uint8Array([99, 88, 77]));
    });

    await waitFor(() => {
      expect(mockPrintPdfBytes).toHaveBeenCalledTimes(1);
      expect(mockPrintPdfBytes).toHaveBeenCalledWith(new Uint8Array([99, 88, 77]));
    });
  });
});
