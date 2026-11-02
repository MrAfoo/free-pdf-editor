import { describe, it, expect } from "vitest";
import {
  validatePdfFile,
  validateImageFile,
  validatePageCount,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MAX_PAGE_COUNT,
} from "@/lib/validation/file-validation";

describe("File Validation", () => {
  it("rejects null or missing files", () => {
    // @ts-expect-error testing null file
    const result = validatePdfFile(null);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/no file was provided/i);
  });

  it("rejects 0-byte empty files", () => {
    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    const result = validatePdfFile(emptyFile);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/file is empty/i);
  });

  it("rejects non-PDF extensions", () => {
    const txtFile = new File(["some text content"], "document.docx", {
      type: "application/pdf",
    });
    const result = validatePdfFile(txtFile);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/only files ending with .pdf/i);
  });

  it("rejects files exceeding max size limit", () => {
    const largeFile = new File(["content"], "oversized.pdf", {
      type: "application/pdf",
    });
    // mock size
    Object.defineProperty(largeFile, "size", {
      value: DEFAULT_MAX_FILE_SIZE_BYTES + 100,
    });

    const result = validatePdfFile(largeFile);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/exceeds the 50 MB limit/i);
  });

  it("accepts valid PDF files within size limit", () => {
    const validFile = new File(["%PDF-1.4 sample content"], "sample.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(validFile, "size", { value: 1024 * 100 }); // 100 KB

    const result = validatePdfFile(validFile);
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("validates supported image formats for image conversion", () => {
    const jpgFile = new File(["image data"], "photo.jpg", {
      type: "image/jpeg",
    });
    Object.defineProperty(jpgFile, "size", { value: 1024 });

    const pngFile = new File(["image data"], "photo.png", {
      type: "image/png",
    });
    Object.defineProperty(pngFile, "size", { value: 1024 });

    const txtFile = new File(["txt data"], "notes.txt", {
      type: "text/plain",
    });
    Object.defineProperty(txtFile, "size", { value: 1024 });

    expect(validateImageFile(jpgFile).valid).toBe(true);
    expect(validateImageFile(pngFile).valid).toBe(true);
    expect(validateImageFile(txtFile).valid).toBe(false);
  });

  describe("Page Count Validation", () => {
    it("accepts documents within normal page bounds", () => {
      const res = validatePageCount(50);
      expect(res.valid).toBe(true);
    });

    it("rejects 0 or negative page counts", () => {
      const res = validatePageCount(0);
      expect(res.valid).toBe(false);
      expect(res.error).toContain("no valid pages");
    });

    it("rejects page counts exceeding default threshold with guidance", () => {
      const res = validatePageCount(DEFAULT_MAX_PAGE_COUNT + 10);
      expect(res.valid).toBe(false);
      expect(res.error).toContain(`safe browser limit of ${DEFAULT_MAX_PAGE_COUNT} pages`);
      expect(res.error).toContain("split the document first");
    });
  });
});

