import { describe, it, expect } from "vitest";
import {
  validatePdfFile,
  validateImageFile,
  validatePageCount,
  SOFT_WARN_FILE_SIZE_BYTES,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  SOFT_WARN_PAGE_COUNT,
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

  it("rejects files exceeding 150 MB hard limit and returns soft warning above 50 MB", () => {
    const softFile = new File(["content"], "medium-large.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(softFile, "size", {
      value: SOFT_WARN_FILE_SIZE_BYTES + 1024 * 1024, // 51 MB
    });

    const softResult = validatePdfFile(softFile);
    expect(softResult.valid).toBe(true);
    expect(softResult.warning).toMatch(/Large PDF detected/i);

    const largeFile = new File(["content"], "oversized.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(largeFile, "size", {
      value: DEFAULT_MAX_FILE_SIZE_BYTES + 100, // > 150 MB
    });

    const hardResult = validatePdfFile(largeFile);
    expect(hardResult.valid).toBe(false);
    expect(hardResult.error).toMatch(/exceeds the 150 MB limit/i);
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

    it("returns soft warning above 300 pages and blocks above 1000 pages", () => {
      const softRes = validatePageCount(SOFT_WARN_PAGE_COUNT + 50);
      expect(softRes.valid).toBe(true);
      expect(softRes.warning).toMatch(/Large document detected/i);

      const res = validatePageCount(DEFAULT_MAX_PAGE_COUNT + 10);
      expect(res.valid).toBe(false);
      expect(res.error).toContain(`safe browser limit of ${DEFAULT_MAX_PAGE_COUNT} pages`);
      expect(res.error).toContain("split the document first");
    });
  });
});

