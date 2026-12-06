import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { analyzePageContent, bytesToLatin1, extractPageContentStreamBytes } from "@/lib/pdf/editing-engine";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";

const CORPUS_DIR = path.join(process.cwd(), "tests", "corpus");

const EXPECTED_FAILURES: Record<string, RegExp> = {
  "encrypted-password-corpus123.pdf": /encrypted|password/i,
  "broken-truncated.pdf": /corrupt|malformed|recognized pdf|invalid/i,
};

function getCorpusPdfFiles(): string[] {
  if (!fs.existsSync(CORPUS_DIR)) return [];
  return fs
    .readdirSync(CORPUS_DIR)
    .filter((f) => f.toLowerCase().endsWith(".pdf"))
    .sort();
}

const corpusFiles = getCorpusPdfFiles();

describe("Corpus PDF Regression Suite (tests/corpus/*.pdf)", () => {
  if (corpusFiles.length === 0) {
    it.skip("skips gracefully when tests/corpus/ contains no .pdf files", () => {});
    return;
  }

  for (const fileName of corpusFiles) {
    const expectedErrorPattern = EXPECTED_FAILURES[fileName];

    if (expectedErrorPattern) {
      it(`fails cleanly with a typed error on expected-failure fixture: ${fileName}`, async () => {
        const filePath = path.join(CORPUS_DIR, fileName);
        const bytes = new Uint8Array(fs.readFileSync(filePath));

        let caught: unknown = null;
        try {
          const loaded = await loadPDFDocument(bytes, { fileName });
          await loaded.destroy();
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(Error);
        expect((caught as Error).message).toMatch(expectedErrorPattern);
      });
      continue;
    }

    it(
      `loads, extracts text, analyzes content, and survives no-op export: ${fileName}`,
      async () => {
        const filePath = path.join(CORPUS_DIR, fileName);
        const bytes = new Uint8Array(fs.readFileSync(filePath));

        const loaded = await loadPDFDocument(bytes, { fileName });
        try {
          expect(loaded.metadata.pageCount).toBeGreaterThan(0);
          expect(loaded.pages.length).toBe(loaded.metadata.pageCount);

          // Extract text across all pages without throwing
          const numPages = loaded.metadata.pageCount;
          const sampledAnalysisIndices =
            numPages <= 15
              ? Array.from({ length: numPages }, (_, i) => i)
              : Array.from(
                  new Set([
                    0,
                    1,
                    2,
                    6,
                    Math.floor(numPages / 2),
                    numPages - 1,
                  ])
                ).filter((idx) => idx >= 0 && idx < numPages);

          const blocksByPage = new Map<
            number,
            Awaited<ReturnType<typeof extractPageText>>["blocks"]
          >();

          for (let pageIdx = 0; pageIdx < numPages; pageIdx++) {
            const pageProxy = await loaded.pdfDocProxy.getPage(pageIdx + 1);
            try {
              const extracted = await extractPageText(pageProxy, pageIdx);
              expect(extracted.pageNumber).toBe(pageIdx + 1);
              expect(Array.isArray(extracted.blocks)).toBe(true);
              if (sampledAnalysisIndices.includes(pageIdx)) {
                blocksByPage.set(pageIdx, extracted.blocks);
              }
            } finally {
              pageProxy.cleanup();
            }
          }

          // Analyze page content-stream capabilities & images on sampled/all pages
          for (const pageIdx of sampledAnalysisIndices) {
            const analysis = await analyzePageContent(
              loaded.rawBytes,
              pageIdx,
              blocksByPage.get(pageIdx) ?? []
            );
            expect(analysis).toBeDefined();
            expect(analysis.capabilitiesByBlockId).toBeDefined();
            expect(Array.isArray(analysis.images)).toBe(true);
          }

          // Perform a no-op export and verify exported PDF reopens cleanly with matching page count
          const exportedBytes = await exportModifiedPDF({
            originalBytes: loaded.rawBytes,
            pages: loaded.pages,
            annotations: [],
            textEdits: [],
            imageEdits: [],
          });
          expect(exportedBytes.byteLength).toBeGreaterThan(0);

          const reopened = await loadPDFDocument(exportedBytes, {
            fileName: `reopened-${fileName}`,
          });
          try {
            expect(reopened.metadata.pageCount).toBe(loaded.metadata.pageCount);
          } finally {
            await reopened.destroy();
          }
        } finally {
          await loaded.destroy();
        }
      },
      30000
    );
  }

  it("edits and deletes lines fragmented across embedded fonts and text objects", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage();
    const regular = await source.embedFont(StandardFonts.Helvetica);
    const bold = await source.embedFont(StandardFonts.HelveticaBold);
    const size = 12;
    page.drawText("Mixed ", { x: 50, y: 700, size, font: regular });
    page.drawText("fonts", {
      x: 50 + regular.widthOfTextAtSize("Mixed ", size),
      y: 700,
      size,
      font: bold,
    });
    page.drawText("Adjacent line", { x: 50, y: 680, size, font: regular });
    let x = 50;
    for (const glyph of "A line split into more than thirty-two text objects.") {
      page.drawText(glyph, { x, y: 660, size, font: regular });
      x += regular.widthOfTextAtSize(glyph, size);
    }
    const bytes = await source.save();
    const loaded = await loadPDFDocument(bytes);
    try {
      const { blocks } = await extractPageText(await loaded.pdfDocProxy.getPage(1), 0);
      const [firstLine, nextLine] = blocks;
      const longLine = blocks.reduce((longest, block) =>
        block.text.length > longest.text.length ? block : longest
      );
      const { capabilitiesByBlockId } = await analyzePageContent(bytes, 0, blocks);
      expect(blocks.every(({ bounds }) => Number.isFinite(bounds.y) && bounds.height > 0)).toBe(true);
      expect(capabilitiesByBlockId[firstLine.id].mode).toBe("delete_move_only");
      expect(capabilitiesByBlockId[longLine.id].canDelete).toBe(true);
      expect(capabilitiesByBlockId[longLine.id].location!.matchedOps.length).toBeGreaterThan(32);

      const replacement = "Edited line";
      const exported = await exportModifiedPDF({
        originalBytes: bytes,
        pages: loaded.pages,
        annotations: [{
          id: "white-stroke",
          type: "draw",
          pageIndex: 0,
          x: 100,
          y: 100,
          width: 20,
          height: 10,
          points: [{ x: 100, y: 100 }, { x: 120, y: 110 }],
          strokeColor: "#ffffff",
          strokeWidth: 3,
          createdAt: 0,
        }],
        textEdits: [firstLine, longLine].map((block) => ({
          id: block.id,
          blockId: block.id,
          pageIndex: 0,
          originalBlock: block,
          currentText: block === firstLine ? replacement : block.text,
          currentBounds: block.bounds,
          deltaX: 0,
          deltaY: 0,
          isDeleted: block === longLine,
          updatedAt: 0,
          style: block === firstLine ? { fontFamily: "Helvetica" } : undefined,
        })),
      });
      const output = await PDFDocument.load(exported);
      const outputContents = bytesToLatin1(extractPageContentStreamBytes(output.getPage(0).node));
      expect(outputContents).toMatch(/1 1 1 RG\s+3 w\s+\[\] 0 d\s+100 100 m[\s\S]*?120 110 l\s+S/);
      const reopened = await loadPDFDocument(exported);
      try {
        const result = await extractPageText(await reopened.pdfDocProxy.getPage(1), 0);
        expect(result.blocks.map((block) => block.text)).toEqual(
          blocks.flatMap((block) => {
            if (block === firstLine) return [replacement];
            if (block === longLine) return [];
            return [block.text];
          })
        );
        expect(result.blocks[1].bounds.y).toBeCloseTo(nextLine.bounds.y, 1);
      } finally {
        await reopened.destroy();
      }
    } finally {
      await loaded.destroy();
    }
  });
});
