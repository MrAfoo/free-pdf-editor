import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { PageDimensions } from "@/types/pdf";

export interface RenderPageOptions {
  scale?: number;
  rotation?: number;
}

// Track active render task per canvas element to cancel in-flight renders cleanly
const activeRenderTasks = new WeakMap<HTMLCanvasElement, RenderTask>();

/**
 * Renders a specified PDF page onto an HTML canvas element.
 * Respects zoom scale, rotation, and high-DPI display density.
 */
export async function renderPDFPageToCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  options: RenderPageOptions = {}
): Promise<PageDimensions> {
  // Cancel previous render on this canvas if still executing
  const existingTask = activeRenderTasks.get(canvas);
  if (existingTask) {
    try {
      existingTask.cancel();
    } catch {
      // Ignored
    }
    activeRenderTasks.delete(canvas);
  }

  const pageProxy = await pdfDoc.getPage(pageNumber);

  try {
    const rawRotation =
      options.rotation !== undefined ? options.rotation : pageProxy.rotate;
    const rotation = ((rawRotation % 360) + 360) % 360;
    const scale = options.scale || 1.0;

    const viewport = pageProxy.getViewport({ scale, rotation });
    const outputScale =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("Unable to obtain 2D canvas context for rendering.");
    }

    ctx.save();
    if (outputScale !== 1) {
      ctx.scale(outputScale, outputScale);
    }

    const renderTask = pageProxy.render({
      canvasContext: ctx,
      viewport,
      canvas,
    });

    activeRenderTasks.set(canvas, renderTask);

    try {
      await renderTask.promise;
    } catch (err: unknown) {
      const renderError = err as { name?: string };
      if (renderError?.name === "RenderingCancelledException") {
        // Return current dimensions without error when cancelled by a newer render
        return {
          width: viewport.width,
          height: viewport.height,
          scale,
        };
      }
      throw err;
    } finally {
      ctx.restore();
      if (activeRenderTasks.get(canvas) === renderTask) {
        activeRenderTasks.delete(canvas);
      }
    }

    return {
      width: viewport.width,
      height: viewport.height,
      scale,
    };
  } finally {
    pageProxy.cleanup();
  }
}

/**
 * Generates a lightweight image thumbnail for a PDF page.
 */
export async function renderPageThumbnail(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  maxDimension: number = 360,
  rotation?: number
): Promise<string> {
  const pageProxy = await pdfDoc.getPage(pageNumber);
  let canvas: HTMLCanvasElement | null = null;

  try {
    const rawRotation =
      rotation !== undefined ? rotation : pageProxy.rotate;
    const normRotation = ((rawRotation % 360) + 360) % 360;

    const unscaledViewport = pageProxy.getViewport({
      scale: 1.0,
      rotation: normRotation,
    });

    // Account for high-DPI screens so thumbnails are razor-sharp
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const targetDimension = Math.max(maxDimension, 300) * Math.min(dpr, 2);

    const scale = Math.min(
      targetDimension / unscaledViewport.width,
      targetDimension / unscaledViewport.height
    );

    const viewport = pageProxy.getViewport({ scale, rotation: normRotation });

    if (typeof document === "undefined") {
      return "";
    }

    canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      return "";
    }

    // Fill white background for pages without explicit background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderTask = pageProxy.render({
      canvasContext: ctx,
      viewport,
      canvas,
    });

    await renderTask.promise;
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    pageProxy.cleanup();
  }
}
