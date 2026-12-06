import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { EditorTopBar } from "@/components/editor/top-bar";
import { EditorSidebar } from "@/components/editor/sidebar";
import { EditorCanvasArea } from "@/components/editor/canvas-area";
import { defaultToolSettings } from "@/components/editor/toolbar";
import { PDFDocumentMetadata, PDFPageInfo } from "@/types/pdf";

const mockRenderThumbnail = vi.fn(() =>
  Promise.resolve("data:image/png;base64,THUMB")
);
const mockRenderCanvas = vi.fn(() => Promise.resolve());

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: vi.fn(),
}));

vi.mock("@/lib/pdf/load-pdf", () => ({
  ensurePdfWorker: vi.fn(),
}));

vi.mock("@/lib/pdf/render-pdf", () => ({
  renderPageThumbnail: (...args: unknown[]) => mockRenderThumbnail(...(args as [])),
  renderPDFPageToCanvas: (...args: unknown[]) => mockRenderCanvas(...(args as [])),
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
  buildSinglePagePreviewPdf: vi.fn(() => Promise.resolve(new Uint8Array())),
}));

describe("EditorTopBar Component", () => {
  const sampleDoc: PDFDocumentMetadata = {
    id: "doc-1",
    name: "quarterly-report.pdf",
    size: 2048,
    pageCount: 4,
  };

  it("renders empty workspace state when no document is loaded", () => {
    render(
      <EditorTopBar
        document={null}
        selectedPageIndex={0}
        onOpenFileClick={vi.fn()}
        isSidebarOpen={true}
        onToggleSidebar={vi.fn()}
      />
    );

    expect(screen.getByText("No document loaded")).toBeTruthy();
    expect(screen.getByText("Empty workspace")).toBeTruthy();
    const exportBtn = screen.getByRole("button", { name: /Export PDF/i }) as HTMLButtonElement;
    expect(exportBtn.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("renders loaded metadata, unsaved badge, undo/redo, close, open, and export actions", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onClose = vi.fn();
    const onOpen = vi.fn();
    const onExport = vi.fn();
    const onToggleSidebar = vi.fn();

    const { rerender } = render(
      <EditorTopBar
        document={sampleDoc}
        selectedPageIndex={1}
        onOpenFileClick={onOpen}
        onCloseDocument={onClose}
        onExportClick={onExport}
        canUndo={true}
        canRedo={false}
        onUndo={onUndo}
        onRedo={onRedo}
        isSidebarOpen={true}
        onToggleSidebar={onToggleSidebar}
        hasUnsavedChanges={true}
      />
    );

    expect(screen.getByText("quarterly-report.pdf")).toBeTruthy();
    expect(screen.getByText("Page 2 of 4 • 2 KB")).toBeTruthy();
    expect(screen.getByText("Unsaved Changes")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);

    const redoBtn = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(redoBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Open PDF/i }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
    expect(onExport).toHaveBeenCalledTimes(1);

    rerender(
      <EditorTopBar
        document={sampleDoc}
        selectedPageIndex={1}
        onOpenFileClick={onOpen}
        onExportClick={onExport}
        isExporting={true}
        isSidebarOpen={false}
        onToggleSidebar={onToggleSidebar}
      />
    );
    expect(screen.getByText("Exporting...")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
  });
});

describe("EditorSidebar Component", () => {
  const pages: PDFPageInfo[] = [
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
      rotation: 90,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
    {
      pageIndex: 2,
      pageNumber: 3,
      rotation: 0,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
  ];

  beforeEach(() => {
    mockRenderThumbnail.mockClear();
  });

  it("renders empty state when there are no pages", () => {
    render(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={null}
        pages={[]}
        selectedPageIndex={0}
        onSelectPage={vi.fn()}
      />
    );

    expect(screen.getByText("No Pages Loaded")).toBeTruthy();
    expect(screen.getByText("Pages (0)")).toBeTruthy();
  });

  it("handles thumbnail generation, rotate/move/delete buttons, keyboard selection, and drag-reorder", async () => {
    const onSelectPage = vi.fn();
    const onRotatePage = vi.fn();
    const onDeletePage = vi.fn();
    const onMovePage = vi.fn();
    const fakeProxy = { numPages: 3 } as unknown as PDFDocumentProxy;

    render(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={fakeProxy}
        pages={pages}
        selectedPageIndex={1}
        onSelectPage={onSelectPage}
        onRotatePage={onRotatePage}
        onDeletePage={onDeletePage}
        onMovePage={onMovePage}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("Pages (3)")).toBeTruthy();
    expect(screen.getByText("Page 2 (90°)")).toBeTruthy();

    // Action buttons operate on selectedPageIndex = 1
    fireEvent.click(screen.getByLabelText("Rotate Counter-Clockwise"));
    expect(onRotatePage).toHaveBeenCalledWith(1, -90);

    fireEvent.click(screen.getByLabelText("Rotate Clockwise"));
    expect(onRotatePage).toHaveBeenCalledWith(1, 90);

    fireEvent.click(screen.getByLabelText("Move Page Up"));
    expect(onMovePage).toHaveBeenCalledWith(1, 0);

    fireEvent.click(screen.getByLabelText("Move Page Down"));
    expect(onMovePage).toHaveBeenCalledWith(1, 2);

    fireEvent.click(screen.getByLabelText("Delete Page"));
    expect(onDeletePage).toHaveBeenCalledWith(1);

    // Keyboard Enter selects page
    const page1Card = screen.getByText("Page 1").closest("[role='button']") as HTMLElement;
    const page3Card = screen.getByText("Page 3").closest("[role='button']") as HTMLElement;
    fireEvent.keyDown(page3Card, { key: "Enter" });
    expect(onSelectPage).toHaveBeenCalledWith(2);

    // Drag page 0 onto page 2 triggers onMovePage(0, 2)
    const transferStore: Record<string, string> = {};
    const dataTransfer = {
      setData: vi.fn((k: string, v: string) => {
        transferStore[k] = v;
      }),
      getData: vi.fn((k: string) => transferStore[k] || ""),
      effectAllowed: "move",
      dropEffect: "move",
    };

    fireEvent.dragStart(page1Card, { dataTransfer });
    fireEvent.dragOver(page3Card, { dataTransfer });
    fireEvent.drop(page3Card, { dataTransfer });
    fireEvent.dragEnd(page1Card);

    expect(onMovePage).toHaveBeenCalledWith(0, 2);
  });
});

describe("EditorCanvasArea Component", () => {
  beforeEach(() => {
    mockRenderCanvas.mockReset();
    mockRenderCanvas.mockImplementation(() => Promise.resolve());
  });

  it("renders Dropzone empty state when no document is loaded", () => {
    render(
      <EditorCanvasArea
        document={null}
        pdfDocProxy={null}
        pages={[]}
        selectedPageIndex={0}
        zoom={1}
        fitToWidth={false}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[]}
        selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onPageChange={vi.fn()}
        onFileSelect={vi.fn()}
      />
    );

    expect(screen.getByText("Welcome to the PDF Editor")).toBeTruthy();
    expect(screen.getByText(/Privacy First/i)).toBeTruthy();
  });

  it("navigates pages via Prev/Next buttons and keyboard arrows, and displays render error", async () => {
    const onPageChange = vi.fn();
    mockRenderCanvas.mockRejectedValueOnce(new Error("Canvas GPU lost"));

    const docMeta: PDFDocumentMetadata = {
      id: "doc-c",
      name: "nav.pdf",
      size: 512,
      pageCount: 2,
    };
    const pages: PDFPageInfo[] = [0, 1].map((i) => ({
      pageIndex: i,
      pageNumber: i + 1,
      rotation: i === 1 ? 90 : 0,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    }));
    const proxy = {
      numPages: 2,
      getPage: vi.fn(() => Promise.resolve({})),
    } as unknown as PDFDocumentProxy;

    render(
      <EditorCanvasArea
        document={docMeta}
        pdfDocProxy={proxy}
        pages={pages}
        selectedPageIndex={0}
        zoom={1}
        fitToWidth={false}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[]}
        selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onPageChange={onPageChange}
        onFileSelect={vi.fn()}
      />
    );

    expect(await screen.findByText("Canvas GPU lost")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Next Page"));
    expect(onPageChange).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});
