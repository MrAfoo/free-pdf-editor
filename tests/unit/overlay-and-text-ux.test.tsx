import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";
import {
  Annotation,
  ImageAnnotation,
  PDFTextBlock,
  TextAnnotation,
  ToolSettings,
} from "@/types/pdf";
import type { EditingCapability } from "@/lib/pdf/editing-engine";
import { extractImagesFromPdfBytes } from "@/lib/pdf/editing-engine";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { createSinglePagePdf } from "@/tests/fixtures/pdf-fixtures";

const defaultToolSettings: ToolSettings = {
  strokeColor: "#000000",
  strokeWidth: 2,
  highlightColor: "#fbbf24",
  highlightOpacity: 0.35,
  textColor: "#000000",
  fontSize: 16,
  fontFamily: "Helvetica",
};

function StatefulAnnotationHarness({
  initialTool = "text",
  initialAnnotations = [],
  initialSelectedId = null,
}: {
  initialTool?: "select" | "text";
  initialAnnotations?: Annotation[];
  initialSelectedId?: string | null;
}) {
  const [annotations, setAnnotations] = React.useState<Annotation[]>(initialAnnotations);
  const [selectedId, setSelectedId] = React.useState<string | null>(initialSelectedId);

  return (
    <div style={{ width: 612, height: 792, position: "relative" }}>
      <AnnotationLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool={initialTool}
        toolSettings={defaultToolSettings}
        annotations={annotations}
        selectedAnnotationId={selectedId}
        onSelectAnnotation={setSelectedId}
        onAddAnnotation={(a) => setAnnotations((prev) => [...prev, a])}
        onUpdateAnnotation={(updated) =>
          setAnnotations((prev) =>
            prev.map((a) => (a.id === updated.id ? updated : a))
          )
        }
        onDeleteAnnotation={(id) =>
          setAnnotations((prev) => prev.filter((a) => a.id !== id))
        }
      />
      <div data-testid="annotation-count">{annotations.length}</div>
      <div data-testid="selected-annotation">{selectedId ?? "none"}</div>
    </div>
  );
}

