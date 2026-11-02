import { describe, it, expect } from "vitest";
import {
  TextAnnotation,
  DrawingAnnotation,
  HighlightAnnotation,
  ImageAnnotation,
  Annotation,
} from "@/types/pdf";
import {
  generateAnnotationId,
  screenToPdfCoordinates,
  pdfToScreenCoordinates,
} from "@/lib/pdf/annotations";

describe("Annotation Data Structures & Manipulation", () => {
  it("generates unique annotation IDs with requested prefixes", () => {
    const textId1 = generateAnnotationId("text");
    const textId2 = generateAnnotationId("text");
    const drawId = generateAnnotationId("draw");

    expect(textId1).toMatch(/^text_\d+_[a-z0-9]+$/);
    expect(textId2).toMatch(/^text_\d+_[a-z0-9]+$/);
    expect(drawId).toMatch(/^draw_\d+_[a-z0-9]+$/);
    expect(textId1).not.toBe(textId2);
  });

  it("adds, updates, and deletes annotations in a collection", () => {
    let annotations: Annotation[] = [];

    const textAnnot: TextAnnotation = {
      id: generateAnnotationId("text"),
      type: "text",
      pageIndex: 0,
      x: 50,
      y: 700,
      width: 150,
      height: 20,
      text: "Initial text",
      fontSize: 16,
      color: "#000000",
      fontFamily: "Helvetica",
      createdAt: Date.now(),
    };

    // Add
    annotations = [...annotations, textAnnot];
    expect(annotations).toHaveLength(1);
    expect(annotations[0].id).toBe(textAnnot.id);

    // Update
    const updatedText: TextAnnotation = {
      ...textAnnot,
      text: "Updated text content",
      fontSize: 20,
    };
    annotations = annotations.map((a) => (a.id === updatedText.id ? updatedText : a));
    expect((annotations[0] as TextAnnotation).text).toBe("Updated text content");
    expect((annotations[0] as TextAnnotation).fontSize).toBe(20);

    // Delete
    annotations = annotations.filter((a) => a.id !== textAnnot.id);
    expect(annotations).toHaveLength(0);
  });

  it("correctly models freehand pen drawings with multi-point strokes", () => {
    const drawAnnot: DrawingAnnotation = {
      id: generateAnnotationId("draw"),
      type: "draw",
      pageIndex: 1,
      x: 100,
      y: 400,
      width: 200,
      height: 100,
      points: [
        { x: 100, y: 400 },
        { x: 150, y: 450 },
        { x: 200, y: 480 },
        { x: 300, y: 500 },
      ],
      strokeColor: "#2563eb",
      strokeWidth: 4,
      createdAt: Date.now(),
    };

    expect(drawAnnot.points).toHaveLength(4);
    expect(drawAnnot.strokeWidth).toBe(4);
    expect(drawAnnot.strokeColor).toBe("#2563eb");
  });

  it("correctly models highlight annotations with opacity", () => {
    const highlightAnnot: HighlightAnnotation = {
      id: generateAnnotationId("highlight"),
      type: "highlight",
      pageIndex: 0,
      x: 72,
      y: 650,
      width: 300,
      height: 18,
      color: "#fbbf24",
      opacity: 0.35,
      createdAt: Date.now(),
    };

    expect(highlightAnnot.type).toBe("highlight");
    expect(highlightAnnot.opacity).toBe(0.35);
    expect(highlightAnnot.color).toBe("#fbbf24");
  });

  it("correctly models image overlay annotations with aspect ratio", () => {
    const imageAnnot: ImageAnnotation = {
      id: generateAnnotationId("img"),
      type: "image",
      pageIndex: 0,
      x: 100,
      y: 300,
      width: 200,
      height: 150,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo...",
      originalWidth: 800,
      originalHeight: 600,
      aspectRatio: 800 / 600,
      createdAt: Date.now(),
    };

    expect(imageAnnot.aspectRatio).toBeCloseTo(1.333, 2);
    expect(imageAnnot.imageDataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("handles zoom alignment without coordinate drift", () => {
    const opts1x = { pdfWidth: 612, pdfHeight: 792, rotation: 0 as const, zoom: 1.0 };
    const opts2x = { pdfWidth: 612, pdfHeight: 792, rotation: 0 as const, zoom: 2.0 };

    const initialPdfPoint = { x: 120, y: 650 };

    const screen1x = pdfToScreenCoordinates(initialPdfPoint, opts1x);
    const screen2x = pdfToScreenCoordinates(initialPdfPoint, opts2x);

    // At 2x zoom, screen distance from (0,0) in viewport should scale consistently
    expect(screen2x.x).toBe(screen1x.x * 2);
    expect(screen2x.y).toBe(screen1x.y * 2);

    // When converting back from either zoom, PDF coordinate is identical
    const convertedFrom1x = screenToPdfCoordinates(screen1x, opts1x);
    const convertedFrom2x = screenToPdfCoordinates(screen2x, opts2x);

    expect(convertedFrom1x.x).toBeCloseTo(initialPdfPoint.x);
    expect(convertedFrom1x.y).toBeCloseTo(initialPdfPoint.y);
    expect(convertedFrom2x.x).toBeCloseTo(initialPdfPoint.x);
    expect(convertedFrom2x.y).toBeCloseTo(initialPdfPoint.y);
  });
});
