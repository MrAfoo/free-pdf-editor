import { Point, PageDimensions, PageRotation } from "@/types/pdf";

export interface CoordinateTransformOptions {
  canvasWidth?: number;
  canvasHeight?: number;
  pdfWidth?: number;
  pdfHeight?: number;
  width?: number;
  height?: number;
  rotation?: PageRotation;
  zoom: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function normalizeImageRotation(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  const remainder = angle % 360;
  return remainder < 0 ? remainder + 360 : remainder || 0;
}

export function rotateOffset({ x, y }: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/**
 * Transforms viewport/screen coordinates (CSS pixels relative to canvas top-left)
 * into intrinsic PDF point coordinates (72 pt/in, origin bottom-left of unrotated page).
 * Accurately accounts for zoom scaling and page rotation (0°, 90°, 180°, 270°).
 */
export function screenToPdfCoordinates(
  screenPoint: Point,
  options: CoordinateTransformOptions
): Point {
  const pdfWidth = options.pdfWidth ?? options.width ?? 0;
  const pdfHeight = options.pdfHeight ?? options.height ?? 0;
  const rotation = options.rotation ?? 0;
  const zoom = options.zoom || 1.0;

  // Un-scale zoom
  const ux = screenPoint.x / zoom;
  const uy = screenPoint.y / zoom;

  // Map viewport coordinates into intrinsic PDF coordinates based on clockwise rotation
  switch (rotation) {
    case 90:
      return {
        x: uy,
        y: ux,
      };
    case 180:
      return {
        x: pdfWidth - ux,
        y: uy,
      };
    case 270:
      return {
        x: pdfWidth - uy,
        y: pdfHeight - ux,
      };
    case 0:
    default:
      return {
        x: ux,
        y: pdfHeight - uy,
      };
  }
}

/**
 * Transforms intrinsic PDF point coordinates back to screen/canvas coordinates (CSS pixels).
 * Supports both options object and legacy (dimensions, zoom, rotation) signatures.
 */
export function pdfToScreenCoordinates(
  pdfPoint: Point,
  dimensionsOrOptions: PageDimensions | CoordinateTransformOptions,
  zoomFallback: number = 1.0,
  rotationFallback: PageRotation = 0
): Point {
  const opts = dimensionsOrOptions as CoordinateTransformOptions & PageDimensions;
  const pdfWidth = opts.pdfWidth ?? opts.width ?? 0;
  const pdfHeight = opts.pdfHeight ?? opts.height ?? 0;
  const zoom = opts.zoom ?? zoomFallback;
  const rotation = opts.rotation ?? rotationFallback;

  switch (rotation) {
    case 90:
      return {
        x: pdfPoint.y * zoom,
        y: pdfPoint.x * zoom,
      };
    case 180:
      return {
        x: (pdfWidth - pdfPoint.x) * zoom,
        y: pdfPoint.y * zoom,
      };
    case 270:
      return {
        x: (pdfHeight - pdfPoint.y) * zoom,
        y: (pdfWidth - pdfPoint.x) * zoom,
      };
    case 0:
    default:
      return {
        x: pdfPoint.x * zoom,
        y: (pdfHeight - pdfPoint.y) * zoom,
      };
  }
}

/**
 * Converts a screen bounding box (top-left origin, CSS pixels)
 * into a PDF bounding box (bottom-left origin, PDF points).
 */
export function screenRectToPdfRect(
  screenRect: Rect,
  options: CoordinateTransformOptions
): Rect {
  const p1 = { x: screenRect.x, y: screenRect.y };
  const p2 = { x: screenRect.x + screenRect.width, y: screenRect.y + screenRect.height };

  const c1 = screenToPdfCoordinates(p1, options);
  const c2 = screenToPdfCoordinates(p2, options);

  const minX = Math.min(c1.x, c2.x);
  const maxX = Math.max(c1.x, c2.x);
  const minY = Math.min(c1.y, c2.y);
  const maxY = Math.max(c1.y, c2.y);

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Converts a PDF bounding box (bottom-left origin, PDF points)
 * into a screen bounding box (top-left origin, CSS pixels).
 */
export function pdfRectToScreenRect(
  pdfRect: Rect,
  options: CoordinateTransformOptions
): Rect {
  const corners = [
    { x: pdfRect.x, y: pdfRect.y },
    { x: pdfRect.x + pdfRect.width, y: pdfRect.y },
    { x: pdfRect.x, y: pdfRect.y + pdfRect.height },
    { x: pdfRect.x + pdfRect.width, y: pdfRect.y + pdfRect.height },
  ];

  const screenCorners = corners.map((c) => pdfToScreenCoordinates(c, options));
  const minX = Math.min(...screenCorners.map((p) => p.x));
  const maxX = Math.max(...screenCorners.map((p) => p.x));
  const minY = Math.min(...screenCorners.map((p) => p.y));
  const maxY = Math.max(...screenCorners.map((p) => p.y));

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Converts a hex color string (e.g. "#2563eb") to normalized RGB values (0 - 1).
 */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const parsed = parseInt(clean, 16);
  if (isNaN(parsed) || clean.length !== 6) {
    return { r: 0, g: 0, b: 0 };
  }

  return {
    r: ((parsed >> 16) & 255) / 255,
    g: ((parsed >> 8) & 255) / 255,
    b: (parsed & 255) / 255,
  };
}

/**
 * Checks whether a given point is located inside a rectangle.
 */
export function isPointInsideRect(pt: Point, rect: Rect): boolean {
  return (
    pt.x >= rect.x &&
    pt.x <= rect.x + rect.width &&
    pt.y >= rect.y &&
    pt.y <= rect.y + rect.height
  );
}

/**
 * Generates an annotation timestamp.
 */
export function getAnnotationTimestamp(): number {
  return Date.now();
}

/**
 * Generates a unique ID for annotations.
 */
export function generateAnnotationId(prefix: string = "annot"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

export type ResizeCornerMode = "nw" | "ne" | "sw" | "se";

/**
 * Computes the resized screen rectangle when dragging one of four corner handles.
 * Keeps `startRect`'s aspect ratio locked when `lockAspect` is true, anchored at the opposite corner.
 */
export function computeResizedScreenRect(
  mode: ResizeCornerMode,
  startRect: Rect,
  dx: number,
  dy: number,
  lockAspect: boolean,
  minPx: number = 12
): Rect {
  const startRight = startRect.x + startRect.width;
  const startBottom = startRect.y + startRect.height;
  const aspect =
    startRect.height > 0 ? startRect.width / startRect.height : 1;

  let x = startRect.x;
  let y = startRect.y;
  let w = startRect.width;
  let h = startRect.height;

  if (mode === "se") {
    w = Math.max(minPx, startRect.width + dx);
    h = lockAspect
      ? Math.max(minPx, w / aspect)
      : Math.max(minPx, startRect.height + dy);
    if (lockAspect) {
      w = h * aspect;
    }
  } else if (mode === "sw") {
    w = Math.max(minPx, startRect.width - dx);
    h = lockAspect
      ? Math.max(minPx, w / aspect)
      : Math.max(minPx, startRect.height + dy);
    if (lockAspect) {
      w = h * aspect;
    }
    x = startRight - w;
  } else if (mode === "ne") {
    w = Math.max(minPx, startRect.width + dx);
    h = lockAspect
      ? Math.max(minPx, w / aspect)
      : Math.max(minPx, startRect.height - dy);
    if (lockAspect) {
      w = h * aspect;
    }
    y = startBottom - h;
  } else if (mode === "nw") {
    w = Math.max(minPx, startRect.width - dx);
    h = lockAspect
      ? Math.max(minPx, w / aspect)
      : Math.max(minPx, startRect.height - dy);
    if (lockAspect) {
      w = h * aspect;
    }
    x = startRight - w;
    y = startBottom - h;
  }

  return { x, y, width: w, height: h };
}
