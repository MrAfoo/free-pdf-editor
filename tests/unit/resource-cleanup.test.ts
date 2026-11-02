import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";

describe("Resource Disposal & Memory Lifecycle", () => {
  it("provides safe and idempotent resource destruction", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const bytes = await doc.save();

    const loaded = await loadPDFDocument(bytes);
    expect(loaded.pdfDocProxy).toBeDefined();
    expect(loaded.metadata.pageCount).toBe(1);

    // First destruction call
    await expect(loaded.destroy()).resolves.toBeUndefined();

    // Repeated destruction call is safe and idempotent
    await expect(loaded.destroy()).resolves.toBeUndefined();
  });

  it("cleans up resources when opening and replacing consecutive documents", async () => {
    const doc1 = await PDFDocument.create();
    doc1.addPage([612, 792]);
    const bytes1 = await doc1.save();

    const doc2 = await PDFDocument.create();
    doc2.addPage([612, 792]);
    doc2.addPage([612, 792]);
    const bytes2 = await doc2.save();

    const loaded1 = await loadPDFDocument(bytes1);
    expect(loaded1.metadata.pageCount).toBe(1);
    await loaded1.destroy();

    const loaded2 = await loadPDFDocument(bytes2);
    expect(loaded2.metadata.pageCount).toBe(2);
    await loaded2.destroy();
  });
});

