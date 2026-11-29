import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  insertBlankPage,
  duplicatePage,
  duplicatePageBundle,
  getPageUid,
  matchesPageKey,
} from "@/lib/pdf/page-operations";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { EditorSidebar } from "@/components/editor/sidebar";
import { EditorCanvasArea } from "@/components/editor/canvas-area";
import { defaultToolSettings } from "@/components/editor/toolbar";
import * as renderPdfModule from "@/lib/pdf/render-pdf";
import type { Annotation, PDFPageInfo, TextAnnotation } from "@/types/pdf";

async function buildSinglePagePdf(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText(text, { x: 50, y: 720, size: 16, font });
  return doc.save();
}

describe("P09 — Page Operations (insertBlankPage, duplicatePage, uid keying)", () => {
  const basePages: PDFPageInfo[] = [
    {
      uid: "orig-u0",
      sourceType: "original",
      pageIndex: 0,
      pageNumber: 1,
      rotation: 0,
      dimensions: { width: 500, height: 700 },
      isDeleted: false,
    },
    {
      uid: "orig-u1",
      sourceType: "original",
      pageIndex: 1,
      pageNumber: 2,
      rotation: 90,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
  ];

  it("inserts blank pages inheriting neighbor size with unique uids", () => {
    const afterFirst = insertBlankPage(basePages, 0);
    expect(afterFirst).toHaveLength(3);
    expect(afterFirst[1].sourceType).toBe("blank");
    expect(afterFirst[1].pageIndex).toBe(-1);
    expect(afterFirst[1].dimensions).toEqual({ width: 500, height: 700 });
    expect(afterFirst.map((p) => p.pageNumber)).toEqual([1, 2, 3]);

    const afterSecond = insertBlankPage(afterFirst, 1, { width: 400, height: 600 });
    expect(afterSecond).toHaveLength(4);
    expect(afterSecond[2].sourceType).toBe("blank");
    expect(afterSecond[2].dimensions).toEqual({ width: 400, height: 600 });
    expect(afterSecond[1].uid).not.toBe(afterSecond[2].uid);
  });

  it("duplicates pages and clones annotations/edits cleanly without cross-contamination", () => {
    const dupOnlyPages = duplicatePage(basePages, 1);
    expect(dupOnlyPages).toHaveLength(3);
    expect(dupOnlyPages[2].pageIndex).toBe(1);
    expect(dupOnlyPages[2].rotation).toBe(90);
    expect(dupOnlyPages[2].uid).not.toBe(dupOnlyPages[1].uid);

    const annotPage0: TextAnnotation = {
      id: "t1",
      type: "text",
      pageUid: "orig-u0",
      pageIndex: 0,
      x: 40,
      y: 600,
      width: 120,
      height: 20,
      text: "Shared before dup",
      fontSize: 12,
      color: "#000000",
      fontFamily: "Helvetica",
      createdAt: 1,
    };

    const bundled = duplicatePageBundle(
      {
        pages: basePages,
        annotations: [annotPage0],
        textEdits: [],
        imageEdits: [],
      },
      0
    );

    expect(bundled.pages).toHaveLength(3);
    expect(bundled.annotations).toHaveLength(2);
    expect(bundled.annotations[0].pageUid).toBe("orig-u0");
    expect(bundled.annotations[1].pageUid).toBe(bundled.newPageUid);
    expect(bundled.annotations[1].id).not.toBe(bundled.annotations[0].id);
    expect(matchesPageKey(bundled.annotations[1], bundled.pages[0])).toBe(false);
    expect(matchesPageKey(bundled.annotations[1], bundled.pages[1])).toBe(true);
  });

  it("exports two blank pages with separate annotations and duplicated edited pages cleanly, verified by reload", async () => {
    const originalBytes = await buildSinglePagePdf("Original Body");
    const loaded = await loadPDFDocument(originalBytes, { fileName: "base.pdf" });

    try {
      // Pages: [orig0, blank1, blank2]
      let workingPages = insertBlankPage(loaded.pages, 0);
      workingPages = insertBlankPage(workingPages, 1, { width: 420, height: 595 });

      const blank1Uid = getPageUid(workingPages[1]);
      const blank2Uid = getPageUid(workingPages[2]);

      const blank1Annot: Annotation = {
        id: "a-b1",
        type: "text",
        pageUid: blank1Uid,
        pageIndex: -1,
        x: 40,
        y: 500,
        width: 180,
        height: 24,
        text: "Alpha Blank Page",
        fontSize: 14,
        color: "#000000",
        fontFamily: "Helvetica",
        createdAt: 1,
      };
      const blank2Annot: Annotation = {
        id: "a-b2",
        type: "text",
        pageUid: blank2Uid,
        pageIndex: -1,
        x: 40,
        y: 450,
        width: 180,
        height: 24,
        text: "Beta Blank Page",
        fontSize: 14,
        color: "#000000",
        fontFamily: "Helvetica",
        createdAt: 2,
      };

      // Duplicate original page 0 and add an annotation only to the duplicate
      const bundled = duplicatePageBundle(
        {
          pages: workingPages,
          annotations: [blank1Annot, blank2Annot],
          textEdits: [],
          imageEdits: [],
        },
        0
      );

      const dupAnnot: Annotation = {
        id: "a-dup",
        type: "text",
        pageUid: bundled.newPageUid!,
        pageIndex: 0,
        x: 50,
        y: 650,
        width: 180,
        height: 24,
        text: "Duplicate Marker",
        fontSize: 14,
        color: "#000000",
        fontFamily: "Helvetica",
        createdAt: 3,
      };

      const exportedBytes = await exportModifiedPDF({
        originalBytes,
        pages: bundled.pages,
        annotations: [...bundled.annotations, dupAnnot],
      });

      const reloaded = await loadPDFDocument(exportedBytes, {
        fileName: "reloaded.pdf",
      });

      try {
        expect(reloaded.metadata.pageCount).toBe(4);
        expect(reloaded.pages[3].dimensions.width).toBeCloseTo(420, 1);
        expect(reloaded.pages[3].dimensions.height).toBeCloseTo(595, 1);

        const pageTexts: string[] = [];
        for (let p = 0; p < 4; p++) {
          const proxy = await reloaded.pdfDocProxy.getPage(p + 1);
          const extracted = await extractPageText(proxy, p);
          pageTexts.push(extracted.blocks.map((b) => b.text).join(" "));
          proxy.cleanup();
        }

        // Page 1: Original only
        expect(pageTexts[0]).toContain("Original Body");
        expect(pageTexts[0]).not.toContain("Duplicate Marker");
        // Page 2: Duplicate + its annotation
        expect(pageTexts[1]).toContain("Original Body");
        expect(pageTexts[1]).toContain("Duplicate Marker");
        // Page 3 & Page 4: Isolated blank pages
        expect(pageTexts[2]).toContain("Alpha Blank Page");
        expect(pageTexts[2]).not.toContain("Beta Blank Page");
        expect(pageTexts[3]).toContain("Beta Blank Page");
        expect(pageTexts[3]).not.toContain("Alpha Blank Page");
      } finally {
        await reloaded.destroy();
      }
    } finally {
      await loaded.destroy();
    }
  });
});

describe("P09 — Blank Page Rendering Guard (Sidebar & CanvasArea)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders blank page white in Sidebar and CanvasArea without calling pdfDocProxy.getPage out of range", async () => {
    const thumbSpy = vi
      .spyOn(renderPdfModule, "renderPageThumbnail")
      .mockResolvedValue("data:image/png;base64,PAGE1");
    const canvasSpy = vi
      .spyOn(renderPdfModule, "renderPDFPageToCanvas")
      .mockResolvedValue({ width: 612, height: 792 });

    const getPage = vi.fn().mockImplementation(async (num: number) => {
      if (num < 1 || num > 1) {
        throw new Error(`Out-of-range getPage(${num})`);
      }
      return { pageNumber: num, rotate: 0 };
    });

    const proxy = {
      numPages: 1,
      getPage,
    } as unknown as PDFDocumentProxy;

    const pages: PDFPageInfo[] = [
      {
        uid: "p-orig-0",
        sourceType: "original",
        pageIndex: 0,
        pageNumber: 1,
        rotation: 0,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
      {
        uid: "p-blank-1",
        sourceType: "blank",
        pageIndex: -1,
        pageNumber: 2,
        rotation: 0,
        dimensions: { width: 612, height: 792 },
        isDeleted: false,
      },
    ];

    render(
      <EditorSidebar
        isOpen={true}
        onClose={vi.fn()}
        pdfDocProxy={proxy}
        pages={pages}
        selectedPageIndex={1}
        onSelectPage={vi.fn()}
        onInsertBlankPage={vi.fn()}
        onDuplicatePage={vi.fn()}
        onExtractPages={vi.fn()}
      />
    );

    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(screen.getByTestId("blank-thumbnail-2")).toBeTruthy();
    expect(thumbSpy).toHaveBeenCalledTimes(1);
    expect(thumbSpy).toHaveBeenCalledWith(proxy, 1, 360, 0);

    const { container } = render(
      <EditorCanvasArea
        document={{ id: "d1", name: "doc.pdf", size: 100, pageCount: 1 }}
        pdfDocProxy={proxy}
        rawBytes={new Uint8Array([37, 80, 68, 70])}
        pages={pages}
        selectedPageIndex={1}
        zoom={1}
        fitToWidth={false}
        activeTool="select"
        toolSettings={defaultToolSettings}
        annotations={[]}
        selectedAnnotationId={null}
        onSelectAnnotation={vi.fn()}
        onAddAnnotation={vi.fn()}
        onUpdateAnnotation={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onPageChange={vi.fn()}
        onFileSelect={vi.fn()}
      />
    );

    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    // Never called getPage(2) or renderPDFPageToCanvas for the blank page
    expect(getPage).not.toHaveBeenCalled();
    expect(canvasSpy).not.toHaveBeenCalled();
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.style.width).toBe("612px");
    expect(canvas.style.height).toBe("792px");
  });
});

