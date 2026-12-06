"use client";

import * as React from "react";
import { Trash2, Move, RotateCw, Type, Check, X } from "lucide-react";
import {
  Annotation,
  EditorTool,
  PageDimensions,
  PageRotation,
  PageSourceType,
  Point,
  TextAnnotation,
  DrawingAnnotation,
  HighlightAnnotation,
  ToolSettings,
} from "@/types/pdf";
import { matchesPageKey } from "@/lib/pdf/page-operations";
import {
  screenToPdfCoordinates,
  pdfToScreenCoordinates,
  screenRectToPdfRect,
  pdfRectToScreenRect,
  computeResizedScreenRect,
  generateAnnotationId,
  getAnnotationTimestamp,
  normalizeImageRotation,
  rotateOffset,
  Rect,
  ResizeCornerMode,
} from "@/lib/pdf/annotations";
import { layoutTextBox, textBoxCssFonts } from "@/lib/pdf/text-box-layout";

type AnnotationDragMode = "move" | ResizeCornerMode;

interface AnnotationDragSession {
  annot: Annotation;
  mode: AnnotationDragMode;
  startClientX: number;
  startClientY: number;
  startScreenRect: Rect;
  lockAspectRatio: boolean;
  hasMoved: boolean;
}

const RESIZE_CORNERS: {
  mode: ResizeCornerMode;
  label: string;
  posClass: string;
  cursorClass: string;
}[] = [
  {
    mode: "nw",
    label: "Resize top-left corner",
    posClass: "-top-1.5 -left-1.5",
    cursorClass: "cursor-nwse-resize",
  },
  {
    mode: "ne",
    label: "Resize top-right corner",
    posClass: "-top-1.5 -right-1.5",
    cursorClass: "cursor-nesw-resize",
  },
  {
    mode: "sw",
    label: "Resize bottom-left corner",
    posClass: "-bottom-1.5 -left-1.5",
    cursorClass: "cursor-nesw-resize",
  },
  {
    mode: "se",
    label: "Resize bottom-right corner",
    posClass: "-bottom-1.5 -right-1.5",
    cursorClass: "cursor-nwse-resize",
  },
];

export interface AnnotationLayerProps {
  pageUid?: string;
  pageSourceType?: PageSourceType;
  pageIndex: number;
  rotation: PageRotation;
  dimensions: PageDimensions;
  zoom: number;
  activeTool: EditorTool;
  toolSettings: ToolSettings;
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (annotation: Annotation) => void;
  onUpdateAnnotation: (annotation: Annotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onImagePickerTrigger?: () => void;
  imageInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function AnnotationLayer({
  pageUid,
  pageSourceType,
  pageIndex,
  rotation,
  dimensions,
  zoom,
  activeTool,
  toolSettings,
  annotations,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  imageInputRef,
}: AnnotationLayerProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  // Drawing state
  const [isDrawing, setIsDrawing] = React.useState(false);
  const [currentStroke, setCurrentStroke] = React.useState<Point[]>([]);

  // Highlight drawing state
  const [isHighlighting, setIsHighlighting] = React.useState(false);
  const [highlightStart, setHighlightStart] = React.useState<Point | null>(null);
  const [highlightCurrent, setHighlightCurrent] = React.useState<Point | null>(null);

  // Drag-to-move and corner resize state (handled on window without setPointerCapture)
  const [dragSession, setDragSession] =
    React.useState<AnnotationDragSession | null>(null);
  const [previewScreenRect, setPreviewScreenRect] = React.useState<{
    id: string;
    rect: Rect;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Text inline editing state
  const [editingTextId, setEditingTextId] = React.useState<string | null>(null);
  const [editingTextValue, setEditingTextValue] = React.useState<string>("");

  const transformOpts = React.useMemo(
    () => ({
      pdfWidth: dimensions.width,
      pdfHeight: dimensions.height,
      rotation,
      zoom,
    }),
    [dimensions.width, dimensions.height, rotation, zoom]
  );

  // Filter annotations for current page instance (keyed by uid when present)
  const pageAnnotations = React.useMemo(
    () =>
      annotations.filter((a) =>
        matchesPageKey(a, { uid: pageUid, pageIndex, sourceType: pageSourceType })
      ),
    [annotations, pageUid, pageIndex, pageSourceType]
  );

  // Delete key listener for selected annotation
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedAnnotationId) return;

      // Do not delete if currently editing inside an input or textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        onDeleteAnnotation(selectedAnnotationId);
        onSelectAnnotation(null);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onSelectAnnotation(null);
        setEditingTextId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedAnnotationId, onDeleteAnnotation, onSelectAnnotation]);

