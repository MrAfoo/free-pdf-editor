import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { analyzePageContent } from "@/lib/pdf/editing-engine";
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
});
