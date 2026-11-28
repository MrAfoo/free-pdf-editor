import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { EditorCanvasArea } from "@/components/editor/canvas-area";
import { defaultToolSettings } from "@/components/editor/toolbar";
import {
  ExistingTextEdit,
  PDFDocumentMetadata,
  PDFPageInfo,
  PDFTextBlock,
} from "@/types/pdf";

const mockBuildPreview = vi.fn();
const mockRenderToCanvas = vi.fn(() => Promise.resolve());
const mockPdfjsGetDocument = vi.fn();

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: (...args: unknown[]) => mockPdfjsGetDocument(...args),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPDFPageToCanvas: (...args: unknown[]) =>
    mockRenderToCanvas(...(args as [])),
  renderPageThumbnail: vi.fn(() => Promise.resolve("data:image/png;base64,T")),
}));

vi.mock("@/lib/pdf/text-extraction", () => ({
  extractPageText: vi.fn(() =>
    Promise.resolve({ pageIndex: 0, pageNumber: 1, blocks: [] })
  ),
}));

vi.mock("@/lib/pdf/editing-engine", () => ({
  hasStyleChanges: vi.fn(() => false),
  analyzePageContent: vi.fn(() =>
    Promise.resolve({ capabilitiesByBlockId: {}, images: [] })
  ),
  buildSinglePagePreviewPdf: (...args: unknown[]) => mockBuildPreview(...args),
}));

describe("P03.2 — Debounced Preview Rebuilds & Stale Cancellation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockBuildPreview.mockReset();
    mockRenderToCanvas.mockReset();
    mockRenderToCanvas.mockImplementation(() => Promise.resolve());
    mockPdfjsGetDocument.mockReset();
    mockPdfjsGetDocument.mockImplementation(() => ({
      promise: Promise.resolve({
        destroy: vi.fn(() => Promise.resolve()),
      }),
      destroy: vi.fn(() => Promise.resolve()),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces rapid consecutive text edits and builds preview once using only the latest edit state", async () => {
    mockBuildPreview.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));

    const docMeta: PDFDocumentMetadata = {
      id: "doc-p03",
      name: "large.pdf",
      size: 2048,
      pageCount: 1,
    };
    const pages: PDFPageInfo[] = [
      {
        pageIndex: 0,
        pageNumber: 1,
        rotation: 0,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
    ];
    const rawBytes = new Uint8Array([37, 80, 68, 70]);
    const proxy = {
      numPages: 1,
      getPage: vi.fn(() => Promise.resolve({})),
    } as unknown as PDFDocumentProxy;

    const baseBlock: PDFTextBlock = {
      id: "b0",
      pageIndex: 0,
      pageNumber: 1,
      text: "Hello",
      bounds: { x: 40, y: 700, width: 50, height: 12 },
      style: { fontName: "Helvetica", fontFamily: "Helvetica", fontSize: 12 },
      items: [],
    };

    const makeEdit = (dx: number): ExistingTextEdit => ({
      id: "ed-1",
      blockId: "b0",
      pageIndex: 0,
      originalBlock: baseBlock,
      currentText: `Hello ${dx}`,
      currentBounds: { ...baseBlock.bounds, x: 40 + dx },
      deltaX: dx,
      deltaY: 0,
      isDeleted: false,
      updatedAt: dx,
    });

    const { rerender } = render(
      <EditorCanvasArea
        document={docMeta}
        pdfDocProxy={proxy}
        rawBytes={rawBytes}
        pages={pages}
        selectedPageIndex={0}
        zoom={1}
        fitToWidth={false}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[]}
        textEdits={[]}
        selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onPageChange={vi.fn()}
        onFileSelect={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockBuildPreview).not.toHaveBeenCalled();

    // Simulate rapid drag ticks updating textEdits repeatedly
    for (const dx of [10, 20, 30, 40, 50]) {
      rerender(
        <EditorCanvasArea
          document={docMeta}
          pdfDocProxy={proxy}
          rawBytes={rawBytes}
          pages={pages}
          selectedPageIndex={0}
          zoom={1}
          fitToWidth={false}
          activeTool="select"
          toolSettings={defaultToolSettings}
          annotations={[]}
          textEdits={[makeEdit(dx)]}
          selectedAnnotationId={null}
          onSelectAnnotation={vi.fn()}
          onAddAnnotation={vi.fn()}
          onUpdateAnnotation={vi.fn()}
          onDeleteAnnotation={vi.fn()}
          onPageChange={vi.fn()}
          onFileSelect={vi.fn()}
        />
      );
    }

    // Not called before 120ms debounce expires
    expect(mockBuildPreview).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(130);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Built exactly ONCE with the latest edit state (deltaX = 50)
    expect(mockBuildPreview).toHaveBeenCalledTimes(1);
    const passedEdits = mockBuildPreview.mock.calls[0][2] as ExistingTextEdit[];
    expect(passedEdits[0].deltaX).toBe(50);
    expect(passedEdits[0].currentText).toBe("Hello 50");
  });
});
