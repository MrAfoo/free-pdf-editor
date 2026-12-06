import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { PDFDocument, PDFDict, PDFName, PDFString, PDFNumber } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import {
  extractPdfOutline,
  resolveOutlineTargetPageIndex,
  sanitizeBookmarkUrl,
  MAX_OUTLINE_DEPTH,
} from "@/lib/pdf/outline";
import { reorderPages, deletePage } from "@/lib/pdf/page-operations";
import * as renderPdfModule from "@/lib/pdf/render-pdf";
import { EditorSidebar } from "@/components/editor/sidebar";
import { OutlineTree } from "@/components/editor/outline-tree";
import type { PDFPageInfo } from "@/types/pdf";

/**
 * Helper to create a real multi-page PDF with a nested outline tree using pdf-lib.
 * Structure:
 *  - Chapter 1 (page 0)
 *    - Section 1.1 (page 1)
 *      - Subsection 1.1.1 (page 2)
 *  - Chapter 2 (page 3)
 */
async function buildPdfWithNestedOutline(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Page ${i + 1}`, { x: 50, y: 700, size: 16 });
  }

  const context = doc.context;
  const pageRefs = doc.getPages().map((p) => p.ref);

  const outlinesRef = context.nextRef();
  const ch1Ref = context.nextRef();
  const sec11Ref = context.nextRef();
  const sub111Ref = context.nextRef();
  const ch2Ref = context.nextRef();

  const makeDest = (pageRef: (typeof pageRefs)[number]) =>
    context.obj([pageRef, PDFName.of("XYZ"), null, null, null]);

  const sub111Dict = context.obj({
    Title: PDFString.of("Subsection 1.1.1"),
    Parent: sec11Ref,
    Dest: makeDest(pageRefs[2]),
  });

  const sec11Dict = context.obj({
    Title: PDFString.of("Section 1.1"),
    Parent: ch1Ref,
    First: sub111Ref,
    Last: sub111Ref,
    Count: PDFNumber.of(1),
    Dest: makeDest(pageRefs[1]),
  });

  const ch1Dict = context.obj({
    Title: PDFString.of("Chapter 1"),
    Parent: outlinesRef,
    Next: ch2Ref,
    First: sec11Ref,
    Last: sec11Ref,
    Count: PDFNumber.of(2),
    Dest: makeDest(pageRefs[0]),
  });

  const ch2Dict = context.obj({
    Title: PDFString.of("Chapter 2"),
    Parent: outlinesRef,
    Prev: ch1Ref,
    Dest: makeDest(pageRefs[3]),
  });

  const outlinesDict = context.obj({
    Type: PDFName.of("Outlines"),
    First: ch1Ref,
    Last: ch2Ref,
    Count: PDFNumber.of(4),
  });

  context.assign(sub111Ref, sub111Dict);
  context.assign(sec11Ref, sec11Dict);
  context.assign(ch1Ref, ch1Dict);
  context.assign(ch2Ref, ch2Dict);
  context.assign(outlinesRef, outlinesDict);

  (doc.catalog as PDFDict).set(PDFName.of("Outlines"), outlinesRef);

  return doc.save();
}

function makePages(count: number): PDFPageInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    pageIndex: i,
    pageNumber: i + 1,
    rotation: 0,
    dimensions: { width: 612, height: 792 },
    isDeleted: false,
  }));
}

function getTreeDepth(items: Awaited<ReturnType<typeof extractPdfOutline>>): number {
  if (items.length === 0) return 0;
  let max = 1;
  for (const item of items) {
    if (item.children.length > 0) {
      max = Math.max(max, 1 + getTreeDepth(item.children));
    }
  }
  return max;
}

describe("P05 — lib/pdf/outline.ts", () => {
  it("extracts nested outlines and page indices from a pdf-lib generated PDF", async () => {
    const bytes = await buildPdfWithNestedOutline();
    const loaded = await loadPDFDocument(bytes, { fileName: "outlined.pdf" });

    try {
      const outline = await extractPdfOutline(loaded.pdfDocProxy);
      expect(outline).toHaveLength(2);

      expect(outline[0].title).toBe("Chapter 1");
      expect(outline[0].originalPageIndex).toBe(0);
      expect(outline[0].children).toHaveLength(1);

      expect(outline[0].children[0].title).toBe("Section 1.1");
      expect(outline[0].children[0].originalPageIndex).toBe(1);
      expect(outline[0].children[0].children).toHaveLength(1);

      expect(outline[0].children[0].children[0].title).toBe("Subsection 1.1.1");
      expect(outline[0].children[0].children[0].originalPageIndex).toBe(2);

      expect(outline[1].title).toBe("Chapter 2");
      expect(outline[1].originalPageIndex).toBe(3);
    } finally {
      await loaded.destroy();
    }
  });

  it("caps nesting depth at 12 levels and guards against cycles", async () => {
    // Deep tree of 16 levels
    let deepest: Record<string, unknown> = {
      title: "Level 16",
      dest: [0],
      items: [],
    };
    for (let lvl = 15; lvl >= 1; lvl--) {
      deepest = {
        title: `Level ${lvl}`,
        dest: [0],
        items: [deepest],
      };
    }

    // Cyclic tree
    const cycleRoot: Record<string, unknown> = {
      title: "Cycle Root",
      dest: [0],
      items: [],
    };
    const cycleChild: Record<string, unknown> = {
      title: "Cycle Child",
      dest: [1],
      items: [cycleRoot],
    };
    cycleRoot.items = [cycleChild];

    const fakeProxy = {
      getOutline: async () => [deepest, cycleRoot],
      getDestination: async () => null,
      getPageIndex: async () => 0,
    } as unknown as PDFDocumentProxy;

    const result = await extractPdfOutline(fakeProxy);
    expect(getTreeDepth([result[0]])).toBe(MAX_OUTLINE_DEPTH);
    expect(result[1].title).toBe("Cycle Root");
    expect(result[1].children).toHaveLength(1);
    expect(result[1].children[0].title).toBe("Cycle Child");
    expect(result[1].children[0].children).toHaveLength(0);
  });

  it("allows only http/https/mailto URLs and blocks unsafe schemes", () => {
    expect(sanitizeBookmarkUrl("https://example.com/docs")).toEqual({
      safeUrl: "https://example.com/docs",
      isExternal: true,
      isUnsafe: false,
    });
    expect(sanitizeBookmarkUrl("mailto:support@example.com")).toEqual({
      safeUrl: "mailto:support@example.com",
      isExternal: true,
      isUnsafe: false,
    });
    expect(sanitizeBookmarkUrl("javascript:alert(1)")).toEqual({
      safeUrl: null,
      isExternal: true,
      isUnsafe: true,
    });
    expect(sanitizeBookmarkUrl(null, "javascript:void(0)")).toEqual({
      safeUrl: null,
      isExternal: true,
      isUnsafe: true,
    });
  });

  it("resolves destination pages dynamically across reordered and deleted pages", () => {
    const initial = makePages(3); // original indices: [0, 1, 2]
    const reordered = reorderPages(initial, 2, 0); // original indices now at view [0->2, 1->0, 2->1]

    expect(resolveOutlineTargetPageIndex(2, reordered)).toBe(0);
    expect(resolveOutlineTargetPageIndex(0, reordered)).toBe(1);
    expect(resolveOutlineTargetPageIndex(1, reordered)).toBe(2);

    const afterDelete = deletePage(reordered, 0); // removes original page 2
    expect(resolveOutlineTargetPageIndex(2, afterDelete)).toBeNull();
    expect(resolveOutlineTargetPageIndex(0, afterDelete)).toBe(0);
  });
});

describe("P05 — EditorSidebar Bookmarks tab & OutlineTree", () => {
  let thumbSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    thumbSpy = vi
      .spyOn(renderPdfModule, "renderPageThumbnail")
      .mockImplementation(async (_proxy, pageNumber) => `data:image/png;base64,p${pageNumber}`);
  });

  afterEach(() => {
    thumbSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it("shows empty state when document has no outline and preserves cached thumbnails across tab switches", async () => {
    const pages = makePages(2);
    const proxy = {
      numPages: 2,
      getOutline: vi.fn().mockResolvedValue(null),
    } as unknown as PDFDocumentProxy;

    render(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={proxy}
        pages={pages}
        selectedPageIndex={0}
        onSelectPage={vi.fn()}
      />
    );

    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(screen.getByAltText("Page 1 thumbnail")).toBeTruthy();
    const initialRenderCalls = thumbSpy.mock.calls.length;
    expect(initialRenderCalls).toBe(2);

    // Switch to Bookmarks tab
    fireEvent.click(screen.getByRole("tab", { name: /bookmarks/i }));
    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    expect(screen.getByText("No Bookmarks")).toBeTruthy();

    // Switch back to Thumbnails tab -> cached thumbnails retained without extra render calls
    fireEvent.click(screen.getByRole("tab", { name: /thumbnails/i }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByAltText("Page 1 thumbnail")).toBeTruthy();
    expect(thumbSpy.mock.calls.length).toBe(initialRenderCalls);
  });

  it("navigates to reordered page index and disables bookmarks for deleted pages", async () => {
    const initialPages = makePages(3);
    const reorderedPages = reorderPages(initialPages, 2, 0); // [orig 2, orig 0, orig 1]
    const onSelectPage = vi.fn();

    const ref0 = { num: 10, gen: 0 };
    const ref1 = { num: 11, gen: 0 };
    const ref2 = { num: 12, gen: 0 };
    const proxy = {
      numPages: 3,
      getOutline: vi.fn().mockResolvedValue([
        { title: "Intro", bold: false, italic: false, dest: [ref0], url: null, items: [] },
        { title: "Middle", bold: false, italic: false, dest: [ref1], url: null, items: [] },
        { title: "Appendix", bold: false, italic: false, dest: [ref2], url: null, items: [] },
      ]),
      getDestination: vi.fn().mockResolvedValue(null),
      getPageIndex: vi.fn().mockImplementation(async (ref) => {
        if (ref === ref0) return 0;
        if (ref === ref1) return 1;
        if (ref === ref2) return 2;
        return 0;
      }),
    } as unknown as PDFDocumentProxy;

    const { rerender } = render(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={proxy}
        pages={reorderedPages}
        selectedPageIndex={1}
        onSelectPage={onSelectPage}
      />
    );

    await act(async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });

    fireEvent.click(screen.getByRole("tab", { name: /bookmarks/i }));
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });

    // Clicking Appendix (orig page 2) should jump to current view index 0
    fireEvent.click(screen.getByText("Appendix"));
    expect(onSelectPage).toHaveBeenCalledWith(0);

    // Clicking Intro (orig page 0) should jump to current view index 1
    fireEvent.click(screen.getByText("Intro"));
    expect(onSelectPage).toHaveBeenCalledWith(1);

    // Now delete view index 0 (orig page 2 = Appendix)
    const afterDelete = deletePage(reorderedPages, 0);
    rerender(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={proxy}
        pages={afterDelete}
        selectedPageIndex={0}
        onSelectPage={onSelectPage}
      />
    );

    onSelectPage.mockClear();
    const appendixItem = screen.getByText("Appendix").closest("[role='treeitem']") as HTMLElement;
    expect(appendixItem.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Deleted")).toBeTruthy();

    fireEvent.click(appendixItem);
    expect(onSelectPage).not.toHaveBeenCalled();
  });

  it("supports keyboard tree navigation (ArrowLeft/Right/Down/Enter) and safe external URL click without auto-navigating", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const onSelectPage = vi.fn();
    const pages = makePages(3);

    render(
      <OutlineTree
        items={[
          {
            id: "n1",
            title: "Part One",
            bold: true,
            italic: false,
            originalPageIndex: 0,
            url: null,
            isExternalUrl: false,
            unsafeExternalUrl: false,
            children: [
              {
                id: "n1-1",
                title: "Child Topic",
                bold: false,
                italic: false,
                originalPageIndex: 2,
                url: null,
                isExternalUrl: false,
                unsafeExternalUrl: false,
                children: [],
              },
            ],
          },
          {
            id: "n2",
            title: "Docs Link",
            bold: false,
            italic: false,
            originalPageIndex: null,
            url: "https://example.com",
            isExternalUrl: true,
            unsafeExternalUrl: false,
            children: [],
          },
          {
            id: "n3",
            title: "Bad Link",
            bold: false,
            italic: false,
            originalPageIndex: null,
            url: null,
            isExternalUrl: true,
            unsafeExternalUrl: true,
            children: [],
          },
        ]}
        pages={pages}
        selectedPageIndex={0}
        onSelectPage={onSelectPage}
      />
    );

    // Must never auto-navigate on mount
    expect(openSpy).not.toHaveBeenCalled();

    const partOne = screen.getByText("Part One").closest("[role='treeitem']") as HTMLElement;
    expect(partOne.getAttribute("aria-expanded")).toBe("true");

    // ArrowLeft collapses Part One
    fireEvent.keyDown(partOne, { key: "ArrowLeft" });
    expect(partOne.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Child Topic")).toBeNull();

    // ArrowRight expands Part One back
    fireEvent.keyDown(partOne, { key: "ArrowRight" });
    expect(partOne.getAttribute("aria-expanded")).toBe("true");
    const childTopic = screen.getByText("Child Topic").closest("[role='treeitem']") as HTMLElement;

    // ArrowDown moves focus to child, Enter selects page 2
    fireEvent.keyDown(partOne, { key: "ArrowDown" });
    expect(document.activeElement).toBe(childTopic);
    fireEvent.keyDown(childTopic, { key: "Enter" });
    expect(onSelectPage).toHaveBeenCalledWith(2);

    // Explicit click on safe external URL opens in new tab
    fireEvent.click(screen.getByText("Docs Link"));
    expect(openSpy).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer");

    // Blocked unsafe URL is disabled and never opens
    openSpy.mockClear();
    const badLink = screen.getByText("Bad Link").closest("[role='treeitem']") as HTMLElement;
    expect(badLink.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(badLink);
    expect(openSpy).not.toHaveBeenCalled();
  });
});
