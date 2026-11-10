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
    expect(screen.getByText("Updated Overlay Text")).toBeTruthy();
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
    expect(screen.getByText("Updated Overlay Text")).toBeTruthy();

    // Reopen editor again, change text, then click empty canvas to save & close without stacking
    const editBtn2 = screen.getByLabelText("Edit text content");
    fireEvent.pointerDown(editBtn2, { button: 0 });
    fireEvent.click(editBtn2);

    const textarea2 = screen.getByLabelText("Edit text overlay") as HTMLTextAreaElement;
    fireEvent.change(textarea2, { target: { value: "Saved On Outside Click" } });
    fireEvent.pointerDown(layer, { button: 0, clientX: 300, clientY: 300 });

    expect(screen.queryByLabelText("Edit text overlay")).toBeNull();
    expect(screen.getByText("Saved On Outside Click")).toBeTruthy();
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

