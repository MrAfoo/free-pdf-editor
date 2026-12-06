import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ImageLayer } from "@/components/editor/image-layer";
import { ImagePropertiesPanel } from "@/components/editor/image-properties-panel";
import { ExistingImageEdit, PDFImageItem } from "@/types/pdf";

const sampleImage: PDFImageItem = {
  id: "p0-img0",
  pageIndex: 0,
  pageNumber: 1,
  imageKey: "Im1",
  occurrenceIndex: 0,
  isInlineImage: false,
  isImageMask: false,
  naturalWidth: 400,
  naturalHeight: 200,
  aspectRatio: 2,
  bounds: { x: 100, y: 500, width: 200, height: 100 },
  ctm: [200, 0, 0, 100, 100, 500],
  streamPath: [],
};

describe("ImageLayer & ImagePropertiesPanel Interactive Controls", () => {
  it("prevents accidental drag when unselected, selects on click, and triggers floating Replace & Delete", () => {
    const onSelectImage = vi.fn();
    const onMoveOrResize = vi.fn();
    const onRequestReplace = vi.fn();
    const onDeleteImage = vi.fn();

    const { rerender } = render(
      <ImageLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        images={[sampleImage]}
        selectedImageId={null}
        onSelectImage={onSelectImage}
        onMoveOrResizeImage={onMoveOrResize}
        onRequestReplaceImage={onRequestReplace}
        onDeleteImage={onDeleteImage}
      />
    );

    const imgEl = screen.getByTestId("pdf-image-p0-img0");

    // Dragging an unselected image must NOT move it
    fireEvent.pointerDown(imgEl, { button: 0, clientX: 120, clientY: 200 });
    fireEvent.pointerMove(window, { clientX: 180, clientY: 240 });
    fireEvent.pointerUp(window, { clientX: 180, clientY: 240 });
    expect(onMoveOrResize).not.toHaveBeenCalled();

    fireEvent.click(imgEl);
    expect(onSelectImage).toHaveBeenCalledWith(sampleImage);

    // Rerender as selected
    rerender(
      <ImageLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        images={[sampleImage]}
        selectedImageId="p0-img0"
        onSelectImage={onSelectImage}
        onMoveOrResizeImage={onMoveOrResize}
        onRequestReplaceImage={onRequestReplace}
        onDeleteImage={onDeleteImage}
      />
    );

    const replaceBtn = screen.getByLabelText("Replace selected PDF image");
    fireEvent.pointerDown(replaceBtn, { button: 0 });
    fireEvent.click(replaceBtn);
    expect(onRequestReplace).toHaveBeenCalledWith(sampleImage);

    const deleteBtn = screen.getByLabelText("Delete selected PDF image");
    fireEvent.pointerDown(deleteBtn, { button: 0 });
    fireEvent.click(deleteBtn);
    expect(onDeleteImage).toHaveBeenCalledWith(sampleImage);
  });

  it("resizes proportionally from bottom-right corner handle and moves when selected", () => {
    const onMoveOrResize = vi.fn();

    render(
      <ImageLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="select"
        images={[sampleImage]}
        selectedImageId="p0-img0"
        onSelectImage={vi.fn()}
        onMoveOrResizeImage={onMoveOrResize}
      />
    );

    // Move right by +40, down by +20 (PDF y -20)
    const imgEl = screen.getByTestId("pdf-image-p0-img0");
    fireEvent.pointerDown(imgEl, { button: 0, clientX: 150, clientY: 220 });
    fireEvent.pointerMove(window, { clientX: 190, clientY: 240 });
    fireEvent.pointerUp(window, { clientX: 190, clientY: 240 });

    expect(onMoveOrResize).toHaveBeenCalledTimes(1);
    expect(onMoveOrResize.mock.calls[0][1].x).toBeCloseTo(140, 1);
    expect(onMoveOrResize.mock.calls[0][1].y).toBeCloseTo(480, 1);

    // Proportional resize from bottom-right corner (+60px width -> +30px height on 2:1 box)
    const seHandle = screen.getByLabelText("Resize bottom-right corner");
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 300, clientY: 292 });
    fireEvent.pointerMove(window, { clientX: 360, clientY: 340 });
    fireEvent.pointerUp(window, { clientX: 360, clientY: 340 });

    expect(onMoveOrResize).toHaveBeenCalledTimes(2);
    const resized = onMoveOrResize.mock.calls[1][1];
    expect(resized.width).toBeCloseTo(260, 1);
    expect(resized.height).toBeCloseTo(130, 1);
  });

  it("ImagePropertiesPanel keeps aspect ratio synced and wires Replace, Delete, Revert, and Apply", () => {
    const onMoveOrResize = vi.fn();
    const onRequestReplace = vi.fn();
    const onDelete = vi.fn();
    const onRevert = vi.fn();

    const activeEdit: ExistingImageEdit = {
      id: "ie-1",
      imageId: sampleImage.id,
      pageIndex: 0,
      originalImage: sampleImage,
      currentBounds: { x: 120, y: 480, width: 200, height: 100 },
      isDeleted: false,
      lockAspectRatio: true,
      updatedAt: Date.now(),
    };

    render(
      <ImagePropertiesPanel
        selectedImage={sampleImage}
        onDeselect={vi.fn()}
        activeEdit={activeEdit}
        onMoveOrResize={onMoveOrResize}
        onToggleAspectLock={vi.fn()}
        onRequestReplace={onRequestReplace}
        onDelete={onDelete}
        onRevert={onRevert}
      />
    );

    expect(screen.getByText("/Im1")).toBeTruthy();
    expect(screen.getByText("400 × 200px")).toBeTruthy();

    const wInput = screen.getByLabelText("Width (pt)") as HTMLInputElement;
    const hInput = screen.getByLabelText("Height (pt)") as HTMLInputElement;

    fireEvent.change(wInput, { target: { value: "300" } });
    expect(hInput.value).toBe("150");

    fireEvent.click(screen.getByRole("button", { name: /Apply/i }));
    expect(onMoveOrResize).toHaveBeenCalledWith(sampleImage, {
      x: 120,
      y: 480,
      width: 300,
      height: 150,
    });

    fireEvent.click(screen.getByRole("button", { name: /Replace Image/i }));
    expect(onRequestReplace).toHaveBeenCalledWith(sampleImage);

    fireEvent.click(screen.getByRole("button", { name: /Delete/i }));
    expect(onDelete).toHaveBeenCalledWith(sampleImage);

    fireEvent.click(screen.getByRole("button", { name: /Revert/i }));
    expect(onRevert).toHaveBeenCalledWith(sampleImage);
  });
});
