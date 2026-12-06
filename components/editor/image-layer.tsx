"use client";

import * as React from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import {
  computeResizedScreenRect,
  CoordinateTransformOptions,
  pdfRectToScreenRect,
  ResizeCornerMode,
  screenRectToPdfRect,
} from "@/lib/pdf/annotations";
import {
  EditorTool,
  ExistingImageEdit,
  PageDimensions,
  PageRotation,
  PageSourceType,
  PDFImageBounds,
  PDFImageItem,
} from "@/types/pdf";
import { matchesPageKey } from "@/lib/pdf/page-operations";

export interface ImageLayerProps {
  pageUid?: string;
  pageSourceType?: PageSourceType;
  pageIndex: number;
  rotation: PageRotation;
  dimensions: PageDimensions;
  zoom: number;
  activeTool: EditorTool;
  images: PDFImageItem[];
  imageEdits?: ExistingImageEdit[];
  selectedImageId: string | null;
  onSelectImage: (image: PDFImageItem | null) => void;
  onMoveOrResizeImage?: (image: PDFImageItem, nextBounds: PDFImageBounds) => void;
  onRequestReplaceImage?: (image: PDFImageItem) => void;
  onDeleteImage?: (image: PDFImageItem) => void;
}

type DragHandleMode = "move" | ResizeCornerMode;

interface ImageDragSession {
  image: PDFImageItem;
  mode: DragHandleMode;
  startClientX: number;
  startClientY: number;
  startScreenRect: { x: number; y: number; width: number; height: number };
  lockAspectRatio: boolean;
  hasMoved: boolean;
}

/**
 * Interactive overlay for existing embedded PDF images: hover highlight, click
 * selection, drag-to-move, proportional/free corner resizing, replacement, and deletion.
 */
