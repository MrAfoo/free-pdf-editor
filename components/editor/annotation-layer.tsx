"use client";

import * as React from "react";
import { Trash2, Move, Type, Check, X } from "lucide-react";
import {
  Annotation,
  EditorTool,
  PageDimensions,
  PageRotation,
  Point,
  TextAnnotation,
  ImageAnnotation,
  DrawingAnnotation,
  HighlightAnnotation,
  ToolSettings,
} from "@/types/pdf";
import {
  screenToPdfCoordinates,
  pdfToScreenCoordinates,
  screenRectToPdfRect,
  pdfRectToScreenRect,
  generateAnnotationId,
  getAnnotationTimestamp,
} from "@/lib/pdf/annotations";

export interface AnnotationLayerProps {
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

  // Drag-to-move state
  const [dragTargetId, setDragTargetId] = React.useState<string | null>(null);
  const [dragStartPos, setDragStartPos] = React.useState<Point | null>(null);
  const [dragOffset, setDragOffset] = React.useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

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

  // Filter annotations for current page
  const pageAnnotations = React.useMemo(
    () => annotations.filter((a) => a.pageIndex === pageIndex),
    [annotations, pageIndex]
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
      containerRef.current?.setPointerCapture(e.pointerId);
      setIsDrawing(true);
      setCurrentStroke([screenPt]);
    } else if (activeTool === "highlight") {
      // Start drawing highlight box
      containerRef.current?.setPointerCapture(e.pointerId);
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

    // Drag-to-move in progress
    if (dragTargetId && dragStartPos) {
      setDragOffset({
        x: screenPt.x - dragStartPos.x,
        y: screenPt.y - dragStartPos.y,
      });
    }
  };

  /**
   * Handle Pointer Up on Annotation Layer
   */
  const handlePointerUp = (e: React.PointerEvent) => {
    // Finalize freehand pen stroke
    if (isDrawing && activeTool === "draw") {
      if (containerRef.current?.hasPointerCapture(e.pointerId)) {
        containerRef.current.releasePointerCapture(e.pointerId);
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
      if (containerRef.current?.hasPointerCapture(e.pointerId)) {
        containerRef.current.releasePointerCapture(e.pointerId);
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

    // Finalize drag-to-move
    if (dragTargetId && dragStartPos) {
      if (containerRef.current?.hasPointerCapture(e.pointerId)) {
        try {
          containerRef.current.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      const targetAnnot = annotations.find((a) => a.id === dragTargetId);
      const movedDistance = Math.hypot(dragOffset.x, dragOffset.y);
      if (targetAnnot && movedDistance > 2) {
        // Compute delta in PDF points accurately across zoom and page rotation
        const originPdf = screenToPdfCoordinates({ x: 0, y: 0 }, transformOpts);
        const endPdf = screenToPdfCoordinates(
          { x: dragOffset.x, y: dragOffset.y },
          transformOpts
        );
        const deltaPdfX = endPdf.x - originPdf.x;
        const deltaPdfY = endPdf.y - originPdf.y;

        let updated: Annotation;
        if (targetAnnot.type === "draw") {
          const drawAnnot = targetAnnot as DrawingAnnotation;
          const movedPoints = drawAnnot.points.map((p) => ({
            x: p.x + deltaPdfX,
            y: p.y + deltaPdfY,
          }));
          updated = {
            ...drawAnnot,
            x: drawAnnot.x + deltaPdfX,
            y: drawAnnot.y + deltaPdfY,
            points: movedPoints,
          };
        } else {
          updated = {
            ...targetAnnot,
            x: targetAnnot.x + deltaPdfX,
            y: targetAnnot.y + deltaPdfY,
          };
        }
        onUpdateAnnotation(updated);
      }

      setDragTargetId(null);
      setDragStartPos(null);
      setDragOffset({ x: 0, y: 0 });
    }
  };

  /**
   * Start dragging an annotation
   */
  const handleStartDrag = (e: React.PointerEvent, annotId: string) => {
    const targetEl = e.target as HTMLElement | null;
    if (
      editingTextId === annotId ||
      targetEl?.closest("button, textarea, input, [data-annotation-editor='true']")
    ) {
      return;
    }

    e.stopPropagation();
    try {
      containerRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    onSelectAnnotation(annotId);
    setDragTargetId(annotId);
    setDragStartPos(getLocalPoint(e));
    setDragOffset({ x: 0, y: 0 });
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
      className={`absolute inset-0 z-10 select-none overflow-hidden touch-none ${cursorClass}`}
      style={{
        pointerEvents:
          activeTool === "hand" || activeTool === "select" ? "none" : "auto",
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
        const isDraggingThis = dragTargetId === annot.id;

        // Apply drag offset if currently being moved
        const offsetX = isDraggingThis ? dragOffset.x : 0;
        const offsetY = isDraggingThis ? dragOffset.y : 0;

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
                    if (activeTool === "select") handleStartDrag(e, annot.id);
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
        const screenRect = pdfRectToScreenRect(annot, transformOpts);
        const posX = screenRect.x + offsetX;
        const posY = screenRect.y + offsetY;

        return (
          <div
            key={annot.id}
            onClick={(e) => {
              e.stopPropagation();
              if (activeTool === "select") onSelectAnnotation(annot.id);
            }}
            onPointerDown={(e) => {
              if (activeTool === "select") handleStartDrag(e, annot.id);
            }}
            style={{
              left: `${posX}px`,
              top: `${posY}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
              touchAction: "none",
            }}
            className={`absolute group select-none touch-none pointer-events-auto ${
              activeTool === "select" ? "cursor-move" : ""
            } ${
              isSelected
                ? "ring-2 ring-blue-500 ring-offset-1 rounded-xs"
                : "hover:ring-1 hover:ring-blue-300 rounded-xs"
            }`}
          >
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
                      setEditingTextId(annot.id);
                      setEditingTextValue((annot as TextAnnotation).text);
                    }}
                    style={{
                      fontSize: `${(annot as TextAnnotation).fontSize * zoom}px`,
                      color: (annot as TextAnnotation).color,
                      fontFamily: (annot as TextAnnotation).fontFamily,
                      lineHeight: 1.25,
                    }}
                    className="w-full h-full whitespace-pre-wrap select-none p-0.5"
                  >
                    {(annot as TextAnnotation).text}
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
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={(annot as ImageAnnotation).imageDataUrl}
                alt="Overlay Image"
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                className="w-full h-full object-contain pointer-events-none select-none"
              />
            )}

            {/* Selected Annotation Actions Floating Bar */}
            {isSelected && editingTextId !== annot.id && (
              <div
                className={`absolute ${
                  posY < 36 ? "top-full mt-1.5" : "-top-8"
                } left-0 z-30 flex items-center gap-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 shadow-md rounded-md p-1 cursor-move`}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  if (activeTool === "select") handleStartDrag(e, annot.id);
                }}
              >
                <Move className="w-3 h-3 text-neutral-400 pointer-events-none" />
                <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-400 capitalize px-0.5 pointer-events-none select-none">
                  {annot.type}
                </span>

                {annot.type === "text" && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingTextId(annot.id);
                      setEditingTextValue((annot as TextAnnotation).text);
                    }}
                    title="Edit text"
                    aria-label="Edit text content"
                    className="p-1 rounded-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    <Type className="w-3.5 h-3.5" />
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
