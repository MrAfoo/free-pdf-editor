import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";
import { ExistingTextEdit, PDFTextBlock } from "@/types/pdf";
import type { EditingCapability } from "@/lib/pdf/editing-engine";

describe("Phase 7.2 — Interactive Text Editing UI Controls", () => {
  const dummyBlock: PDFTextBlock = {
    id: "p0-b0",
    pageIndex: 0,
    pageNumber: 1,
    text: "I am 5 years old.",
    bounds: {
      x: 54,
      y: 700,
      width: 120,
      height: 14,
    },
    style: {
      fontName: "Helvetica",
      fontFamily: "Helvetica",
      fontSize: 14,
      color: "#000000",
    },
    items: [],
  };

  const directCap: EditingCapability = {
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
      byteToUnicode: new Map([[0x41, "A"], [0x20, " "], [0x49, "I"], [0x61, "a"], [0x6d, "m"], [0x36, "6"], [0x2e, "."], [0x79, "y"], [0x65, "e"], [0x72, "r"], [0x73, "s"], [0x6f, "o"], [0x6c, "l"], [0x64, "d"]]),
      unicodeToCode: new Map([["A", 0x41], [" ", 0x20], ["I", 0x49], ["a", 0x61], ["m", 0x6d], ["6", 0x36], [".", 0x2e], ["y", 0x79], ["e", 0x65], ["r", 0x72], ["s", 0x73], ["o", 0x6f], ["l", 0x6c], ["d", 0x64]]),
    },
  };

  it("TextPropertiesPanel enables Edit Text, Delete, Move and keeps Style disabled for Phase 7.3", () => {
    const onEditText = vi.fn();
    const onDeleteBlock = vi.fn();
    const onMoveBlock = vi.fn();

    render(
      <TextPropertiesPanel
        selectedBlock={dummyBlock}
        onDeselect={vi.fn()}
        capability={directCap}
        onEditText={onEditText}
        onDeleteBlock={onDeleteBlock}
        onMoveBlock={onMoveBlock}
      />
    );

    const editBtn = screen.getByRole("button", { name: /Edit Text/i }) as HTMLButtonElement;
    const deleteBtn = screen.getByRole("button", { name: /Delete/i }) as HTMLButtonElement;
    const moveBtn = screen.getByRole("button", { name: /Move/i }) as HTMLButtonElement;
    const styleBtn = screen.getByRole("button", { name: /Style/i }) as HTMLButtonElement;

    expect(editBtn.disabled).toBe(false);
    expect(deleteBtn.disabled).toBe(false);
    expect(moveBtn.disabled).toBe(false);
    expect(styleBtn.disabled).toBe(true);
  });

  it("allows inline text editing, validates unsupported glyphs cleanly, and applies edits", () => {
    const onEditText = vi.fn();

    render(
      <TextPropertiesPanel
        selectedBlock={dummyBlock}
        onDeselect={vi.fn()}
        capability={directCap}
        onEditText={onEditText}
        onDeleteBlock={vi.fn()}
        onMoveBlock={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Edit Text/i }));

    const textarea = screen.getByLabelText("Edit PDF text content") as HTMLTextAreaElement;
    expect(textarea.value).toBe("I am 5 years old.");

    // Test invalid glyph (emoji/unsupported char) rejects cleanly with warning
    fireEvent.change(textarea, { target: { value: "I am 6 🚀" } });
    expect(screen.getByRole("alert").textContent).toMatch(/Cannot encode/i);
    const applyBtn = screen.getByRole("button", { name: /Apply Text/i }) as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);

    // Valid edit applies cleanly
    fireEvent.change(textarea, { target: { value: "I am 6 years old." } });
    expect(applyBtn.disabled).toBe(false);
    fireEvent.click(applyBtn);

    expect(onEditText).toHaveBeenCalledTimes(1);
    expect(onEditText).toHaveBeenCalledWith(dummyBlock, "I am 6 years old.");
  });

  it("supports coordinate move inputs, quick nudge buttons, delete, and revert", () => {
    const onMoveBlock = vi.fn();
    const onDeleteBlock = vi.fn();
    const onRevertBlock = vi.fn();

    const activeEdit: ExistingTextEdit = {
      id: "ed-1",
      blockId: dummyBlock.id,
      pageIndex: 0,
      originalBlock: dummyBlock,
      currentText: "I am 6 years old.",
      currentBounds: dummyBlock.bounds,
      deltaX: 10,
      deltaY: 0,
      isDeleted: false,
      updatedAt: 100,
    };

    render(
      <TextPropertiesPanel
        selectedBlock={dummyBlock}
        onDeselect={vi.fn()}
        activeEdit={activeEdit}
        capability={directCap}
        onEditText={vi.fn()}
        onDeleteBlock={onDeleteBlock}
        onMoveBlock={onMoveBlock}
        onRevertBlock={onRevertBlock}
      />
    );

    expect(screen.getByText("Modified")).toBeDefined();

    // Test Move nudge & explicit coordinate inputs
    fireEvent.click(screen.getByRole("button", { name: /Move/i }));
    fireEvent.click(screen.getByLabelText("Nudge right 5pt"));
    expect(onMoveBlock).toHaveBeenCalledWith(dummyBlock, 5, 0);

    // Test Delete & Revert buttons
    fireEvent.click(screen.getByRole("button", { name: /Revert/i }));
    expect(onRevertBlock).toHaveBeenCalledWith(dummyBlock);

    fireEvent.click(screen.getByRole("button", { name: /Delete/i }));
    expect(onDeleteBlock).toHaveBeenCalledWith(dummyBlock);
  });

  it("TextLayer hides deleted blocks, repositions moved blocks, and supports drag-to-move and Delete key", () => {
    const onSelectBlock = vi.fn();
    const onMoveTextBlock = vi.fn();
    const onDeleteTextBlock = vi.fn();
    const onRequestEditBlock = vi.fn();

    const movedEdit: ExistingTextEdit = {
      id: "e-mv",
      blockId: "p0-b0",
      pageIndex: 0,
      originalBlock: dummyBlock,
      currentText: "I am 6 years old.",
      currentBounds: { ...dummyBlock.bounds, x: 74, y: 680 },
      deltaX: 20,
      deltaY: -20,
      isDeleted: false,
      updatedAt: 1,
    };

    const { rerender } = render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId="p0-b0"
        onSelectBlock={onSelectBlock}
        textEdits={[movedEdit]}
        onMoveTextBlock={onMoveTextBlock}
        onDeleteTextBlock={onDeleteTextBlock}
        onRequestEditBlock={onRequestEditBlock}
      />
    );

    const blockEl = screen.getByTestId("text-block-p0-b0");
    // Original left=54 + deltaX=20 -> 74px
    expect(blockEl.style.left).toBe("74px");

    // Drag block +30px right, +20px down (in PDF coords at rotation 0, zoom 1: dx=+30, dy=-20)
    fireEvent.pointerDown(blockEl, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 120 });
    fireEvent.pointerUp(window, { clientX: 130, clientY: 120 });

    expect(onMoveTextBlock).toHaveBeenCalledWith(dummyBlock, 30, -20);

    // Double-click requests inline edit
    fireEvent.doubleClick(blockEl);
    expect(onRequestEditBlock).toHaveBeenCalledWith(dummyBlock);

    // Pressing Delete triggers onDeleteTextBlock
    fireEvent.keyDown(window, { key: "Delete" });
    expect(onDeleteTextBlock).toHaveBeenCalledWith(dummyBlock);

    // Deleted block is hidden from TextLayer
    rerender(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelectBlock}
        textEdits={[{ ...movedEdit, isDeleted: true }]}
        onMoveTextBlock={onMoveTextBlock}
        onDeleteTextBlock={onDeleteTextBlock}
      />
    );

    expect(screen.queryByTestId("text-block-p0-b0")).toBeNull();
  });
});

