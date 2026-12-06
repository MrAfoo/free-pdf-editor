import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  SelectableTextOverlay,
  computeViewportTransform,
  buildSelectableLines,
  computeSpanScaleX,
  formatSpanTransform,
} from "@/components/editor/selectable-text-overlay";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";
import { EditorToolbar } from "@/components/editor/toolbar";
import { copyTextToClipboard } from "@/lib/pdf/clipboard";
import { resolveEditorShortcut } from "@/lib/pdf/shortcuts";
import type { ExistingTextEdit, PDFTextBlock } from "@/types/pdf";

const sampleBlock: PDFTextBlock = {
  id: "p0-b0",
  pageIndex: 0,
  pageNumber: 1,
  text: "Hello rotated PDF",
  bounds: { x: 100, y: 197.6, width: 120, height: 12 },
  style: {
    fontName: "Helvetica",
    fontFamily: "Helvetica",
    fontSize: 12,
    color: "#000000",
    ascent: 0.85,
  },
  items: [
    {
      id: "p0-i0",
      itemIndex: 0,
      pageIndex: 0,
      pageNumber: 1,
      text: "Hello rotated PDF",
      fontName: "Helvetica",
      transform: [12, 0, 0, 12, 100, 200],
      width: 120,
      height: 12,
      dir: "ltr",
      hasEOL: true,
      bounds: { x: 100, y: 197.6, width: 120, height: 12 },
      style: {
        fontName: "Helvetica",
        fontFamily: "Helvetica",
        fontSize: 12,
        color: "#000000",
        ascent: 0.85,
      },
    },
  ],
};

