import { describe, it, expect } from "vitest";
import {
  screenToPdfCoordinates,
  pdfToScreenCoordinates,
  screenRectToPdfRect,
  pdfRectToScreenRect,
  hexToRgb,
  isPointInsideRect,
} from "@/lib/pdf/annotations";

describe("PDF Coordinate Transformation", () => {
  const standardPage = {
    pdfWidth: 612,
    pdfHeight: 792,
    rotation: 0 as const,
    zoom: 1.0,
  };

  it("converts screen origin (0, 0) to PDF top-left (0, height)", () => {
    const pdfPoint = screenToPdfCoordinates({ x: 0, y: 0 }, standardPage);
    expect(pdfPoint.x).toBe(0);
    expect(pdfPoint.y).toBe(792);
  });

  it("accounts for zoom scaling", () => {
    const zoomedPage = {
      ...standardPage,
      zoom: 2.0,
    };

    const pdfPoint = screenToPdfCoordinates({ x: 200, y: 200 }, zoomedPage);
    // At zoom 2.0, screen point (200, 200) un-scales to (100, 100) -> PDF (100, 792 - 100 = 692)
    expect(pdfPoint.x).toBe(100);
    expect(pdfPoint.y).toBe(692);
  });

  it("transforms coordinates with 90 degree clockwise rotation", () => {
    const rotatedPage = {
      ...standardPage,
      rotation: 90 as const,
    };

    const pdfPoint = screenToPdfCoordinates({ x: 50, y: 100 }, rotatedPage);
    // ux = 50, uy = 100 -> rot 90: x = uy = 100, y = ux = 50
    expect(pdfPoint.x).toBe(100);
    expect(pdfPoint.y).toBe(50);
  });

  it("transforms coordinates with 180 degree rotation", () => {
    const rotatedPage = {
      ...standardPage,
      rotation: 180 as const,
    };

    const pdfPoint = screenToPdfCoordinates({ x: 50, y: 100 }, rotatedPage);
    // ux = 50, uy = 100 -> rot 180: x = 612 - 50 = 562, y = 100
    expect(pdfPoint.x).toBe(562);
    expect(pdfPoint.y).toBe(100);
  });

  it("transforms coordinates with 270 degree rotation", () => {
    const rotatedPage = {
      ...standardPage,
      rotation: 270 as const,
    };

    const pdfPoint = screenToPdfCoordinates({ x: 50, y: 100 }, rotatedPage);
    // ux = 50, uy = 100 -> rot 270: x = 612 - 100 = 512, y = 792 - 50 = 742
    expect(pdfPoint.x).toBe(512);
    expect(pdfPoint.y).toBe(742);
  });

  it("round-trips point coordinates for all rotations and zoom levels", () => {
    const rotations = [0, 90, 180, 270] as const;
    const testPoints = [
      { x: 50, y: 100 },
      { x: 300, y: 400 },
      { x: 0, y: 0 },
    ];

    for (const rot of rotations) {
      const opts = { ...standardPage, rotation: rot, zoom: 1.5 };
      for (const pt of testPoints) {
        const pdfPt = screenToPdfCoordinates(pt, opts);
        const back = pdfToScreenCoordinates(pdfPt, opts);
        expect(back.x).toBeCloseTo(pt.x, 1);
        expect(back.y).toBeCloseTo(pt.y, 1);
      }
    }
  });

  it("round-trips rectangular bounding boxes accurately for all rotations", () => {
    const rotations = [0, 90, 180, 270] as const;
    const origScreenRect = { x: 40, y: 80, width: 220, height: 110 };

    for (const rot of rotations) {
      const opts = { ...standardPage, rotation: rot, zoom: 1.25 };
      const pdfRect = screenRectToPdfRect(origScreenRect, opts);
      const back = pdfRectToScreenRect(pdfRect, opts);

      expect(back.x).toBeCloseTo(origScreenRect.x, 1);
      expect(back.y).toBeCloseTo(origScreenRect.y, 1);
      expect(back.width).toBeCloseTo(origScreenRect.width, 1);
      expect(back.height).toBeCloseTo(origScreenRect.height, 1);
    }
  });

  it("correctly parses hex colors to normalized RGB values", () => {
    expect(hexToRgb("#000000")).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb("#ffffff")).toEqual({ r: 1, g: 1, b: 1 });
    const blue = hexToRgb("#2563eb");
    expect(blue.r).toBeCloseTo(37 / 255);
    expect(blue.g).toBeCloseTo(99 / 255);
    expect(blue.b).toBeCloseTo(235 / 255);
  });

  it("determines if a point is inside a rectangle", () => {
    const rect = { x: 10, y: 20, width: 100, height: 50 };
    expect(isPointInsideRect({ x: 50, y: 30 }, rect)).toBe(true);
    expect(isPointInsideRect({ x: 5, y: 30 }, rect)).toBe(false);
    expect(isPointInsideRect({ x: 120, y: 30 }, rect)).toBe(false);
  });
});
