import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { searchDocumentText } from "@/lib/pdf/search";
import { SearchBar } from "@/components/editor/search-bar";
import { SearchHighlightLayer } from "@/components/editor/search-highlight-layer";
import type { ExistingTextEdit } from "@/types/pdf";

describe("P04 — searchDocumentText", () => {
  it("finds matches across multiple pages and multi-item lines, escapes regex chars, and respects caseSensitive & wholeWord", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const page1 = doc.addPage([612, 792]);
    page1.drawText("Invoice", { x: 50, y: 700, size: 14, font, color: rgb(0, 0, 0) });
    page1.drawText("total: $10.00 (v1.2)", {
      x: 110,
      y: 700,
      size: 14,
      font,
      color: rgb(0, 0, 0),
    });

    const page2 = doc.addPage([612, 792]);
    page2.drawText("cat caterpillar Cat", {
      x: 60,
      y: 680,
      size: 12,
      font,
      color: rgb(0, 0, 0),
    });

    const bytes = new Uint8Array(await doc.save());
    const loaded = await loadPDFDocument(bytes, { fileName: "search-sample.pdf" });

    try {
      // Literal regex metacharacters: "$10.00 (v1.2)"
      const literalRes = await searchDocumentText(
        loaded.pdfDocProxy,
        "$10.00 (v1.2)",
        [],
        { pagesOrder: loaded.pages }
      );
      expect(literalRes.totalCount).toBe(1);
      expect(literalRes.matches[0].pageNumber).toBe(1);
      expect(literalRes.matches[0].rect.width).toBeGreaterThan(20);

      // Multi-item line span ("Invoice total")
      const multiItemRes = await searchDocumentText(
        loaded.pdfDocProxy,
        "Invoice total",
        [],
        { pagesOrder: loaded.pages }
      );
      expect(multiItemRes.totalCount).toBe(1);
      expect(multiItemRes.matches[0].pageIndex).toBe(0);

      // Case-insensitive whole word on page 2 ("cat" matches "cat" and "Cat", NOT "caterpillar")
      const wholeInsensitive = await searchDocumentText(
        loaded.pdfDocProxy,
        "cat",
        [],
        { wholeWord: true, caseSensitive: false, pagesOrder: loaded.pages }
      );
      expect(wholeInsensitive.totalCount).toBe(2);
      expect(wholeInsensitive.matches.every((m) => m.pageNumber === 2)).toBe(true);

      // Case-sensitive whole word ("Cat" matches only 1)
      const wholeSensitive = await searchDocumentText(
        loaded.pdfDocProxy,
        "Cat",
        [],
        { wholeWord: true, caseSensitive: true, pagesOrder: loaded.pages }
      );
      expect(wholeSensitive.totalCount).toBe(1);
      expect(wholeSensitive.matches[0].text).toBe("Cat");

      // Empty query returns zero matches
      const emptyRes = await searchDocumentText(loaded.pdfDocProxy, "", []);
      expect(emptyRes.totalCount).toBe(0);
    } finally {
      await loaded.destroy();
    }
  });

  it("reflects deleted and replaced textEdits accurately and supports AbortSignal cancellation", async () => {
    const mockPageProxy = {
      getTextContent: vi.fn(async () => ({
        styles: { F1: { ascent: 0.75, descent: -0.25 } },
        items: [
          {
            str: "Original Alpha Line",
            fontName: "F1",
            transform: [12, 0, 0, 12, 50, 700],
            width: 140,
            height: 12,
            dir: "ltr",
            hasEOL: true,
          },
          {
            str: "Removed Secret Line",
            fontName: "F1",
            transform: [12, 0, 0, 12, 50, 650],
            width: 150,
            height: 12,
            dir: "ltr",
            hasEOL: true,
          },
        ],
      })),
      cleanup: vi.fn(),
    } as unknown as PDFPageProxy;

    const mockProxy = {
      numPages: 1,
      getPage: vi.fn(async () => mockPageProxy),
    } as unknown as PDFDocumentProxy;

    const textEdits: ExistingTextEdit[] = [
      {
        id: "e1",
        blockId: "p0-b0",
        pageIndex: 0,
        originalBlock: {
          id: "p0-b0",
          pageIndex: 0,
          pageNumber: 1,
          text: "Original Alpha Line",
          bounds: { x: 50, y: 697, width: 140, height: 12 },
          style: { fontName: "F1", fontFamily: "Helvetica", fontSize: 12 },
          items: [],
        },
        currentText: "Replaced Beta Line",
        currentBounds: { x: 50, y: 697, width: 140, height: 12 },
        deltaX: 0,
        deltaY: 0,
        isDeleted: false,
        updatedAt: 1,
      },
      {
        id: "e2",
        blockId: "p0-b1",
        pageIndex: 0,
        originalBlock: {
          id: "p0-b1",
          pageIndex: 0,
          pageNumber: 1,
          text: "Removed Secret Line",
          bounds: { x: 50, y: 647, width: 150, height: 12 },
          style: { fontName: "F1", fontFamily: "Helvetica", fontSize: 12 },
          items: [],
        },
        currentText: "",
        currentBounds: { x: 50, y: 647, width: 150, height: 12 },
        deltaX: 0,
        deltaY: 0,
        isDeleted: true,
        updatedAt: 2,
      },
    ];

    // Old text & deleted text no longer match
    expect((await searchDocumentText(mockProxy, "Alpha", textEdits)).totalCount).toBe(0);
    expect((await searchDocumentText(mockProxy, "Secret", textEdits)).totalCount).toBe(0);

    // Replaced text matches cleanly
    const betaRes = await searchDocumentText(mockProxy, "Beta", textEdits);
    expect(betaRes.totalCount).toBe(1);
    expect(betaRes.matches[0].text).toBe("Beta");

    // Aborted search stops early cleanly
    const controller = new AbortController();
    controller.abort();
    const abortedRes = await searchDocumentText(mockProxy, "Line", textEdits, {
      signal: controller.signal,
    });
    expect(abortedRes.aborted).toBe(true);
  });
});