describe("P09 — EditorPage Integration (Insert Blank, Duplicate, Extract, Undo/Redo)", () => {
  it("supports sidebar Insert Blank, Duplicate, Extract, and full Undo/Redo", async () => {
    vi.restoreAllMocks();
    const saveFileModule = await import("@/lib/pdf/save-file");
    const workerClientModule = await import("@/lib/pdf/worker-client");
    const loadPdfModule = await import("@/lib/pdf/load-pdf");
    const textExtModule = await import("@/lib/pdf/text-extraction");
    const editingEngineModule = await import("@/lib/pdf/editing-engine");
    const EditorPage = (await import("@/app/editor/page")).default;

    const proxy = {
      numPages: 1,
      getPage: vi.fn().mockResolvedValue({ pageNumber: 1, rotate: 0 }),
      destroy: vi.fn().mockResolvedValue(undefined),
    } as unknown as PDFDocumentProxy;

    vi.spyOn(loadPdfModule, "loadPDFDocument").mockResolvedValue({
      metadata: { id: "doc-p09", name: "deck.pdf", size: 500, pageCount: 1 },
      pages: [
        {
          uid: "orig-u-0",
          sourceType: "original",
          pageIndex: 0,
          pageNumber: 1,
          rotation: 0,
          dimensions: { width: 612, height: 792 },
          isDeleted: false,
        },
      ],
      rawBytes: new Uint8Array([37, 80, 68, 70]),
      pdfDocProxy: proxy,
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    vi.spyOn(renderPdfModule, "renderPageThumbnail").mockResolvedValue(
      "data:image/png;base64,T1"
    );
    vi.spyOn(renderPdfModule, "renderPDFPageToCanvas").mockResolvedValue({
      width: 612,
      height: 792,
    });
    vi.spyOn(textExtModule, "extractPageText").mockResolvedValue({
      pageIndex: 0,
      pageNumber: 1,
      items: [],
      blocks: [],
    });
    vi.spyOn(editingEngineModule, "analyzePageContent").mockResolvedValue({
      capabilitiesByBlockId: {},
      images: [],
    });
    const exportSpy = vi
      .spyOn(workerClientModule, "runExportModifiedPDF")
      .mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const saveSpy = vi
      .spyOn(saveFileModule, "savePdfBytes")
      .mockResolvedValue({
        saved: true,
        cancelled: false,
        filename: "deck-extracted.pdf",
      });

    const { container } = render(<EditorPage />);
    const input = container.querySelector(
      'input[accept=".pdf,application/pdf"]'
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(["%PDF-1.4"], "deck.pdf", { type: "application/pdf" })],
      },
    });
    await screen.findByText("deck.pdf");

    // 1. Insert Blank Page
    fireEvent.click(screen.getByRole("button", { name: "Insert Blank Page" }));
    expect(screen.getByText("Pages (2)")).toBeTruthy();
    expect(screen.getByText("Page 2 (Blank)")).toBeTruthy();

    // 2. Duplicate Blank Page -> 3 pages
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Page" }));
    expect(screen.getByText("Pages (3)")).toBeTruthy();
    expect(screen.getByText("Page 3 (Blank)")).toBeTruthy();

    // 3. Extract Page 1 & Page 3 using checkboxes
    fireEvent.click(screen.getByLabelText("Select page 1 for extraction"));
    fireEvent.click(screen.getByLabelText("Select page 3 for extraction"));
    fireEvent.click(screen.getByRole("button", { name: "Extract Selected Pages" }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "deck-extracted.pdf"
      );
    });
    const exportedPagesArg = exportSpy.mock.calls[0][0].pages;
    expect(exportedPagesArg).toHaveLength(2);
    expect(exportedPagesArg[0].sourceType).toBe("original");
    expect(exportedPagesArg[1].sourceType).toBe("blank");

    // 4. Undo duplicate & blank insertion -> back to Pages (1), then Redo
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Pages (2)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Pages (1)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText("Pages (2)")).toBeTruthy();
  }, 20000);
});
