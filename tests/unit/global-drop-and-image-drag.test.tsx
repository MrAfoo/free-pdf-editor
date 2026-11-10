import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import {
  setPendingPdfFile,
  getAndClearPendingPdfFile,
} from "@/lib/pdf/pending-file";
import { GlobalDropOverlay } from "@/components/upload/global-drop-overlay";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { defaultToolSettings } from "@/components/editor/toolbar";
import { ImageAnnotation } from "@/types/pdf";

describe("Pending File Transfer", () => {
  it("stores and clears pending file across routes", () => {
    const file = new File(["dummy pdf content"], "sample.pdf", {
      type: "application/pdf",
    });

    setPendingPdfFile(file);
    const retrieved = getAndClearPendingPdfFile();
    expect(retrieved).toBe(file);

    // Second call should return null (cleared)
    const secondCall = getAndClearPendingPdfFile();
    expect(secondCall).toBeNull();
  });
});

describe("GlobalDropOverlay Component", () => {
  it("stays hidden initially and appears when dragging files over window", () => {
    const onFileDrop = vi.fn();
    render(<GlobalDropOverlay onFileDrop={onFileDrop} />);

    expect(screen.queryByText(/Drop PDF anywhere to open/i)).toBeNull();

    // Trigger dragenter with files
    act(() => {
      const dragEnterEvent = new Event("dragenter", { bubbles: true, cancelable: true });
      Object.defineProperty(dragEnterEvent, "dataTransfer", {
        value: {
          types: ["Files"],
        },
      });
      window.dispatchEvent(dragEnterEvent);
    });

    expect(screen.getByText(/Drop PDF anywhere to open/i)).toBeDefined();

    // Trigger dragleave
    act(() => {
      const dragLeaveEvent = new Event("dragleave", { bubbles: true, cancelable: true });
      window.dispatchEvent(dragLeaveEvent);
    });

    expect(screen.queryByText(/Drop PDF anywhere to open/i)).toBeNull();
  });

  it("handles valid PDF file drop anywhere on window", () => {
    const onFileDrop = vi.fn();
    render(<GlobalDropOverlay onFileDrop={onFileDrop} />);

    // Activate drag
    act(() => {
      const enter = new Event("dragenter", { bubbles: true, cancelable: true });
      Object.defineProperty(enter, "dataTransfer", { value: { types: ["Files"] } });
      window.dispatchEvent(enter);
    });

    const pdfFile = new File(["%PDF-1.4 header"], "test.pdf", {
      type: "application/pdf",
    });

    // Dispatch drop
    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(dropEvent, "dataTransfer", {
        value: {
          files: [pdfFile],
          types: ["Files"],
        },
      });
      window.dispatchEvent(dropEvent);
    });

    expect(onFileDrop).toHaveBeenCalledTimes(1);
    expect(onFileDrop).toHaveBeenCalledWith(pdfFile);
    expect(screen.queryByText(/Drop PDF anywhere to open/i)).toBeNull();
  });

  it("calls onError when dropping invalid non-pdf file", () => {
    const onFileDrop = vi.fn();
    const onError = vi.fn();
    render(<GlobalDropOverlay onFileDrop={onFileDrop} onError={onError} />);

    // Activate drag
    act(() => {
      const enter = new Event("dragenter", { bubbles: true, cancelable: true });
      Object.defineProperty(enter, "dataTransfer", { value: { types: ["Files"] } });
      window.dispatchEvent(enter);
    });

    const exeFile = new File(["binary"], "app.exe", {
      type: "application/x-msdownload",
    });

    act(() => {
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(dropEvent, "dataTransfer", {
        value: {
          files: [exeFile],
          types: ["Files"],
        },
      });
      window.dispatchEvent(dropEvent);
    });

    expect(onFileDrop).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalled();
  });
});

describe("Image Annotation Drag UX", () => {
  const dummyImage: ImageAnnotation = {
    id: "img-1",
    type: "image",
    pageIndex: 0,
    x: 50,
    y: 50,
    width: 200,
    height: 150,
    imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    originalWidth: 200,
    originalHeight: 150,
    aspectRatio: 200 / 150,
    createdAt: 1000,
  };

  it("renders image overlay with pointer-events-none and draggable=false on img element", () => {
    const onSelect = vi.fn();
    const onUpdate = vi.fn();

    render(
      <AnnotationLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1.0}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[dummyImage]}
        selectedAnnotationId="img-1"
        onSelectAnnotation={onSelect}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={onUpdate}
        onDeleteAnnotation={vi.fn()}
      />
    );

    const imgElement = screen.getByAltText("Overlay Image") as HTMLImageElement;
    expect(imgElement).toBeDefined();

    // Verify draggable is false and pointer-events-none is applied to img
    expect(imgElement.getAttribute("draggable")).toBe("false");
    expect(imgElement.className).toContain("pointer-events-none");

    // Verify parent container has cursor-move and handles pointer events
    const parentContainer = imgElement.closest(".group");
    expect(parentContainer).not.toBeNull();
    expect(parentContainer?.className).toContain("cursor-move");
  });
});

