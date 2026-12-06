import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  ThemeToggle,
  THEME_STORAGE_KEY,
  THEME_INIT_SCRIPT,
  resolveThemeDark,
} from "@/components/layout/theme-toggle";
import { Header } from "@/components/layout/header";
import { EditorTopBar } from "@/components/editor/top-bar";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";
import { ImagePropertiesPanel } from "@/components/editor/image-properties-panel";
import { TextLayer } from "@/components/editor/text-layer";
import { ImageLayer } from "@/components/editor/image-layer";
import { AnnotationLayer } from "@/components/editor/annotation-layer";
import { defaultToolSettings } from "@/components/editor/toolbar";
import type { ImageAnnotation, PDFImageItem, PDFTextBlock } from "@/types/pdf";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

function installMatchMediaMock(initialDark: boolean) {
  let matchesDark = initialDark;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql = {
    media: "(prefers-color-scheme: dark)",
    get matches() {
      return matchesDark;
    },
    onchange: null,
    addEventListener: (_type: string, listener: (e: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: (e: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    },
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  };

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn(() => mql),
  });

  return {
    setPrefersDark(nextDark: boolean) {
      matchesDark = nextDark;
      const event = { matches: nextDark, media: mql.media } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

describe("P11 Theme toggle and mobile polish", () => {
  let mediaController: ReturnType<typeof installMatchMediaMock>;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark", "light");
    delete document.documentElement.dataset.themePreference;
    mediaController = installMatchMediaMock(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists theme preference only in localStorage and applies dark/light root classes", () => {
    render(<ThemeToggle />);

    const darkBtn = screen.getByRole("button", { name: /Dark theme/i });
    const lightBtn = screen.getByRole("button", { name: /Light theme/i });
    const systemBtn = screen.getByRole("button", { name: /System theme/i });

    expect(systemBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("light")).toBe(true);

    // Switch to dark
    fireEvent.click(darkBtn);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(window.localStorage.length).toBe(1);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");

    // Light overrides dark OS preference
    mediaController.setPrefersDark(true);
    fireEvent.click(lightBtn);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("light")).toBe(true);

    // System follows OS preference changes live
    fireEvent.click(systemBtn);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    act(() => {
      mediaController.setPrefersDark(false);
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("light")).toBe(true);
  });

  it("resolves pre-paint inline script without FOUC and renders ThemeToggle in Header and EditorTopBar", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    // Run the inline pre-paint script before mounting React components.
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(resolveThemeDark("system", true)).toBe(true);
    expect(resolveThemeDark("light", true)).toBe(false);

    const { unmount } = render(<Header />);
    expect(screen.getByRole("group", { name: "Theme" })).toBeTruthy();
    unmount();

    render(
      <EditorTopBar
        document={null}
        selectedPageIndex={0}
        onOpenFileClick={vi.fn()}
        isSidebarOpen={true}
        onToggleSidebar={vi.fn()}
      />
    );
    expect(screen.getByRole("group", { name: "Theme" })).toBeTruthy();
  });

  it("uses compact responsive grids in TextPropertiesPanel and ImagePropertiesPanel for 360px screens", () => {
    const sampleBlock: PDFTextBlock = {
      id: "block-1",
      pageIndex: 0,
      pageNumber: 1,
      text: "Sample Heading",
      bounds: { x: 40, y: 700, width: 120, height: 18 },
      style: { fontName: "Helvetica", fontFamily: "Helvetica", fontSize: 16 },
      items: [],
    };
    const sampleImage: PDFImageItem = {
      id: "img-1",
      pageIndex: 0,
      pageNumber: 1,
      imageKey: "Im1",
      occurrenceIndex: 0,
      isInlineImage: false,
      isImageMask: false,
      naturalWidth: 200,
      naturalHeight: 100,
      aspectRatio: 2,
      bounds: { x: 50, y: 500, width: 120, height: 60 },
      ctm: [120, 0, 0, 60, 50, 500],
      streamPath: [],
    };

    const { container } = render(
      <>
        <TextPropertiesPanel
          selectedBlock={sampleBlock}
          onDeselect={vi.fn()}
          className="max-h-[32vh] sm:max-h-[45vh]"
        />
        <ImagePropertiesPanel
          selectedImage={sampleImage}
          onDeselect={vi.fn()}
          onMoveOrResize={vi.fn()}
          className="max-h-[32vh] sm:max-h-[45vh]"
        />
      </>
    );

    expect(container.innerHTML).toContain("max-h-[32vh] sm:max-h-[45vh]");
    expect(container.innerHTML).toContain("grid-cols-2 sm:grid-cols-3");
    expect(container.innerHTML).toContain("grid-cols-2 sm:grid-cols-5");
  });

  it("applies touch-action: none on overlay drag handles only while actively dragging or drawing", () => {
    const sampleBlock: PDFTextBlock = {
      id: "blk-drag",
      pageIndex: 0,
      pageNumber: 1,
      text: "Draggable line",
      bounds: { x: 50, y: 650, width: 140, height: 20 },
      style: { fontName: "Helvetica", fontFamily: "Helvetica", fontSize: 14 },
      items: [],
    };
    const sampleImage: PDFImageItem = {
      id: "img-drag",
      pageIndex: 0,
      pageNumber: 1,
      imageKey: "Im2",
      occurrenceIndex: 0,
      isInlineImage: false,
      isImageMask: false,
      naturalWidth: 300,
      naturalHeight: 150,
      aspectRatio: 2,
      bounds: { x: 80, y: 400, width: 150, height: 75 },
      ctm: [150, 0, 0, 75, 80, 400],
      streamPath: [],
    };
    const sampleAnnot: ImageAnnotation = {
      id: "annot-img-1",
      type: "image",
      pageIndex: 0,
      x: 100,
      y: 300,
      width: 120,
      height: 80,
      imageDataUrl: "data:image/png;base64,AAA",
      originalWidth: 120,
      originalHeight: 80,
      aspectRatio: 1.5,
      createdAt: 1,
    };

    const { rerender } = render(
      <>
        <TextLayer
          pageIndex={0}
          rotation={0}
          dimensions={{ width: 612, height: 792 }}
          zoom={1}
          activeTool="select"
          blocks={[sampleBlock]}
          textEdits={[]}
          selectedBlockId={sampleBlock.id}
          onSelectBlock={vi.fn()}
          onMoveTextBlock={vi.fn()}
        />
        <ImageLayer
          pageIndex={0}
          rotation={0}
          dimensions={{ width: 612, height: 792 }}
          zoom={1}
          activeTool="select"
          images={[sampleImage]}
          imageEdits={[]}
          selectedImageId={sampleImage.id}
          onSelectImage={vi.fn()}
          onMoveOrResizeImage={vi.fn()}
        />
        <AnnotationLayer
          pageIndex={0}
          rotation={0}
          dimensions={{ width: 612, height: 792 }}
          zoom={1}
          activeTool="select"
          toolSettings={defaultToolSettings}
          annotations={[sampleAnnot]}
          selectedAnnotationId={sampleAnnot.id}
          onSelectAnnotation={vi.fn()}
          onAddAnnotation={vi.fn()}
          onUpdateAnnotation={vi.fn()}
          onDeleteAnnotation={vi.fn()}
        />
      </>
    );

    const textBox = screen.getByTestId(`text-block-${sampleBlock.id}`);
    const imageBox = screen.getByTestId(`pdf-image-${sampleImage.id}`);
    const imgResizeHandle = imageBox.querySelector("[data-resize-handle='true']") as HTMLElement;
    const annotResizeHandle = document.querySelectorAll("[data-resize-handle='true']")[4] as HTMLElement;
    const annotBox = annotResizeHandle.parentElement as HTMLElement;

    // Idle state must NOT lock touch panning/scrolling
    expect(textBox.style.touchAction).toBe("");
    expect(imageBox.style.touchAction).toBe("");
    expect(imgResizeHandle.style.touchAction).toBe("");
    expect(annotBox.style.touchAction).toBe("");
    expect(annotResizeHandle.style.touchAction).toBe("");

    // Active drag enables touch-action: none and releases on pointerup
    fireEvent.pointerDown(textBox, { button: 0, clientX: 20, clientY: 20 });
    expect(textBox.style.touchAction).toBe("none");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20 });
    expect(textBox.style.touchAction).toBe("");

    fireEvent.pointerDown(imgResizeHandle, { button: 0, clientX: 100, clientY: 100 });
    expect(imageBox.style.touchAction).toBe("none");
    expect(imgResizeHandle.style.touchAction).toBe("none");
    fireEvent.pointerUp(window, { clientX: 100, clientY: 100 });
    expect(imageBox.style.touchAction).toBe("");
    expect(imgResizeHandle.style.touchAction).toBe("");

    fireEvent.pointerDown(annotResizeHandle, { button: 0, clientX: 120, clientY: 120 });
    expect(annotBox.style.touchAction).toBe("none");
    expect(annotResizeHandle.style.touchAction).toBe("none");
    fireEvent.pointerUp(window, { clientX: 120, clientY: 120 });
    expect(annotBox.style.touchAction).toBe("");

    // Switch AnnotationLayer to draw tool: idle draw overlay allows touch until pointerDown starts drawing
    rerender(
      <AnnotationLayer
        pageIndex={0}
        rotation={0}
        dimensions={{ width: 612, height: 792 }}
        zoom={1}
        activeTool="draw"
        toolSettings={defaultToolSettings}
        annotations={[]}
        selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
      />
    );
    const drawOverlay = document.querySelector(".cursor-crosshair") as HTMLElement;
    expect(drawOverlay.style.touchAction).toBe("");
    fireEvent.pointerDown(drawOverlay, { button: 0, clientX: 50, clientY: 50 });
    expect(drawOverlay.style.touchAction).toBe("none");
    fireEvent.pointerUp(drawOverlay, { clientX: 55, clientY: 55 });
    expect(drawOverlay.style.touchAction).toBe("");
  });
});