export function ImageLayer({
  pageUid,
  pageSourceType,
  pageIndex,
  rotation,
  dimensions,
  zoom,
  activeTool,
  images,
  imageEdits = [],
  selectedImageId,
  onSelectImage,
  onMoveOrResizeImage,
  onRequestReplaceImage,
  onDeleteImage,
}: ImageLayerProps) {
  const dragSessionRef = React.useRef<ImageDragSession | null>(null);
  const suppressNextClickRef = React.useRef<boolean>(false);
  const [draggingImageId, setDraggingImageId] = React.useState<string | null>(null);
  const [livePreviewRect, setLivePreviewRect] = React.useState<{
    imageId: string;
    rect: { x: number; y: number; width: number; height: number };
  } | null>(null);

  const transformOpts: CoordinateTransformOptions = React.useMemo(
    () => ({
      width: dimensions.width,
      height: dimensions.height,
      zoom,
      rotation,
    }),
    [dimensions.width, dimensions.height, zoom, rotation]
  );

  const editsByImageId = React.useMemo(() => {
    const map = new Map<string, ExistingImageEdit>();
    for (const edit of imageEdits) {
      if (
        matchesPageKey(edit, {
          uid: pageUid,
          pageIndex,
          sourceType: pageSourceType,
        })
      ) {
        map.set(edit.imageId, edit);
      }
    }
    return map;
  }, [imageEdits, pageUid, pageIndex, pageSourceType]);

  // Keyboard shortcuts for selected existing image: Esc deselect, Del/Backspace delete
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedImageId) return;

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === "Escape") {
        onSelectImage(null);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        onDeleteImage
      ) {
        const activeImg = images.find((img) => img.id === selectedImageId);
        if (!activeImg) return;
        e.preventDefault();
        onDeleteImage(activeImg);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedImageId, images, onSelectImage, onDeleteImage]);

  // Global drag/resize lifecycle
  React.useEffect(() => {
    const handleWindowMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = ev.clientX - session.startClientX;
      const dy = ev.clientY - session.startClientY;

      if (!session.hasMoved && Math.hypot(dx, dy) < 3) {
        return;
      }
      session.hasMoved = true;

      const lockAspect = ev.shiftKey
        ? !session.lockAspectRatio
        : session.lockAspectRatio;

      const nextScreenRect =
        session.mode === "move"
          ? {
              x: session.startScreenRect.x + dx,
              y: session.startScreenRect.y + dy,
              width: session.startScreenRect.width,
              height: session.startScreenRect.height,
            }
          : computeResizedScreenRect(
              session.mode,
              session.startScreenRect,
              dx,
              dy,
              lockAspect
            );

      setLivePreviewRect({
        imageId: session.image.id,
        rect: nextScreenRect,
      });
    };

    const handleWindowUp = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = ev.clientX - session.startClientX;
      const dy = ev.clientY - session.startClientY;
      const didMove = session.hasMoved;
      dragSessionRef.current = null;
      setDraggingImageId(null);
      setLivePreviewRect(null);

      if (didMove && onMoveOrResizeImage) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);

        const lockAspect = ev.shiftKey
          ? !session.lockAspectRatio
          : session.lockAspectRatio;

        const finalScreenRect =
          session.mode === "move"
            ? {
                x: session.startScreenRect.x + dx,
                y: session.startScreenRect.y + dy,
                width: session.startScreenRect.width,
                height: session.startScreenRect.height,
              }
            : computeResizedScreenRect(
                session.mode,
                session.startScreenRect,
                dx,
                dy,
                lockAspect
              );

        const pdfRect = screenRectToPdfRect(finalScreenRect, transformOpts);
        const clampedPdfBounds: PDFImageBounds = {
          x: pdfRect.x,
          y: pdfRect.y,
          width: Math.max(8, pdfRect.width),
          height: Math.max(8, pdfRect.height),
        };
        onMoveOrResizeImage(session.image, clampedPdfBounds);
      }
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", handleWindowUp);

    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", handleWindowUp);
    };
  }, [onMoveOrResizeImage, transformOpts]);

  const isSelectMode = activeTool === "select";

  if (images.length === 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label={`Existing Image Layer Page ${pageIndex + 1}`}
      className="absolute inset-0 overflow-hidden pointer-events-none select-none"
    >
      {images.map((img) => {
        const edit = editsByImageId.get(img.id);
        if (edit?.isDeleted) {
          return null;
        }

        const effectiveBounds = edit ? edit.currentBounds : img.bounds;
        const baseScreenRect = pdfRectToScreenRect(
          effectiveBounds,
          transformOpts
        );

        if (baseScreenRect.width <= 0 || baseScreenRect.height <= 0) {
          return null;
        }

        const isSelected = selectedImageId === img.id;
        const screenRect =
          livePreviewRect?.imageId === img.id
            ? livePreviewRect.rect
            : baseScreenRect;

        const isReplaced = Boolean(edit?.replacementDataUrl);
        const isResizedOrMoved = Boolean(
          edit &&
            !edit.isDeleted &&
            (Math.abs(edit.currentBounds.x - img.bounds.x) > 0.1 ||
              Math.abs(edit.currentBounds.y - img.bounds.y) > 0.1 ||
              Math.abs(edit.currentBounds.width - img.bounds.width) > 0.1 ||
              Math.abs(edit.currentBounds.height - img.bounds.height) > 0.1)
        );
        const isModified = isReplaced || isResizedOrMoved;

        const startDragSession = (
          e: React.PointerEvent,
          mode: DragHandleMode
        ) => {
          if (!isSelectMode || !isSelected || e.button !== 0) return;
          if (!onMoveOrResizeImage) return;
          e.stopPropagation();
          dragSessionRef.current = {
            image: img,
            mode,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startScreenRect: { ...baseScreenRect },
            lockAspectRatio: edit?.lockAspectRatio ?? true,
            hasMoved: false,
          };
          setDraggingImageId(img.id);
        };

        const corners: Array<{
          mode: Exclude<DragHandleMode, "move">;
          posClass: string;
          cursorClass: string;
          label: string;
        }> = [
          {
            mode: "nw",
            posClass: "-top-1.5 -left-1.5",
            cursorClass: "cursor-nwse-resize",
            label: "Resize top-left corner",
          },
          {
            mode: "ne",
            posClass: "-top-1.5 -right-1.5",
            cursorClass: "cursor-nesw-resize",
            label: "Resize top-right corner",
          },
          {
            mode: "sw",
            posClass: "-bottom-1.5 -left-1.5",
            cursorClass: "cursor-nesw-resize",
            label: "Resize bottom-left corner",
          },
          {
            mode: "se",
            posClass: "-bottom-1.5 -right-1.5",
            cursorClass: "cursor-nwse-resize",
            label: "Resize bottom-right corner",
          },
        ];

        return (
          <div
            key={img.id}
            data-testid={`pdf-image-${img.id}`}
            role="button"
            tabIndex={isSelectMode ? 0 : -1}
            aria-label={`Select embedded image ${img.imageKey}`}
            aria-pressed={isSelected}
            onPointerDown={(e) => {
              const targetEl = e.target as HTMLElement | null;
              if (targetEl?.closest("button, [data-resize-handle='true']")) {
                return;
              }
              startDragSession(e, "move");
            }}
            onClick={(e) => {
              if (!isSelectMode) return;
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                return;
              }
              e.stopPropagation();
              onSelectImage(isSelected ? null : img);
            }}
            onDoubleClick={(e) => {
              if (!isSelectMode) return;
              e.stopPropagation();
              onSelectImage(img);
              onRequestReplaceImage?.(img);
            }}
            onKeyDown={(e) => {
              if (!isSelectMode || e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onSelectImage(isSelected ? null : img);
              }
            }}
            style={{
              left: `${screenRect.x}px`,
              top: `${screenRect.y}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
              pointerEvents: isSelectMode ? "auto" : "none",
              touchAction: draggingImageId === img.id ? "none" : undefined,
            }}
            title={
              isSelectMode
                ? isSelected
                  ? `Image ${img.imageKey} (${img.naturalWidth}×${img.naturalHeight}px) — drag to move, drag corners to resize, or double-click to replace`
                  : `Click to select embedded PDF image (${img.naturalWidth}×${img.naturalHeight}px)`
                : undefined
            }
            className={`absolute group transition-colors duration-100 ${
              isSelectMode
                ? isSelected
                  ? "cursor-move"
                  : "cursor-pointer"
                : "pointer-events-none"
            } ${
              isSelected
                ? "border-2 border-violet-600 bg-violet-500/10 shadow-sm ring-2 ring-violet-400/40 rounded-xs z-20"
                : isModified
                ? "border border-emerald-500/70 bg-emerald-500/5 hover:border-violet-500 hover:bg-violet-500/10 rounded-xs z-[5]"
                : "border border-transparent hover:border-violet-400/80 hover:bg-violet-500/10 rounded-xs z-[5]"
            }`}
          >
            {/* Interactive Corner Resize Handles & Floating Toolbar when Selected */}
            {isSelected && (
              <>
                {corners.map((corner) => (
                  <span
                    key={corner.mode}
                    data-resize-handle="true"
                    role="slider"
                    aria-label={corner.label}
                    aria-valuemin={8}
                    aria-valuemax={2000}
                    aria-valuenow={Math.round(effectiveBounds.width)}
                    aria-valuetext={`${Math.round(effectiveBounds.width)} by ${Math.round(effectiveBounds.height)} points`}
                    tabIndex={0}
                    onPointerDown={(e) => startDragSession(e, corner.mode)}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      touchAction: draggingImageId === img.id ? "none" : undefined,
                    }}
                    className={`absolute ${corner.posClass} ${corner.cursorClass} w-3 h-3 bg-violet-600 hover:bg-violet-700 rounded-full border-2 border-white shadow-sm z-30`}
                  />
                ))}

                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className={`absolute left-0 ${
                    screenRect.y < 36 ? "top-full mt-1.5" : "-top-8"
                  } z-30 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-violet-600 text-white text-[10px] font-medium shadow-md whitespace-nowrap pointer-events-auto`}
                >
                  <span>
                    Img: {Math.round(effectiveBounds.width)}×
                    {Math.round(effectiveBounds.height)}pt
                  </span>
                  {isModified && (
                    <span className="px-1 rounded-xs bg-emerald-500 text-[9px] font-semibold">
                      {isReplaced ? "Replaced" : "Edited"}
                    </span>
                  )}
                  {onRequestReplaceImage && (
                    <button
                      type="button"
                      aria-label="Replace selected PDF image"
                      title="Replace with another PNG/JPG/WebP image"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestReplaceImage(img);
                      }}
                      className="ml-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-violet-700 hover:bg-violet-800 text-white transition-colors"
                    >
                      <ImagePlus className="w-2.5 h-2.5" />
                      <span>Replace</span>
                    </button>
                  )}
                  {onDeleteImage && (
                    <button
                      type="button"
                      aria-label="Delete selected PDF image"
                      title="Delete embedded image (Del)"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteImage(img);
                      }}
                      className="inline-flex items-center justify-center p-0.5 rounded-sm bg-red-600/90 hover:bg-red-700 text-white transition-colors"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