describe("AnnotationLayer Overlay Editor & Delete UX", () => {
  it.each([0, 90] as const)("matches exported line wrapping and baselines at page rotation %i", async (rotation) => {
    const box: TextAnnotation = {
      id: "wrapped", type: "text", pageIndex: 0, x: 48, y: 600, width: 30,
      height: 90, fontFamily: "Courier", fontSize: 10, color: "#000000",
      text: "One two\r\n\r\nabcdefgh", createdAt: 0,
    };
    render(
      <AnnotationLayer
        pageIndex={0} rotation={rotation} dimensions={{ width: 612, height: 792 }}
        zoom={1.5} activeTool="select" toolSettings={defaultToolSettings}
        annotations={[box]} selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()} onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()} onDeleteAnnotation={vi.fn()}
      />
    );
    const svg = screen.getByRole("img", { name: "One two abcdefgh" });
    const previewLines = [...svg.querySelectorAll("text")].map((line) => ({
      text: line.textContent,
      baseline: Number(line.getAttribute("y")),
    }));
    expect(previewLines.map((line) => line.text)).toEqual(["One", "two", "", "abcde", "fgh"]);
    expect(svg.parentElement?.style.transform).toContain(`rotate(${rotation}deg)`);

    const bytes = await exportModifiedPDF({
      originalBytes: await createSinglePagePdf(),
      pages: [{ pageIndex: 0, pageNumber: 1, rotation, dimensions: { width: 612, height: 792 }, isDeleted: false }],
      annotations: [box],
    });
    const loaded = await loadPDFDocument(bytes);
    try {
      const page = await loaded.pdfDocProxy.getPage(1);
      const { items } = await page.getTextContent();
      expect(page.rotate).toBe(rotation);
      expect(items.flatMap((item) => "str" in item && item.str ? [{
        text: item.str,
        baseline: box.y + box.height - item.transform[5],
      }] : [])).toEqual(previewLines.filter((line) => line.text));
    } finally {
      await loaded.destroy();
    }
  });

  it("rotates an image overlay in place and keeps its center in the exported PDF", async () => {
    const image: ImageAnnotation = {
      id: "rotation", type: "image", pageIndex: 0, x: 100, y: 300, width: 80,
      height: 40, originalWidth: 2, originalHeight: 1, aspectRatio: 2, createdAt: 0,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    };
    const onUpdate = vi.fn<(annotation: ImageAnnotation) => void>();
    const show = (annot: ImageAnnotation) => (
      <AnnotationLayer
        pageIndex={0} rotation={90} dimensions={{ width: 612, height: 792 }}
        zoom={1.5} activeTool="select" toolSettings={defaultToolSettings}
        annotations={[annot]} selectedAnnotationId={annot.id}
        onSelectAnnotation={vi.fn()} onAddAnnotation={vi.fn()}
        onUpdateAnnotation={(update) => { if (update.type === "image") onUpdate(update); }}
        onDeleteAnnotation={vi.fn()}
      />
    );
    const view = render(show(image));
    const surface = screen.getByAltText("Overlay Image").parentElement;
    expect(surface?.style.transform).toContain("rotate(90deg)");
    fireEvent.click(screen.getByRole("button", { name: "Rotate image clockwise 90 degrees" }));
    expect(onUpdate).toHaveBeenLastCalledWith({ ...image, rotation: 90 });
    view.rerender(show(onUpdate.mock.calls[0][0]));
    const corner = screen.getByLabelText("Resize bottom-right corner");
    fireEvent.pointerDown(corner, { button: 0, clientX: 300, clientY: 250 });
    fireEvent.pointerMove(window, { clientX: 270, clientY: 250 });
    fireEvent.pointerUp(window, { clientX: 270, clientY: 250 });
    expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      rotation: 90, width: 100, height: 50,
    }));
    const angle = screen.getByRole("spinbutton", { name: "Image rotation in degrees" });
    fireEvent.change(angle, { target: { value: "-30" } });
    fireEvent.blur(angle);
    const edited = onUpdate.mock.lastCall![0];
    expect(edited).toEqual({ ...image, rotation: 330 });
    view.rerender(show(edited));
    expect(surface?.style.transform).toContain("rotate(420deg)");
    expect(surface?.style.width).toBe("120px");
    expect(surface?.style.height).toBe("60px");

    const bytes = await exportModifiedPDF({
      originalBytes: await createSinglePagePdf(),
      pages: [{ pageIndex: 0, pageNumber: 1, rotation: 90, dimensions: { width: 612, height: 792 }, isDeleted: false }],
      annotations: [edited],
    });
    const [embedded] = await extractImagesFromPdfBytes(bytes, 0);
    expect(embedded.rotationDegrees).toBe(30);
    expect(embedded.bounds.x + embedded.bounds.width / 2).toBeCloseTo(140);
    expect(embedded.bounds.y + embedded.bounds.height / 2).toBeCloseTo(320);
  });
  const originalSetPointerCapture = HTMLElement.prototype.setPointerCapture;
  const originalHasPointerCapture = HTMLElement.prototype.hasPointerCapture;
  const originalReleasePointerCapture = HTMLElement.prototype.releasePointerCapture;

  beforeEach(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });

  afterEach(() => {
    HTMLElement.prototype.setPointerCapture = originalSetPointerCapture;
    HTMLElement.prototype.hasPointerCapture = originalHasPointerCapture;
    HTMLElement.prototype.releasePointerCapture = originalReleasePointerCapture;
  });

  it("spawns inline text overlay, allows typing, closes on Done, cancels cleanly on ×, and avoids stacking duplicates", () => {
    const { container } = render(<StatefulAnnotationHarness initialTool="text" />);
    // container.firstElementChild is the harness wrapper; its first child is AnnotationLayer's containerRef
    const layer = container.firstElementChild?.firstElementChild as HTMLElement;

    // Click empty page canvas to spawn New Text Overlay
    fireEvent.pointerDown(layer, { button: 0, clientX: 120, clientY: 160 });
    expect(screen.getByTestId("annotation-count").textContent).toBe("1");

    const textarea = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    expect(textarea.value).toBe("New Text Overlay");

    // PointerDown + typing inside textarea must NOT spawn another box
    fireEvent.pointerDown(textarea, { button: 0 });
    fireEvent.change(textarea, { target: { value: "Updated Overlay Text" } });
    expect(textarea.value).toBe("Updated Overlay Text");
    expect(screen.getByTestId("annotation-count").textContent).toBe("1");

    // Clicking Done saves & closes the editor box completely
    const doneBtn = screen.getByLabelText("Save text edit");
    fireEvent.pointerDown(doneBtn, { button: 0 });
    fireEvent.click(doneBtn);

    expect(screen.queryByLabelText("Edit text overlay")).toBeNull();
    expect(screen.getByLabelText("Updated Overlay Text")).toBeTruthy();
    expect(screen.getByTestId("annotation-count").textContent).toBe("1");

    // Reopen editor via floating bar Edit button and cancel via × (Close)
    const editBtn = screen.getByLabelText("Edit text content");
    fireEvent.pointerDown(editBtn, { button: 0 });
    fireEvent.click(editBtn);

    const reopenedTextarea = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    fireEvent.change(reopenedTextarea, { target: { value: "Discarded Change" } });

    const cancelBtn = screen.getByLabelText("Cancel text edit");
    fireEvent.pointerDown(cancelBtn, { button: 0 });
    fireEvent.click(cancelBtn);

    expect(screen.queryByLabelText("Edit text overlay")).toBeNull();
    expect(screen.getByLabelText("Updated Overlay Text")).toBeTruthy();

    // Reopen editor again, change text, then click empty canvas to save & close without stacking
    const editBtn2 = screen.getByLabelText("Edit text content");
    fireEvent.pointerDown(editBtn2, { button: 0 });
    fireEvent.click(editBtn2);

    const textarea2 = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    fireEvent.change(textarea2, { target: { value: "Saved On Outside Click" } });
    fireEvent.pointerDown(layer, { button: 0, clientX: 300, clientY: 300 });

    expect(screen.queryByLabelText("Edit text overlay")).toBeNull();
    expect(screen.getByLabelText("Saved On Outside Click")).toBeTruthy();
    expect(screen.getByTestId("annotation-count").textContent).toBe("1");
  });

  it("deletes selected image and text overlays without pointer capture stealing the Trash click", () => {
    const imgAnnot: ImageAnnotation = {
      id: "img-1",
      type: "image",
      pageIndex: 0,
      x: 100,
      y: 400,
      width: 150,
      height: 100,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      originalWidth: 150,
      originalHeight: 100,
      aspectRatio: 1.5,
      createdAt: 1700000000000,
    };

    const textAnnot: TextAnnotation = {
      id: "txt-1",
      type: "text",
      pageIndex: 0,
      x: 100,
      y: 250,
      width: 140,
      height: 24,
      text: "Removable Text",
      fontSize: 14,
      color: "#000000",
      fontFamily: "Helvetica",
      createdAt: 1700000000000,
    };

    render(
      <StatefulAnnotationHarness
        initialTool="select"
        initialAnnotations={[imgAnnot, textAnnot]}
        initialSelectedId="img-1"
      />
    );

    expect(screen.getByTestId("annotation-count").textContent).toBe("2");

    // Delete selected image overlay
    const deleteImgBtn = screen.getByLabelText("Delete overlay");
    fireEvent.pointerDown(deleteImgBtn, { button: 0 });
    fireEvent.click(deleteImgBtn);

    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
    expect(screen.getByTestId("annotation-count").textContent).toBe("1");
    expect(screen.queryByAltText("Overlay Image")).toBeNull();

    // Select and delete remaining text overlay
    const textOverlay = screen.getByText("Removable Text");
    fireEvent.click(textOverlay);
    expect(screen.getByTestId("selected-annotation").textContent).toBe("txt-1");

    const deleteTxtBtn = screen.getByLabelText("Delete overlay");
    fireEvent.pointerDown(deleteTxtBtn, { button: 0 });
    fireEvent.click(deleteTxtBtn);

    expect(screen.getByTestId("annotation-count").textContent).toBe("0");
    expect(screen.queryByText("Removable Text")).toBeNull();
  });

  it("reopens placed TextAnnotation for editing on click (text tool) and double-click (select tool)", () => {
    const textAnnot: TextAnnotation = {
      id: "txt-reedit",
      type: "text",
      pageIndex: 0,
      x: 100,
      y: 300,
      width: 160,
      height: 28,
      text: "Editable Label",
      fontSize: 16,
      color: "#000000",
      fontFamily: "Helvetica",
      createdAt: 1700000000000,
    };

    const { rerender } = render(
      <StatefulAnnotationHarness
        initialTool="text"
        initialAnnotations={[textAnnot]}
        initialSelectedId={null}
      />
    );

    // 1) In 'text' tool: clicking a saved TextAnnotation opens the inline editor directly
    fireEvent.click(screen.getByText("Editable Label"));
    const editorInTextMode = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    expect(editorInTextMode.value).toBe("Editable Label");
    fireEvent.change(editorInTextMode, { target: { value: "Edited Once" } });
    fireEvent.click(screen.getByLabelText("Save text edit"));
    expect(screen.queryByLabelText("Edit text overlay")).toBeNull();
    expect(screen.getByText("Edited Once")).toBeTruthy();

    // 2) In 'select' tool: clicking then double-clicking opens editor without setPointerCapture blocking
    rerender(
      <AnnotationLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[{ ...textAnnot, text: "Edited Once" }]}
        selectedAnnotationId="txt-reedit"
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
      />
    );

    const editFloatingBtn = screen.getByLabelText("Edit text content");
    expect(editFloatingBtn.textContent).toContain("Edit");

    const labelEl = screen.getByText("Edited Once");
    fireEvent.pointerDown(labelEl, { button: 0, clientX: 120, clientY: 480 });
    fireEvent.pointerUp(window, { clientX: 120, clientY: 480 });
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();

    fireEvent.dblClick(labelEl);
    const editorInSelectMode = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    expect(editorInSelectMode.value).toBe("Edited Once");
  });

  it("resizes uploaded ImageAnnotation proportionally by default and freely with Shift via corner handles", () => {
    const imgAnnot: ImageAnnotation = {
      id: "img-resize",
      type: "image",
      pageIndex: 0,
      x: 100,
      y: 400,
      width: 150,
      height: 100,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      originalWidth: 300,
      originalHeight: 200,
      aspectRatio: 1.5,
      createdAt: 1700000000000,
    };

    const onUpdate = vi.fn();

    render(
      <AnnotationLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[imgAnnot]}
        selectedAnnotationId="img-resize"
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={onUpdate}
        onDeleteAnnotation={vi.fn()}
      />
    );

    const seHandle = screen.getByLabelText("Resize bottom-right corner");

    // Proportional resize (lock aspect ratio = true): drag SE corner +60px X, +10px Y
    // Initial height=100, aspect=1.5 -> width=150 -> +60 => w=210, h=140
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 250, clientY: 392 });
    fireEvent.pointerMove(window, { clientX: 310, clientY: 402 });
    fireEvent.pointerUp(window, { clientX: 310, clientY: 402 });

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const proportionalUpdate = onUpdate.mock.calls[0][0] as ImageAnnotation;
    expect(Math.round(proportionalUpdate.width)).toBe(210);
    expect(Math.round(proportionalUpdate.height)).toBe(140);

    // Free resize with Shift held: drag SE corner +40px X, -20px Y
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 250, clientY: 392 });
    fireEvent.pointerMove(window, { clientX: 290, clientY: 372, shiftKey: true });
    fireEvent.pointerUp(window, { clientX: 290, clientY: 372, shiftKey: true });

    expect(onUpdate).toHaveBeenCalledTimes(2);
    const freeUpdate = onUpdate.mock.calls[1][0] as ImageAnnotation;
    expect(Math.round(freeUpdate.width)).toBe(190);
    expect(Math.round(freeUpdate.height)).toBe(80);
  });
});