  /**
   * Translates pointer event client coordinates to local layer coordinates.
   */
  const getLocalPoint = (e: React.PointerEvent): Point => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  /**
   * Handle Pointer Down on Annotation Layer
   */
  const handlePointerDown = (e: React.PointerEvent) => {
    // Left mouse button / touch only
    if (e.button !== 0) return;

    const screenPt = getLocalPoint(e);

    if (activeTool === "select") {
      // If clicking background, deselect
      if (e.target === containerRef.current) {
        onSelectAnnotation(null);
        setEditingTextId(null);
      }
    } else if (activeTool === "text") {
      // Never spawn another box if user clicked inside an active editor, annotation, or button
      if (e.target !== containerRef.current) {
        return;
      }

      // If an overlay is already being edited, clicking outside saves and closes it cleanly
      if (editingTextId) {
        const currentAnnot = annotations.find((a) => a.id === editingTextId);
        if (currentAnnot && currentAnnot.type === "text") {
          onUpdateAnnotation({
            ...currentAnnot,
            text: editingTextValue,
          });
        }
        setEditingTextId(null);
        onSelectAnnotation(null);
        return;
      }

      // Place a new text annotation at click location
      const pdfPt = screenToPdfCoordinates(screenPt, transformOpts);
      const fontSize = toolSettings.fontSize || 16;
      const initialWidth = Math.max(140, fontSize * 9);
      const initialHeight = fontSize * 1.5;

      const newText: TextAnnotation = {
        id: generateAnnotationId("text"),
        type: "text",
        pageUid,
        pageIndex,
        x: pdfPt.x,
        y: pdfPt.y - initialHeight,
        width: initialWidth,
        height: initialHeight,
        text: "New Text Overlay",
        fontSize,
        color: toolSettings.textColor || "#000000",
        fontFamily: toolSettings.fontFamily || "Helvetica",
        createdAt: getAnnotationTimestamp(),
      };

      onAddAnnotation(newText);
      onSelectAnnotation(newText.id);
      setEditingTextId(newText.id);
      setEditingTextValue("New Text Overlay");
    } else if (activeTool === "image") {
      // Trigger file picker if available
      imageInputRef?.current?.click();
    } else if (activeTool === "draw") {
      // Start freehand pen stroke
      containerRef.current?.setPointerCapture?.(e.pointerId);
      setIsDrawing(true);
      setCurrentStroke([screenPt]);
    } else if (activeTool === "highlight") {
      // Start drawing highlight box
      containerRef.current?.setPointerCapture?.(e.pointerId);
      setIsHighlighting(true);
      setHighlightStart(screenPt);
      setHighlightCurrent(screenPt);
    }
  };

  /**
   * Handle Pointer Move on Annotation Layer
   */
  const handlePointerMove = (e: React.PointerEvent) => {
    const screenPt = getLocalPoint(e);

    // Freehand drawing in progress
    if (isDrawing && activeTool === "draw") {
      setCurrentStroke((prev) => [...prev, screenPt]);
      return;
    }

    // Highlight drawing in progress
    if (isHighlighting && activeTool === "highlight") {
      setHighlightCurrent(screenPt);
      return;
    }
  };

