import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TextLayer } from "@/components/editor/text-layer";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";
import { PDFTextBlock } from "@/types/pdf";

describe("Phase 7.1 — TextLayer Component", () => {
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

  it("renders selectable block over canvas at accurate screen position", () => {
    const onSelect = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelect}
      />
    );

    const blockElement = screen.getByTestId("text-block-p0-b0");
    expect(blockElement).toBeDefined();

    // At 1.0 zoom, 0 rotation:
    // screenRect.x = 54px
    // screenRect.y = 792 - (700 + 14) = 78px
    // screenRect.width = 120px, height = 14px
    expect(blockElement.style.left).toBe("54px");
    expect(blockElement.style.top).toBe("78px");
    expect(blockElement.style.width).toBe("120px");
    expect(blockElement.style.height).toBe("14px");
  });

  it("synchronizes positions accurately with zoom scale (200%)", () => {
    const onSelect = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={2.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelect}
      />
    );

    const blockElement = screen.getByTestId("text-block-p0-b0");
    // At 2.0 zoom:
    // screenRect.x = 54 * 2 = 108px
    // screenRect.width = 120 * 2 = 240px
    // screenRect.height = 14 * 2 = 28px
    expect(blockElement.style.left).toBe("108px");
    expect(blockElement.style.width).toBe("240px");
    expect(blockElement.style.height).toBe("28px");
  });

  it("handles page rotation (90 degrees)", () => {
    const onSelect = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={90}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelect}
      />
    );

    const blockElement = screen.getByTestId("text-block-p0-b0");
    expect(blockElement).toBeDefined();
    // At 90 deg rotation, dimensions are swapped
    expect(blockElement.style.width).toBe("14px");
    expect(blockElement.style.height).toBe("120px");
  });

  it("handles click to select and click again to deselect", () => {
    const onSelect = vi.fn();

    const { rerender } = render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelect}
      />
    );

    const blockElement = screen.getByTestId("text-block-p0-b0");
    fireEvent.click(blockElement);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(dummyBlock);

    // Rerender as selected
    rerender(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId="p0-b0"
        onSelectBlock={onSelect}
      />
    );

    // Clicking again should toggle/deselect
    fireEvent.click(blockElement);
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("deselects when pressing Escape key", () => {
    const onSelect = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        blocks={[dummyBlock]}
        selectedBlockId="p0-b0"
        onSelectBlock={onSelect}
      />
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("disables pointer events when active tool is not select (e.g. draw or hand)", () => {
    const onSelect = vi.fn();

    render(
      <TextLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="draw"
        blocks={[dummyBlock]}
        selectedBlockId={null}
        onSelectBlock={onSelect}
      />
    );

    const blockElement = screen.getByTestId("text-block-p0-b0");
    expect(blockElement.style.pointerEvents).toBe("none");

    fireEvent.click(blockElement);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("Phase 7.1 — TextPropertiesPanel Component", () => {
  const dummyBlock: PDFTextBlock = {
    id: "p0-b0",
    pageIndex: 0,
    pageNumber: 1,
    text: "I am 5 years old.",
    bounds: {
      x: 54.2,
      y: 700.1,
      width: 120.4,
      height: 14.0,
    },
    style: {
      fontName: "Helvetica-Bold",
      fontFamily: "Helvetica",
      fontSize: 14,
      color: "#000000",
      isBold: true,
    },
    items: [
      {
        id: "i1",
        itemIndex: 0,
        pageIndex: 0,
        pageNumber: 1,
        text: "I am 5 years old.",
        fontName: "Helvetica-Bold",
        transform: [14, 0, 0, 14, 54.2, 700.1],
        width: 120.4,
        height: 14,
        dir: "ltr",
        hasEOL: false,
        bounds: { x: 54.2, y: 697.3, width: 120.4, height: 14 },
        style: {
          fontName: "Helvetica-Bold",
          fontFamily: "Helvetica",
          fontSize: 14,
          isBold: true,
        },
      },
    ],
  };

  it("displays text content, detected font family, font size, and coordinates", () => {
    const onDeselect = vi.fn();

    render(
      <TextPropertiesPanel
        selectedBlock={dummyBlock}
        onDeselect={onDeselect}
      />
    );

    expect(screen.getByText("I am 5 years old.")).toBeDefined();
    expect(screen.getByText(/Helvetica Bold/i)).toBeDefined();
    expect(screen.getByText("14 pt")).toBeDefined();
    expect(screen.getByText(/X: 54 • Y: 700/i)).toBeDefined();
    expect(screen.getByText(/120 × 14 pt/i)).toBeDefined();

    // Verify deselect button works
    const closeBtn = screen.getByLabelText("Close text properties");
    fireEvent.click(closeBtn);
    expect(onDeselect).toHaveBeenCalledTimes(1);
  });

  it("renders disabled action buttons indicating Phase 7.2 and 7.3 upcoming capabilities", () => {
    render(
      <TextPropertiesPanel
        selectedBlock={dummyBlock}
        onDeselect={vi.fn()}
      />
    );

    const editBtn = screen.getByRole("button", { name: /Edit Text/i }) as HTMLButtonElement;
    const deleteBtn = screen.getByRole("button", { name: /Delete/i }) as HTMLButtonElement;
    const moveBtn = screen.getByRole("button", { name: /Move/i }) as HTMLButtonElement;
    const styleBtn = screen.getByRole("button", { name: /Style/i }) as HTMLButtonElement;

    expect(editBtn.disabled).toBe(true);
    expect(deleteBtn.disabled).toBe(true);
    expect(moveBtn.disabled).toBe(true);
    expect(styleBtn.disabled).toBe(true);
  });
});

