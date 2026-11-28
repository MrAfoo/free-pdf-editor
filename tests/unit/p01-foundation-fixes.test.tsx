import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  computeFitZoom,
  EditorCanvasArea,
  validatePageJumpInput,
} from "@/components/editor/canvas-area";
import { Dialog } from "@/components/ui/dialog";
import { EditorToolbar } from "@/components/editor/toolbar";
import { resolveEditorShortcut } from "@/lib/pdf/shortcuts";
import { TypographyToolbar } from "@/components/editor/typography-toolbar";
import { PDFDocumentMetadata, PDFPageInfo, PDFTextBlock } from "@/types/pdf";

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

describe("P01 — Fit Calculation, Page Jump, Hand Pan, Shortcuts, Dialog Trap & Font Input", () => {
  it("computes Fit Width & Fit Page zoom for a 612x792pt page in 1288px container at 0° and 90°", () => {
    expect(computeFitZoom("width", 1288, 900, 612, 792, 0)).toBe(2);
    expect(computeFitZoom("width", 1288, 900, 612, 792, 90)).toBe(1.55);

    // Fit Page constrains by vertical available space: (900 - 64) / 792 = 836 / 792 = 1.06
    expect(computeFitZoom("page", 1288, 900, 612, 792, 0)).toBe(1.06);
    // At 90°, height becomes 612: min(1224 / 792 = 1.545, 836 / 612 = 1.366) -> 1.37
    expect(computeFitZoom("page", 1288, 900, 612, 792, 90)).toBe(1.37);
  });

  it("validates page jump inputs rejecting 0, > numPages, NaN, and decimals", () => {
    expect(validatePageJumpInput("0", 5).valid).toBe(false);
    expect(validatePageJumpInput("-2", 5).valid).toBe(false);
    expect(validatePageJumpInput("6", 5).valid).toBe(false);
    expect(validatePageJumpInput("abc", 5).valid).toBe(false);
    expect(validatePageJumpInput("2.5", 5).valid).toBe(false);
    expect(validatePageJumpInput("", 5).valid).toBe(false);
    expect(validatePageJumpInput("3", 5)).toEqual({
      valid: true,
      pageIndex: 2,
    });
  });

  it("supports Page jump box validation and Hand drag-to-pan without blocking touch scrolling", async () => {
    const onPageChange = vi.fn();
    const docMeta: PDFDocumentMetadata = {
      id: "doc-1",
      name: "test.pdf",
      size: 100,
      pageCount: 3,
    };
    const pages: PDFPageInfo[] = [0, 1, 2].map((i) => ({
      pageIndex: i,
      pageNumber: i + 1,
      rotation: 0,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    }));
    const proxy = {
      numPages: 3,
      getPage: vi.fn(() => Promise.resolve({})),
    } as unknown as Parameters<typeof EditorCanvasArea>[0]["pdfDocProxy"];

    render(
      <EditorCanvasArea
        document={docMeta}
        pdfDocProxy={proxy}
        pages={pages}
        selectedPageIndex={0}
        zoom={1}
        fitToWidth={false}
        activeTool="hand"
        toolSettings={{
          textColor: "#000000",
          fontSize: 16,
          fontFamily: "Helvetica",
          strokeColor: "#000000",
          strokeWidth: 2,
          highlightColor: "#fbbf24",
          highlightOpacity: 0.35,
        }}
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

    await act(async () => {
      await Promise.resolve();
    });

    const jumpInput = screen.getByLabelText("Jump to page") as HTMLInputElement;
    fireEvent.change(jumpInput, { target: { value: "99" } });
    fireEvent.submit(jumpInput.closest("form")!);
    expect(screen.getByRole("alert").textContent).toContain("between 1 and 3");
    expect(onPageChange).not.toHaveBeenCalled();

    fireEvent.change(jumpInput, { target: { value: "2" } });
    fireEvent.submit(jumpInput.closest("form")!);
    expect(onPageChange).toHaveBeenCalledWith(1);

    // Drag-to-pan scrolls main container on mouse pointermove, while preserving pan-x pan-y touchAction
    const main = screen.getByRole("main");
    expect(main.style.touchAction).toBe("pan-x pan-y");
    main.scrollLeft = 100;
    main.scrollTop = 200;

    fireEvent.pointerDown(main, {
      button: 0,
      pointerType: "mouse",
      clientX: 300,
      clientY: 300,
    });
    fireEvent.pointerMove(window, { clientX: 250, clientY: 220 });
    expect(main.scrollLeft).toBe(150);
    expect(main.scrollTop).toBe(280);
    fireEvent.pointerUp(window);
  });

  it("resolves single-key editor shortcuts and ignores inputs, selects, contentEditable, and modifier keys", () => {
    const div = document.createElement("div");
    expect(
      resolveEditorShortcut({
        key: "v",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("tool-select");
    expect(
      resolveEditorShortcut({
        key: "h",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("tool-hand");
    expect(
      resolveEditorShortcut({
        key: "T",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("tool-text");
    expect(
      resolveEditorShortcut({
        key: "d",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("tool-draw");
    expect(
      resolveEditorShortcut({
        key: "=",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("zoom-in");
    expect(
      resolveEditorShortcut({
        key: "-",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("zoom-out");
    expect(
      resolveEditorShortcut({
        key: "0",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("zoom-reset");
    expect(
      resolveEditorShortcut({
        key: "?",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBe("open-shortcuts");

    // Ignored inside input/textarea/select/contentEditable
    for (const tag of ["input", "textarea", "select"]) {
      const el = document.createElement(tag);
      expect(
        resolveEditorShortcut({
          key: "v",
          ctrlKey: false,
          metaKey: false,
          altKey: false,
          target: el,
        })
      ).toBeNull();
    }

    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    expect(
      resolveEditorShortcut({
        key: "t",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: editable,
      })
    ).toBeNull();

    // Ignored when Ctrl/Cmd/Alt held
    expect(
      resolveEditorShortcut({
        key: "t",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        target: div,
      })
    ).toBeNull();
    expect(
      resolveEditorShortcut({
        key: "0",
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        target: div,
      })
    ).toBeNull();
    expect(
      resolveEditorShortcut({
        key: "h",
        ctrlKey: false,
        metaKey: false,
        altKey: true,
        target: div,
      })
    ).toBeNull();
  });

  it("traps Tab focus inside Dialog and restores focus to the trigger element on close", () => {
    function DialogHarness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Modal
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <button type="button">First Action</button>
            <button type="button" onClick={() => setOpen(false)}>
              Last Action
            </button>
          </Dialog>
        </div>
      );
    }

    render(<DialogHarness />);
    const triggerBtn = screen.getByText("Open Modal");
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    fireEvent.click(triggerBtn);
    const firstBtn = screen.getByText("First Action");
    const lastBtn = screen.getByText("Last Action");
    expect(document.activeElement).toBe(firstBtn);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(lastBtn);

    // Tab from last wraps back to first
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(firstBtn);

    // Closing dialog restores focus to trigger
    fireEvent.click(lastBtn);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it("exposes Fit Width / Fit Page buttons, accurate notice copy, and restricts font picker to .ttf,.otf", () => {
    const onFitWidth = vi.fn();
    const onFitPage = vi.fn();
    const onShortcuts = vi.fn();

    render(
      <EditorToolbar
        activeTool="select"
        onSelectTool={vi.fn()}
        zoom={1}
        fitMode="width"
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={onFitWidth}
        onFitToPage={onFitPage}
        onResetZoom={vi.fn()}
        onOpenShortcuts={onShortcuts}
        isDocumentLoaded={true}
      />
    );

    expect(
      screen.getByText("Select edits PDF text & images; other tools add overlays")
    ).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Fit Page" })[0]);
    expect(onFitPage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Keyboard Shortcuts" })[0]);
    expect(onShortcuts).toHaveBeenCalledTimes(1);

    const sampleBlock: PDFTextBlock = {
      id: "b1",
      pageIndex: 0,
      pageNumber: 1,
      text: "Hello",
      bounds: { x: 10, y: 10, width: 50, height: 12 },
      style: { fontName: "F1", fontFamily: "Helvetica", fontSize: 12 },
      items: [],
    };
    render(
      <TypographyToolbar
        selectedBlock={sampleBlock}
        currentText="Hello"
        onApplyStyle={vi.fn()}
      />
    );
    const fontInput = screen.getByLabelText(
      "Upload custom TrueType or OpenType font"
    ) as HTMLInputElement;
    expect(fontInput.accept).toBe(".ttf,.otf");
  });
});