  /**
   * Handle Pointer Up on Annotation Layer
   */
  const handlePointerUp = (e: React.PointerEvent) => {
    // Finalize freehand pen stroke
    if (isDrawing && activeTool === "draw") {
      if (containerRef.current?.hasPointerCapture?.(e.pointerId)) {
        containerRef.current.releasePointerCapture?.(e.pointerId);
      }
      setIsDrawing(false);

      if (currentStroke.length > 0) {
        // Convert screen points to PDF coordinate points
        const pdfPoints = currentStroke.map((p) =>
          screenToPdfCoordinates(p, transformOpts)
        );

        const xs = pdfPoints.map((p) => p.x);
        const ys = pdfPoints.map((p) => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);

        const newDraw: DrawingAnnotation = {
          id: generateAnnotationId("draw"),
          type: "draw",
          pageUid,
          pageIndex,
          x: minX,
          y: minY,
          width: Math.max(maxX - minX, 10),
          height: Math.max(maxY - minY, 10),
          points: pdfPoints,
          strokeColor: toolSettings.strokeColor || "#000000",
          strokeWidth: toolSettings.strokeWidth || 2,
          createdAt: getAnnotationTimestamp(),
        };

        onAddAnnotation(newDraw);
      }
      setCurrentStroke([]);
      return;
    }

    // Finalize highlight rectangle
    if (isHighlighting && activeTool === "highlight") {
      if (containerRef.current?.hasPointerCapture?.(e.pointerId)) {
        containerRef.current.releasePointerCapture?.(e.pointerId);
      }
      setIsHighlighting(false);

      if (highlightStart && highlightCurrent) {
        const x = Math.min(highlightStart.x, highlightCurrent.x);
        const y = Math.min(highlightStart.y, highlightCurrent.y);
        const width = Math.abs(highlightCurrent.x - highlightStart.x);
        const height = Math.abs(highlightCurrent.y - highlightStart.y);

        // Require minimal gesture to avoid accidental clicks
        if (width > 6 && height > 6) {
          const pdfRect = screenRectToPdfRect(
            { x, y, width, height },
            transformOpts
          );

          const newHighlight: HighlightAnnotation = {
            id: generateAnnotationId("highlight"),
            type: "highlight",
            pageUid,
            pageIndex,
            x: pdfRect.x,
            y: pdfRect.y,
            width: pdfRect.width,
            height: pdfRect.height,
            color: toolSettings.highlightColor || "#fbbf24",
            opacity: toolSettings.highlightOpacity || 0.35,
            createdAt: getAnnotationTimestamp(),
          };

          onAddAnnotation(newHighlight);
        }
      }
      setHighlightStart(null);
      setHighlightCurrent(null);
      return;
    }
  };

  const openTextEditor = (annot: TextAnnotation) => {
    onSelectAnnotation(annot.id);
    setEditingTextId(annot.id);
    setEditingTextValue(annot.text);
  };