describe("P06 — SelectableTextOverlay & Clipboard Copy", () => {
  const originalClipboard = navigator.clipboard;
  const originalExecCommand = (document as unknown as { execCommand?: unknown })
    .execCommand;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
  });

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: originalClipboard,
      configurable: true,
    });
    if (originalExecCommand !== undefined) {
      Object.defineProperty(document, "execCommand", {
        value: originalExecCommand,
        configurable: true,
      });
    } else {
      delete (document as unknown as Record<string, unknown>).execCommand;
    }
    window.getSelection()?.removeAllRanges();
  });

  it("renders nothing when active=false so Select mode stays unobstructed", () => {
    const { container } = render(
      <SelectableTextOverlay
        active={false}
        pageIndex={0}
        dimensions={{ width: 612, height: 792 }}
        rotation={0}
        zoom={1}
        blocks={[sampleBlock]}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it("aligns transparent spans using viewport.transform at 150% zoom and 90 degrees rotation", () => {
    const vt = computeViewportTransform(612, 792, 1.5, 90);
    expect(vt).toEqual([0, 1.5, 1.5, 0, 0, 0]);

    render(
      <SelectableTextOverlay
        active={true}
        pageIndex={0}
        dimensions={{ width: 612, height: 792 }}
        rotation={90}
        zoom={1.5}
        blocks={[sampleBlock]}
        viewportTransform={vt}
      />
    );

    const span = screen.getByTestId("selectable-span-p0-b0") as HTMLSpanElement;
    expect(span.textContent).toBe("Hello rotated PDF");
    expect(span.style.color).toBe("transparent");
    expect(span.style.fontSize).toBe("18px"); // 12pt * 1.5
    expect(span.style.transform).toBe("rotate(90deg)");
    // tx = [0, 18, 18, 0, 300, 150]; ascent = 18 * 0.85 = 15.3
    expect(span.style.left).toBe("315.3px");
    expect(span.style.top).toBe("150px");
  });

  it("applies horizontal scaleX stretching via measureText alongside rotation", () => {
    const fakeCtx = {
      font: "",
      measureText: vi.fn(() => ({ width: 150 })),
    };

    const sx = computeSpanScaleX("Hello rotated PDF", 18, "Helvetica", 180, fakeCtx);
    expect(sx).toBe(1.2); // 120 * 1.5 / 150 = 1.2
    expect(formatSpanTransform(90, sx)).toBe("rotate(90deg) scaleX(1.2)");

    const lines = buildSelectableLines(
      [sampleBlock],
      0,
      { width: 612, height: 792 },
      90,
      1.5,
      [],
      null,
      fakeCtx
    );
    expect(lines[0].spans[0].scaleX).toBe(1.2);
    expect(lines[0].spans[0].angleDeg).toBe(90);
  });

  it("respects deleted and edited textEdits when building selectable spans", () => {
    const secondBlock: PDFTextBlock = {
      ...sampleBlock,
      id: "p0-b1",
      text: "Second line",
      bounds: { x: 100, y: 150, width: 90, height: 12 },
      items: [],
    };
    const edits: ExistingTextEdit[] = [
      {
        id: "e-del",
        blockId: "p0-b0",
        pageIndex: 0,
        originalBlock: sampleBlock,
        currentText: sampleBlock.text,
        deltaX: 0,
        deltaY: 0,
        currentBounds: sampleBlock.bounds,
        updatedAt: 1,
        isDeleted: true,
      },
      {
        id: "e-edit",
        blockId: "p0-b1",
        pageIndex: 0,
        originalBlock: secondBlock,
        currentText: "Updated copyable line",
        deltaX: 10,
        deltaY: 0,
        currentBounds: { ...secondBlock.bounds, x: secondBlock.bounds.x + 10 },
        updatedAt: 2,
        isDeleted: false,
      },
    ];

    const lines = buildSelectableLines(
      [sampleBlock, secondBlock],
      0,
      { width: 612, height: 792 },
      0,
      1,
      edits
    );

    expect(lines).toHaveLength(1);
    expect(lines[0].blockId).toBe("p0-b1");
    expect(lines[0].spans[0].text).toBe("Updated copyable line");
  });

  it("shows floating Copy button on DOM selection and uses mocked navigator.clipboard.writeText", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <SelectableTextOverlay
        active={true}
        pageIndex={0}
        dimensions={{ width: 612, height: 792 }}
        rotation={0}
        zoom={1}
        blocks={[sampleBlock]}
      />
    );

    const span = screen.getByTestId("selectable-span-p0-b0");
    const range = document.createRange();
    range.selectNodeContents(span);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });

    const copyBtn = screen.getByRole("button", { name: "Copy selected text" });
    expect(copyBtn).toBeTruthy();

    await act(async () => {
      fireEvent.click(copyBtn);
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("Hello rotated PDF");
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  it("falls back to textarea + execCommand('copy') when navigator.clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });

    const ok = await copyTextToClipboard("Fallback clipboard text");
    expect(ok).toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("provides Copy line text button in TextPropertiesPanel", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <TextPropertiesPanel
        selectedBlock={sampleBlock}
        onDeselect={vi.fn()}
        activeEdit={{
          id: "edit-1",
          blockId: sampleBlock.id,
          pageIndex: 0,
          originalBlock: sampleBlock,
          currentText: "Edited PDF Line",
          deltaX: 0,
          deltaY: 0,
          currentBounds: sampleBlock.bounds,
          updatedAt: 1,
          isDeleted: false,
        }}
      />
    );

    const copyLineBtn = screen.getByRole("button", { name: /Copy line text/i });
    await act(async () => {
      fireEvent.click(copyLineBtn);
    });

    expect(writeText).toHaveBeenCalledWith("Edited PDF Line");
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  it("exposes Copy Text tool button in EditorToolbar and maps 'c' shortcut to tool-copy", () => {
    const onSelectTool = vi.fn();
    render(
      <EditorToolbar
        activeTool="select"
        onSelectTool={onSelectTool}
        zoom={1}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onFitToWidth={vi.fn()}
        isDocumentLoaded={true}
      />
    );

    const copyToolBtn = screen.getByRole("button", { name: "Copy Text" });
    fireEvent.click(copyToolBtn);
    expect(onSelectTool).toHaveBeenCalledWith("copy");

    expect(
      resolveEditorShortcut({
        key: "c",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: document.body,
      })
    ).toBe("tool-copy");
  });
});
