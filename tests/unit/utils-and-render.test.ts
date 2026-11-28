import { describe, it, expect, vi, afterEach } from "vitest";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { cn, formatBytes } from "@/lib/utils";
import {
  renderPDFPageToCanvas,
  renderPageThumbnail,
} from "@/lib/pdf/render-pdf";

describe("lib/utils.ts", () => {
  it("formats byte counts accurately across Bytes, KB, MB, and GB", () => {
    expect(formatBytes(0)).toBe("0 Bytes");
    expect(formatBytes(512)).toBe("512 Bytes");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(1024 * 1024 * 1024)).toBe("1 GB");
    expect(formatBytes(1536, 2)).toBe("1.5 KB");
    expect(formatBytes(1234, 0)).toBe("1 KB");
  });

  it("combines and deduplicates Tailwind classes via cn", () => {
    expect(cn("p-2 text-sm", false && "hidden", "p-4")).toBe("text-sm p-4");
  });
});

describe("lib/pdf/render-pdf.ts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createMockCanvas() {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: "#000000",
    } as unknown as CanvasRenderingContext2D;

    const canvas = {
      width: 0,
      height: 0,
      style: { width: "", height: "" },
      getContext: vi.fn(() => ctx),
      toDataURL: vi.fn(() => "data:image/png;base64,MOCKPNG"),
    } as unknown as HTMLCanvasElement;

    return { canvas, ctx };
  }

  it("cancels an in-flight superseded render task cleanly without throwing", async () => {
    const { canvas } = createMockCanvas();

    let rejectFirstRender!: (err: unknown) => void;
    const cancelFirst = vi.fn(() => {
      const cancelErr = new Error("Cancelled");
      cancelErr.name = "RenderingCancelledException";
      rejectFirstRender(cancelErr);
    });

    const firstTask: RenderTask = {
      promise: new Promise<void>((_, reject) => {
        rejectFirstRender = reject;
      }),
      cancel: cancelFirst,
      separateAnnots: false,
      onContinue: null,
    } as unknown as RenderTask;

    const secondTask: RenderTask = {
      promise: Promise.resolve(),
      cancel: vi.fn(),
      separateAnnots: false,
      onContinue: null,
    } as unknown as RenderTask;

    const cleanupSpy = vi.fn();
    let callCount = 0;

    const mockPageProxy = {
      rotate: 0,
      getViewport: vi.fn(({ scale }: { scale: number }) => ({
        width: 612 * scale,
        height: 792 * scale,
      })),
      render: vi.fn(() => {
        callCount += 1;
        return callCount === 1 ? firstTask : secondTask;
      }),
      cleanup: cleanupSpy,
    } as unknown as PDFPageProxy;

    const mockDoc = {
      getPage: vi.fn(() => Promise.resolve(mockPageProxy)),
    } as unknown as PDFDocumentProxy;

    const p1 = renderPDFPageToCanvas(mockDoc, 1, canvas, { scale: 1 });
    // Yield a microtask so first render reaches activeRenderTasks.set(canvas, firstTask)
    await Promise.resolve();
    const p2 = renderPDFPageToCanvas(mockDoc, 1, canvas, { scale: 1.5 });

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(cancelFirst).toHaveBeenCalledTimes(1);
    expect(res1.width).toBeCloseTo(612);
    expect(res2.width).toBeCloseTo(612 * 1.5);
    expect(cleanupSpy).toHaveBeenCalledTimes(2);
  });

  it("renders a thumbnail and clears canvas memory plus pageProxy resources afterward", async () => {
    const { canvas, ctx } = createMockCanvas();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }
      return origCreateElement(tagName);
    });

    const cleanupSpy = vi.fn();
    const mockPageProxy = {
      rotate: 0,
      getViewport: vi.fn(({ scale }: { scale: number }) => ({
        width: 612 * scale,
        height: 792 * scale,
      })),
      render: vi.fn(() => ({
        promise: Promise.resolve(),
        cancel: vi.fn(),
      })),
      cleanup: cleanupSpy,
    } as unknown as PDFPageProxy;

    const mockDoc = {
      getPage: vi.fn(() => Promise.resolve(mockPageProxy)),
    } as unknown as PDFDocumentProxy;

    const dataUrl = await renderPageThumbnail(mockDoc, 1, 360, 0);
    expect(dataUrl).toBe("data:image/png;base64,MOCKPNG");
    expect(ctx.fillRect).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it("zeroes thumbnail canvas memory in finally even when rendering throws", async () => {
    const { canvas } = createMockCanvas();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return canvas;
      }
      return origCreateElement(tagName);
    });

    const cleanupSpy = vi.fn();
    const mockPageProxy = {
      rotate: 0,
      getViewport: vi.fn(({ scale }: { scale: number }) => ({
        width: 612 * scale,
        height: 792 * scale,
      })),
      render: vi.fn(() => ({
        promise: Promise.reject(new Error("Render boom")),
        cancel: vi.fn(),
      })),
      cleanup: cleanupSpy,
    } as unknown as PDFPageProxy;

    const mockDoc = {
      getPage: vi.fn(() => Promise.resolve(mockPageProxy)),
    } as unknown as PDFDocumentProxy;

    const dataUrl = await renderPageThumbnail(mockDoc, 1, 360, 0);
    expect(dataUrl).toBe("");
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });
});