  /**
   * Window pointer listeners for moving or resizing overlays without setPointerCapture
   * (so double-clicks, buttons, and inline text editors continue receiving click events cleanly).
   */
  React.useEffect(() => {
    if (!dragSession) return;
    let sessionMoved = dragSession.hasMoved;

    const computeNextState = (ev: PointerEvent) => {
      const dx = ev.clientX - dragSession.startClientX;
      const dy = ev.clientY - dragSession.startClientY;
      const moved = sessionMoved || Math.hypot(dx, dy) > 3;

      if (dragSession.mode === "move") {
        return {
          moved,
          dx,
          dy,
          rect: {
            x: dragSession.startScreenRect.x + dx,
            y: dragSession.startScreenRect.y + dy,
            width: dragSession.startScreenRect.width,
            height: dragSession.startScreenRect.height,
          },
        };
      }

      const effectiveLock =
        dragSession.annot.type === "image"
          ? ev.shiftKey
            ? !dragSession.lockAspectRatio
            : dragSession.lockAspectRatio
          : ev.shiftKey;

      const minPx =
        dragSession.annot.type === "text"
          ? Math.max(18, 22 * zoom)
          : Math.max(12, 12 * zoom);

      if (dragSession.annot.type === "image") {
        const angle = rotation + (dragSession.annot.rotation ?? 0);
        if (angle % 360) {
          const width = dragSession.annot.width * zoom;
          const height = dragSession.annot.height * zoom;
          const localDelta = rotateOffset({ x: dx, y: dy }, -angle);
          const resized = computeResizedScreenRect(
            dragSession.mode,
            { x: -width / 2, y: -height / 2, width, height },
            localDelta.x,
            localDelta.y,
            effectiveLock,
            minPx
          );
          const shift = rotateOffset({
            x: resized.x + resized.width / 2,
            y: resized.y + resized.height / 2,
          }, angle);
          const center = screenToPdfCoordinates({
            x: dragSession.startScreenRect.x + dragSession.startScreenRect.width / 2 + shift.x,
            y: dragSession.startScreenRect.y + dragSession.startScreenRect.height / 2 + shift.y,
          }, transformOpts);
          return {
            moved,
            dx,
            dy,
            rect: pdfRectToScreenRect({
              x: center.x - resized.width / zoom / 2,
              y: center.y - resized.height / zoom / 2,
              width: resized.width / zoom,
              height: resized.height / zoom,
            }, transformOpts),
          };
        }
      }

      return {
        moved,
        dx,
        dy,
        rect: computeResizedScreenRect(
          dragSession.mode,
          dragSession.startScreenRect,
          dx,
          dy,
          effectiveLock,
          minPx
        ),
      };
    };

    const handleWindowMove = (ev: PointerEvent) => {
      const next = computeNextState(ev);
      if (!next.moved) return;
      sessionMoved = true;
      setPreviewScreenRect({
        id: dragSession.annot.id,
        rect: next.rect,
        offsetX: next.dx,
        offsetY: next.dy,
      });
    };

    const handleWindowUp = (ev: PointerEvent) => {
      const next = computeNextState(ev);
      if (next.moved) {
        const targetAnnot = dragSession.annot;
        if (dragSession.mode === "move") {
          const originPdf = screenToPdfCoordinates({ x: 0, y: 0 }, transformOpts);
          const endPdf = screenToPdfCoordinates(
            { x: next.dx, y: next.dy },
            transformOpts
          );
          const deltaPdfX = endPdf.x - originPdf.x;
          const deltaPdfY = endPdf.y - originPdf.y;

          let updated: Annotation;
          if (targetAnnot.type === "draw") {
            const drawAnnot = targetAnnot as DrawingAnnotation;
            updated = {
              ...drawAnnot,
              x: drawAnnot.x + deltaPdfX,
              y: drawAnnot.y + deltaPdfY,
              points: drawAnnot.points.map((p) => ({
                x: p.x + deltaPdfX,
                y: p.y + deltaPdfY,
              })),
            };
          } else {
            updated = {
              ...targetAnnot,
              x: targetAnnot.x + deltaPdfX,
              y: targetAnnot.y + deltaPdfY,
            };
          }
          onUpdateAnnotation(updated);
        } else if (targetAnnot.type !== "draw") {
          const pdfRect = screenRectToPdfRect(next.rect, transformOpts);
          const minW = targetAnnot.type === "text" ? 40 : 12;
          const minH = targetAnnot.type === "text" ? 18 : 12;
          onUpdateAnnotation({
            ...targetAnnot,
            x: pdfRect.x,
            y: pdfRect.y,
            width: Math.max(minW, pdfRect.width),
            height: Math.max(minH, pdfRect.height),
          });
        }
      }

      setDragSession(null);
      setPreviewScreenRect(null);
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", handleWindowUp);

    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", handleWindowUp);
    };
  }, [dragSession, onUpdateAnnotation, rotation, transformOpts, zoom]);

  /**
   * Start moving or resizing an annotation
   */
  const handleStartInteraction = (
    e: React.PointerEvent,
    annot: Annotation,
    mode: AnnotationDragMode = "move"
  ) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (mode === "move") {
      if (
        editingTextId === annot.id ||
        targetEl?.closest(
          "button, textarea, input, [data-annotation-editor='true'], [data-resize-handle='true']"
        )
      ) {
        return;
      }
    }

    e.stopPropagation();
    onSelectAnnotation(annot.id);

    const startScreenRect =
      annot.type === "draw"
        ? { x: 0, y: 0, width: 0, height: 0 }
        : pdfRectToScreenRect(annot, transformOpts);

