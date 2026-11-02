import { describe, it, expect } from "vitest";
import {
  normalizeRotation,
  rotatePage,
  reorderPages,
  deletePage,
} from "@/lib/pdf/page-operations";
import { PDFPageInfo } from "@/types/pdf";

describe("Page Operations", () => {
  const samplePages: PDFPageInfo[] = [
    {
      pageIndex: 0,
      pageNumber: 1,
      rotation: 0,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
    {
      pageIndex: 1,
      pageNumber: 2,
      rotation: 0,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
    {
      pageIndex: 2,
      pageNumber: 3,
      rotation: 90,
      dimensions: { width: 612, height: 792 },
      isDeleted: false,
    },
  ];

  describe("normalizeRotation", () => {
    it("normalizes angles correctly", () => {
      expect(normalizeRotation(0)).toBe(0);
      expect(normalizeRotation(90)).toBe(90);
      expect(normalizeRotation(180)).toBe(180);
      expect(normalizeRotation(270)).toBe(270);
      expect(normalizeRotation(360)).toBe(0);
      expect(normalizeRotation(450)).toBe(90);
      expect(normalizeRotation(-90)).toBe(270);
      expect(normalizeRotation(-180)).toBe(180);
    });
  });

  describe("rotatePage", () => {
    it("rotates target page clockwise 90 degrees", () => {
      const updated = rotatePage(samplePages, 0, 90);
      expect(updated[0].rotation).toBe(90);
      expect(updated[1].rotation).toBe(0);
    });

    it("rotates target page counter-clockwise 90 degrees", () => {
      const updated = rotatePage(samplePages, 0, -90);
      expect(updated[0].rotation).toBe(270);
    });

    it("wraps around at 360", () => {
      const updated = rotatePage(samplePages, 2, 270); // 90 + 270 = 360 -> 0
      expect(updated[2].rotation).toBe(0);
    });
  });

  describe("reorderPages", () => {
    it("reorders pages from one index to another and updates page numbers", () => {
      const reordered = reorderPages(samplePages, 2, 0);
      expect(reordered).toHaveLength(3);
      expect(reordered[0].pageIndex).toBe(2);
      expect(reordered[0].pageNumber).toBe(1);
      expect(reordered[1].pageIndex).toBe(0);
      expect(reordered[1].pageNumber).toBe(2);
      expect(reordered[2].pageIndex).toBe(1);
      expect(reordered[2].pageNumber).toBe(3);
    });

    it("returns unmodified list when indices are out of bounds", () => {
      const reordered = reorderPages(samplePages, -1, 5);
      expect(reordered).toEqual(samplePages);
    });
  });

  describe("deletePage", () => {
    it("deletes the targeted page and re-numbers remaining pages", () => {
      const deleted = deletePage(samplePages, 1);
      expect(deleted).toHaveLength(2);
      expect(deleted[0].pageIndex).toBe(0);
      expect(deleted[0].pageNumber).toBe(1);
      expect(deleted[1].pageIndex).toBe(2);
      expect(deleted[1].pageNumber).toBe(2);
    });

    it("returns unmodified list when target index is invalid", () => {
      const deleted = deletePage(samplePages, 10);
      expect(deleted).toEqual(samplePages);
    });
  });
});