describe("TextLayer & TextPropertiesPanel Selection & Quick Action UX", () => {
  const sampleBlock: PDFTextBlock = {
    id: "p0-b0",
    pageIndex: 0,
    pageNumber: 1,
    text: "BSCS student currently learning Agentic AI Architecture",
    bounds: { x: 40, y: 700, width: 320, height: 14 },
    style: {
      fontName: "F1",
      fontFamily: "Helvetica",
      fontSize: 12,
      color: "#000000",
    },
    items: [],
  };

  it("prevents accidental drag-move on an unselected block until selected", () => {
    const onSelectBlock = vi.fn();
    const onMoveTextBlock = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        blocks={[sampleBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelectBlock}
        onMoveTextBlock={onMoveTextBlock}
      />
    );

    const blockEl = screen.getByTestId("text-block-p0-b0");

    // Swiping on an unselected block should NOT trigger a move
    fireEvent.pointerDown(blockEl, { button: 0, clientX: 50, clientY: 80 });
    fireEvent.pointerMove(window, { clientX: 90, clientY: 80 });
    fireEvent.pointerUp(window, { clientX: 90, clientY: 80 });

    expect(onMoveTextBlock).not.toHaveBeenCalled();

    // Normal click selects the block cleanly
    fireEvent.click(blockEl);
    expect(onSelectBlock).toHaveBeenCalledWith(sampleBlock);
  });

  it("renders floating Edit, Font, and Delete actions on selected text block without deselecting", () => {
    const onSelectBlock = vi.fn();
    const onRequestEditBlock = vi.fn();
    const onRequestStyleBlock = vi.fn();
    const onDeleteTextBlock = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        blocks={[sampleBlock]}
        selectedBlockId="p0-b0"
        onSelectBlock={onSelectBlock}
        onRequestEditBlock={onRequestEditBlock}
        onRequestStyleBlock={onRequestStyleBlock}
        onDeleteTextBlock={onDeleteTextBlock}
      />
    );

    const editBtn = screen.getByLabelText("Quick edit selected text");
    fireEvent.pointerDown(editBtn, { button: 0 });
    fireEvent.click(editBtn);
    expect(onRequestEditBlock).toHaveBeenCalledWith(sampleBlock);
    expect(onSelectBlock).not.toHaveBeenCalledWith(null);

    const styleBtn = screen.getByLabelText("Quick style selected text");
    fireEvent.pointerDown(styleBtn, { button: 0 });
    fireEvent.click(styleBtn);
    expect(onRequestStyleBlock).toHaveBeenCalledWith(sampleBlock);
    expect(onSelectBlock).not.toHaveBeenCalledWith(null);

    const deleteBtn = screen.getByLabelText("Quick delete selected text");
    fireEvent.pointerDown(deleteBtn, { button: 0 });
    fireEvent.click(deleteBtn);
    expect(onDeleteTextBlock).toHaveBeenCalledWith(sampleBlock);
    expect(onSelectBlock).not.toHaveBeenCalledWith(null);
  });

  it("opens Typography controls immediately via openStyleTrigger or when subset font cannot edit directly", () => {
    const subsetCap: EditingCapability = {
      canEditText: false,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "delete_move_only",
      fontWarning: "Embedded subset font requires substitution.",
    };

    const { rerender } = render(
      <TextPropertiesPanel
        selectedBlock={sampleBlock}
        onDeselect={vi.fn()}
        capability={subsetCap}
        openStyleTrigger={1}
        onEditText={vi.fn()}
        onDeleteBlock={vi.fn()}
        onMoveBlock={vi.fn()}
        onStyleBlock={vi.fn()}
      />
    );

    expect(screen.getByRole("region", { name: "Text Typography Controls" })).toBeTruthy();
    expect(screen.getByLabelText("Font Family")).toBeTruthy();

    // Double-clicking a subset block (openEditTrigger > 0 when !canEdit && canStyle)
    // should also automatically open font substitution controls
    rerender(
      <TextPropertiesPanel
        selectedBlock={sampleBlock}
        onDeselect={vi.fn()}
        capability={subsetCap}
        openEditTrigger={1}
        openStyleTrigger={0}
        onEditText={vi.fn()}
        onDeleteBlock={vi.fn()}
        onMoveBlock={vi.fn()}
        onStyleBlock={vi.fn()}
      />
    );

    expect(screen.getByRole("region", { name: "Text Typography Controls" })).toBeTruthy();
  });
});