    setDragSession({
      annot,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScreenRect,
      lockAspectRatio: annot.type === "image",
      hasMoved: false,
    });
  };

  /**
   * Commit inline text edit
   */
  const handleSaveTextEdit = (annot: TextAnnotation) => {
    onUpdateAnnotation({
      ...annot,
      text: editingTextValue,
    });
    setEditingTextId(null);
  };

  // Cursor style based on active tool
  const cursorClass =
    activeTool === "select"
      ? "cursor-default"
      : activeTool === "hand"
      ? "cursor-grab"
      : activeTool === "text"
      ? "cursor-text"
      : activeTool === "draw" || activeTool === "highlight"
      ? "cursor-crosshair"
      : activeTool === "image"
      ? "cursor-copy"
      : "cursor-default";

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`absolute inset-0 z-10 select-none overflow-hidden ${cursorClass}`}
      style={{
        pointerEvents:
          activeTool === "hand" || activeTool === "select" || activeTool === "copy"
            ? "none"
            : "auto",
        touchAction: isDrawing || isHighlighting || dragSession ? "none" : undefined,
      }}
    >
      {/* Informative Disclaimer Badge */}
      <div className="absolute top-2 left-2 pointer-events-none z-30 opacity-70 hover:opacity-100 transition-opacity">
        <span className="text-[10px] font-medium bg-neutral-900/80 text-neutral-200 px-2 py-0.5 rounded-full shadow-xs backdrop-blur-xs">
          Overlay Layer • Original PDF preserved
        </span>
      </div>

      {/* Render Active Drawing Pen Stroke */}
      {isDrawing && currentStroke.length > 1 && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-20">
          <polyline
            points={currentStroke.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke={toolSettings.strokeColor || "#000000"}
            strokeWidth={(toolSettings.strokeWidth || 2) * zoom}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* Render Active Highlight Rectangle Preview */}
      {isHighlighting && highlightStart && highlightCurrent && (
        <div
          className="absolute pointer-events-none border border-amber-400 z-20 rounded-xs transition-none"
          style={{
            left: Math.min(highlightStart.x, highlightCurrent.x),
            top: Math.min(highlightStart.y, highlightCurrent.y),
            width: Math.abs(highlightCurrent.x - highlightStart.x),
            height: Math.abs(highlightCurrent.y - highlightStart.y),
            backgroundColor: toolSettings.highlightColor || "#fbbf24",
            opacity: toolSettings.highlightOpacity || 0.35,
          }}
        />
      )}

      {/* Render Saved Annotations for this Page */}
      {pageAnnotations.map((annot) => {
        const isSelected = selectedAnnotationId === annot.id;
        const isPreviewing = previewScreenRect?.id === annot.id;

        // Apply drag offset if currently being moved
        const offsetX = isPreviewing ? previewScreenRect.offsetX : 0;
        const offsetY = isPreviewing ? previewScreenRect.offsetY : 0;

        if (annot.type === "draw") {
          const drawAnnot = annot as DrawingAnnotation;
          const screenPts = drawAnnot.points.map((p) => {
            const sp = pdfToScreenCoordinates(p, transformOpts);
            return { x: sp.x + offsetX, y: sp.y + offsetY };
          });

          return (
            <div
              key={annot.id}
              className="absolute inset-0 pointer-events-none"
            >
              <svg className="w-full h-full pointer-events-none overflow-visible">
                <polyline
                  points={screenPts.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke={drawAnnot.strokeColor || "#000000"}
                  strokeWidth={(drawAnnot.strokeWidth || 2) * zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === "select") onSelectAnnotation(annot.id);
                  }}
                  onPointerDown={(e) => {
                    if (activeTool === "select") {
                      handleStartInteraction(e, annot, "move");
                    }
                  }}
                  className={`pointer-events-auto ${
                    activeTool === "select" ? "cursor-move" : ""
                  } ${
                    isSelected
                      ? "filter drop-shadow-[0_0_3px_rgba(59,130,246,0.8)]"
                      : ""
                  }`}
                />
              </svg>

              {isSelected && screenPts[0] && (
                <div
                  className="absolute z-30 flex items-center gap-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 shadow-md rounded-md p-1 -translate-y-8 pointer-events-auto"
                  style={{
                    left: screenPts[0].x,
                    top: screenPts[0].y,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="text-[10px] text-neutral-500 font-medium px-1">
                    Pen
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteAnnotation(annot.id);
                      onSelectAnnotation(null);
                    }}
                    title="Delete pen drawing"
                    aria-label="Delete drawing"
                    className="p-1 rounded-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        }

        // Rectangular annotations: text, highlight, image
        const baseScreenRect = pdfRectToScreenRect(annot, transformOpts);
        const screenRect = isPreviewing ? previewScreenRect.rect : baseScreenRect;
        const posX = screenRect.x;
        const posY = screenRect.y;
        const previewPdfRect = isPreviewing
          ? screenRectToPdfRect(screenRect, transformOpts)
          : { width: annot.width, height: annot.height };
        const canResize =
          isSelected &&
          activeTool === "select" &&
          editingTextId !== annot.id &&
          (annot.type === "image" || annot.type === "text");
        const imageAngle = annot.type === "image" ? normalizeImageRotation(annot.rotation ?? 0) : 0;
        const surfaceStyle: React.CSSProperties = {
          width: previewPdfRect.width * zoom,
          height: previewPdfRect.height * zoom,
          transform: `translate(-50%, -50%) rotate(${rotation + imageAngle}deg)`,
        };
        const outline = isSelected
          ? "ring-2 ring-blue-500 ring-offset-1 rounded-xs"
          : "hover:ring-1 hover:ring-blue-300 rounded-xs";
        const handles = canResize && RESIZE_CORNERS.map((corner) => (
          <span
            key={corner.mode}
            data-resize-handle="true"
            role="slider"
            aria-label={corner.label}
            aria-valuemin={12}
            aria-valuemax={2000}
            aria-valuenow={Math.round(previewPdfRect.width)}
            tabIndex={0}
            onPointerDown={(e) => handleStartInteraction(e, annot, corner.mode)}
            onClick={(e) => e.stopPropagation()}
            style={{ touchAction: dragSession?.annot.id === annot.id ? "none" : undefined }}
            className={`absolute ${corner.posClass} ${corner.cursorClass} w-3 h-3 bg-blue-600 hover:bg-blue-700 rounded-full border-2 border-white shadow-sm z-30`}
          />
        ));
        const textLines = annot.type === "text" && editingTextId !== annot.id
          ? layoutTextBox({ ...annot, ...previewPdfRect })
          : [];
        const setImageRotation = (angle: number) => {
          if (annot.type !== "image" || !Number.isFinite(angle)) return;
          const next = normalizeImageRotation(angle);
          if (imageAngle !== next) onUpdateAnnotation({ ...annot, rotation: next });
        };

        return (
          <div
            key={annot.id}
            onClick={(e) => {
              e.stopPropagation();
              if (
                activeTool === "text" &&
                annot.type === "text" &&
                editingTextId !== annot.id
              ) {
                openTextEditor(annot as TextAnnotation);
                return;
              }
              if (activeTool === "select") onSelectAnnotation(annot.id);
            }}
            onPointerDown={(e) => {
              if (activeTool === "select") {
                handleStartInteraction(e, annot, "move");
              }
            }}
            style={{
              left: `${posX}px`,
              top: `${posY}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
              touchAction: dragSession?.annot.id === annot.id ? "none" : undefined,
            }}
            className={`absolute group select-none ${annot.type === "image" ? "pointer-events-none" : "pointer-events-auto"} ${
              activeTool === "select"
                ? "cursor-move"
                : activeTool === "text" && annot.type === "text"
                ? "cursor-text"
                : ""
            } ${annot.type === "image" ? "" : outline}`}
          >
            {annot.type === "text" && handles}

            {/* TEXT ANNOTATION */}
            {annot.type === "text" && (
              <div className="w-full h-full relative">
                {editingTextId === annot.id ? (
                  <div
                    data-annotation-editor="true"
                    className="absolute -top-1 -left-1 min-w-[200px] w-[calc(100%+8px)] z-40 bg-white dark:bg-neutral-900 p-1.5 rounded-md shadow-xl border border-blue-500 flex flex-col gap-1.5 pointer-events-auto cursor-default"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <textarea
                      value={editingTextValue}
                      onChange={(e) => setEditingTextValue(e.target.value)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingTextId(null);
                        } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          handleSaveTextEdit(annot as TextAnnotation);
                        }
                      }}
                      rows={2}
                      autoFocus
                      aria-label="Edit text overlay"
                      className="w-full text-xs p-1 rounded-sm border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y select-text cursor-text"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-neutral-400">
                        Overlay Text
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingTextId(null);
                          }}
                          className="p-1 rounded-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          title="Cancel"
                          aria-label="Cancel text edit"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSaveTextEdit(annot as TextAnnotation);
                          }}
                          className="px-2 py-0.5 rounded-sm bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 flex items-center gap-1"
                          title="Save text"
                          aria-label="Save text edit"
                        >
                          <Check className="w-3 h-3" />
                          <span>Done</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openTextEditor(annot as TextAnnotation);
                    }}
                    title={
                      activeTool === "text"
                        ? "Click to edit text"
                        : "Double-click or click Edit to modify text"
                    }
                    className="absolute left-1/2 top-1/2 select-none"
                    style={surfaceStyle}
                  >
                    <svg
                      role="img"
                      aria-label={annot.text}
                      className="w-full h-full overflow-visible"
                      viewBox={`0 0 ${previewPdfRect.width} ${previewPdfRect.height}`}
                      fill={annot.color}
                      fontFamily={textBoxCssFonts[annot.fontFamily]}
                      fontSize={annot.fontSize || 16}
                      style={{ whiteSpace: "pre" }}
                    >
                      {textLines.map((line, index) => (
                        <text key={index} x={0} y={line.baseline} textLength={line.width || undefined} lengthAdjust="spacingAndGlyphs">
                          {line.text}
                        </text>
                      ))}
                    </svg>
                  </div>
                )}
              </div>
            )}

            {/* HIGHLIGHT ANNOTATION */}
            {annot.type === "highlight" && (
              <div
                className="w-full h-full rounded-xs pointer-events-auto"
                style={{
                  backgroundColor: (annot as HighlightAnnotation).color,
                  opacity: (annot as HighlightAnnotation).opacity ?? 0.35,
                }}
              />
            )}

            {/* IMAGE ANNOTATION */}
            {annot.type === "image" && (
              <div
                className={`absolute left-1/2 top-1/2 pointer-events-auto ${outline}`}
                style={{
                  ...surfaceStyle,
                  touchAction: dragSession?.annot.id === annot.id ? "none" : undefined,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={annot.imageDataUrl}
                  alt="Overlay Image"
                  draggable={false}
                  onDragStart={(e) => e.preventDefault()}
                  className="w-full h-full object-fill pointer-events-none select-none"
                />
                {handles}
              </div>
            )}

            {/* Selected Annotation Actions Floating Bar */}
            {isSelected && editingTextId !== annot.id && (
              <div
                className={`absolute ${
                  posY < 36 ? "top-full mt-1.5" : "-top-8"
                } left-0 z-30 flex items-center gap-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 shadow-md rounded-md p-1 cursor-move whitespace-nowrap pointer-events-auto`}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  if (activeTool === "select") {
                    handleStartInteraction(e, annot, "move");
                  }
                }}
              >
                <Move className="w-3 h-3 text-neutral-400 pointer-events-none shrink-0" />
                <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-400 capitalize px-0.5 pointer-events-none select-none">
                  {annot.type === "image"
                    ? `Image ${Math.round(previewPdfRect.width)}×${Math.round(
                        previewPdfRect.height
                      )}pt`
                    : annot.type}
                </span>

                {annot.type === "image" && activeTool === "select" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setImageRotation(imageAngle + 90)}
                      title="Rotate image clockwise 90°"
                      aria-label="Rotate image clockwise 90 degrees"
                      className="grid size-6 place-items-center rounded-sm text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                    >
                      <RotateCw className="size-3.5" aria-hidden="true" />
                    </button>
                    <label className="flex cursor-default items-center gap-0.5 text-xs">
                      <input
                        key={imageAngle}
                        type="number"
                        step="any"
                        defaultValue={imageAngle}
                        aria-label="Image rotation in degrees"
                        onBlur={(e) => {
                          setImageRotation(e.currentTarget.valueAsNumber);
                          e.currentTarget.value = String(normalizeImageRotation(
                            Number.isFinite(e.currentTarget.valueAsNumber) ? e.currentTarget.valueAsNumber : imageAngle
                          ));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                        className="w-14 rounded border border-neutral-300 bg-white px-1 py-0.5 dark:border-neutral-700 dark:bg-neutral-950"
                      />
                      <span aria-hidden="true">°</span>
                    </label>
                  </>
                )}

                {annot.type === "text" && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      openTextEditor(annot as TextAnnotation);
                    }}
                    title="Edit text"
                    aria-label="Edit text content"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                  >
                    <Type className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                )}

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(annot.id);
                    onSelectAnnotation(null);
                  }}
                  title="Delete overlay"
                  aria-label="Delete overlay"
                  className="p-1 rounded-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