describe("P04 — SearchBar & SearchHighlightLayer UI", () => {
  it("handles SearchBar Enter / Shift+Enter, button Next/Prev, toggles, and Esc close", () => {
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onClose = vi.fn();
    const onToggleCase = vi.fn();
    const onToggleWord = vi.fn();

    render(
      <SearchBar
        open={true}
        query="test"
        onQueryChange={vi.fn()}
        caseSensitive={false}
        onToggleCaseSensitive={onToggleCase}
        wholeWord={true}
        onToggleWholeWord={onToggleWord}
        matchesCount={5}
        activeMatchIndex={1}
        isSearching={false}
        onNext={onNext}
        onPrev={onPrev}
        onClose={onClose}
      />
    );

    expect(screen.getByText("Match 2 of 5")).toBeTruthy();

    const input = screen.getByLabelText("Search text in document");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(onPrev).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Match case"));
    expect(onToggleCase).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Match whole word"));
    expect(onToggleWord).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders yellow and active orange highlights scaled and rotated correctly", () => {
    render(
      <SearchHighlightLayer
        matches={[
          {
            id: "m0",
            viewPageIndex: 0,
            pageIndex: 0,
            pageNumber: 1,
            blockId: "b0",
            rect: { x: 100, y: 600, width: 80, height: 14 },
            text: "first",
            context: "first match",
            matchIndex: 0,
          },
          {
            id: "m1",
            viewPageIndex: 0,
            pageIndex: 0,
            pageNumber: 1,
            blockId: "b1",
            rect: { x: 100, y: 500, width: 90, height: 14 },
            text: "second",
            context: "second match",
            matchIndex: 1,
          },
        ]}
        activeMatchId="m1"
        dimensions={{ width: 612, height: 792 }}
        rotation={90}
        zoom={1.5}
      />
    );

    const m0 = screen.getByTestId("search-match-0");
    const m1 = screen.getByTestId("search-match-1");
    expect(m0.getAttribute("data-active")).toBe("false");
    expect(m0.className).toContain("bg-yellow-300/45");
    expect(m1.getAttribute("data-active")).toBe("true");
    expect(m1.className).toContain("bg-orange-400/55");
    // At 90° rotation and 1.5x zoom, PDF width/height swap for rect screen dimensions
    expect(m1.style.width).toBe("21px");
    expect(m1.style.height).toBe("135px");
  });
});
