import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { EditorCanvasArea } from "@/components/editor/canvas-area";
import { defaultToolSettings } from "@/components/editor/toolbar";
import {
  PDFDocumentMetadata,
  PDFImageItem,
  PDFPageInfo,
  PDFTextBlock,
} from "@/types/pdf";

const mockBlock: PDFTextBlock = {
  id: "p0-b0",
  pageIndex: 0,
  pageNumber: 1,
  text: "Existing Heading",
  bounds: { x: 50, y: 700, width: 200, height: 18 },
  style: {
    fontName: "F1",
    fontFamily: "Helvetica",
    fontSize: 16,
    color: "#000000",
  },
  items: [],
};

const mockImage: PDFImageItem = {
  id: "p0-img0",
  pageIndex: 0,
  pageNumber: 1,
  imageKey: "Im1",
  occurrenceIndex: 0,
  isInlineImage: false,
  isImageMask: false,
  bounds: { x: 80, y: 400, width: 180, height: 120 },
  naturalWidth: 360,
  naturalHeight: 240,
  aspectRatio: 1.5,
  ctm: [180, 0, 0, 120, 80, 400],
  streamPath: [],
};

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: vi.fn(),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPDFPageToCanvas: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/lib/pdf/text-extraction", () => ({
  extractPageText: vi.fn(() =>
    Promise.resolve({
      pageIndex: 0,
      pageNumber: 1,
      blocks: [mockBlock],
    })
  ),
}));

vi.mock("@/lib/pdf/editing-engine", () => ({
  hasStyleChanges: vi.fn(() => false),
  analyzePageContent: vi.fn(() =>
    Promise.resolve({
      capabilitiesByBlockId: {
        "p0-b0": {
          canEditText: true,
          canDelete: true,
          canMove: true,
          canStyle: true,
          mode: "stream_text",
        },
      },
      images: [mockImage],
    })
  ),
  buildSinglePagePreviewPdf: vi.fn(() => Promise.resolve(new Uint8Array())),
}));

const EMPTY_ANNOTATIONS: never[] = [];

function StatefulCanvasHarness() {
  const [selectedPageIndex, setSelectedPageIndex] = React.useState(0);
  const [selectedAnnotationId, setSelectedAnnotationId] = React.useState<string | null>(null);
  const [selectedTextBlock, setSelectedTextBlock] = React.useState<PDFTextBlock | null>(null);
  const [selectedImageItem, setSelectedImageItem] = React.useState<PDFImageItem | null>(null);

  const docMeta: PDFDocumentMetadata = React.useMemo(
    () => ({
      id: "doc-1",
      name: "sample.pdf",
      size: 1024,
      pageCount: 2,
    }),
    []
  );

  const pages: PDFPageInfo[] = React.useMemo(
    () => [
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
    []
  );

  const rawBytes = React.useMemo(() => new Uint8Array([37, 80, 68, 70]), []);
  const pdfDocProxy = React.useMemo(
    () =>
      ({
        numPages: 2,
        getPage: vi.fn(() => Promise.resolve({})),
      }) as unknown as Parameters<typeof EditorCanvasArea>[0]["pdfDocProxy"],
    []
  );

  return (
    <div>
      <EditorCanvasArea
        document={docMeta}
        pdfDocProxy={pdfDocProxy}
        rawBytes={rawBytes}
        pages={pages}
        selectedPageIndex={selectedPageIndex}
        zoom={1}
        fitToWidth={false}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={EMPTY_ANNOTATIONS}
        selectedAnnotationId={selectedAnnotationId}
        onSelectAnnotation={(id) => {
          setSelectedAnnotationId(id);
          if (id) {
            setSelectedTextBlock(null);
            setSelectedImageItem(null);
          }
        }}
        selectedTextBlock={selectedTextBlock}
        onSelectTextBlock={(block) => {
          setSelectedTextBlock(block);
          if (block) {
            setSelectedAnnotationId(null);
            setSelectedImageItem(null);
          }
        }}
        selectedImageItem={selectedImageItem}
        onSelectImageItem={(img) => {
          setSelectedImageItem(img);
          if (img) {
            setSelectedAnnotationId(null);
            setSelectedTextBlock(null);
          }
        }}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onRequestReplaceImage={vi.fn()}
        onDeleteExistingImage={vi.fn()}
        onPageChange={setSelectedPageIndex}
        onFileSelect={vi.fn()}
      />
      <div data-testid="selected-block-id">{selectedTextBlock?.id ?? "none"}</div>
      <div data-testid="selected-image-id">{selectedImageItem?.id ?? "none"}</div>
      <button type="button" onClick={() => setSelectedPageIndex(1)}>
        Switch Page
      </button>
    </div>
  );
}

describe("EditorCanvasArea selection stability across re-renders", () => {
  it("keeps existing text block and image selections active even when parent passes inline callbacks, and clears them only on page change", async () => {
    render(<StatefulCanvasHarness />);

    const textEl = await screen.findByTestId("text-block-p0-b0");
    const imgEl = await screen.findByTestId("pdf-image-p0-img0");

    // Click existing text block and verify selection survives queued ticks
    fireEvent.click(textEl);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByTestId("selected-block-id").textContent).toBe("p0-b0");
    expect(screen.getByLabelText("Quick edit selected text")).toBeTruthy();
    const view = screen.getByRole("region", { name: "PDF view" });
    const properties = screen.getByRole("complementary", { name: "Editing properties" });
    expect(properties.parentElement).toBe(view.parentElement);
    expect(properties.contains(screen.getByRole("complementary", { name: "Selected Text Properties" }))).toBe(true);
    const navigation = screen.getByRole("navigation", { name: "PDF page navigation" });
    expect(navigation.closest("footer")).toBeTruthy();
    expect(view.contains(navigation)).toBe(false);

    // Click existing embedded PDF image and verify selection & ImagePropertiesPanel remain open
    fireEvent.click(imgEl);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByTestId("selected-image-id").textContent).toBe("p0-img0");
    expect(screen.getByLabelText("Replace selected PDF image")).toBeTruthy();
    expect(properties.contains(screen.getByRole("region", { name: "Selected PDF Image Properties" }))).toBe(true);

    // Switching pages should clear existing selections cleanly
    fireEvent.click(screen.getByText("Switch Page"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByTestId("selected-image-id").textContent).toBe("none");
    expect(screen.getByTestId("selected-block-id").textContent).toBe("none");
  }, 15000);
});
