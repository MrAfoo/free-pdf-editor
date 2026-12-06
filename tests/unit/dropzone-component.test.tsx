import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Dropzone } from "@/components/upload/dropzone";

describe("Dropzone Component", () => {
  it("renders upload dropzone with accessible description", () => {
    render(<Dropzone />);

    expect(screen.getByText("Drag & drop your PDF here, or browse")).toBeDefined();
    expect(screen.getByText("Choose PDF File")).toBeDefined();
    expect(screen.getByText(/Files are processed locally and never uploaded/)).toBeDefined();
  });

  it("calls onFileSelect with valid PDF file", () => {
    const handleFileSelect = vi.fn();
    render(<Dropzone onFileSelect={handleFileSelect} />);

    const file = new File(["dummy pdf content"], "valid-doc.pdf", {
      type: "application/pdf",
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeDefined();

    Object.defineProperty(input, "files", {
      value: [file],
    });

    fireEvent.change(input);
    expect(handleFileSelect).toHaveBeenCalledWith(file);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("displays validation error when non-PDF file is selected", () => {
    const handleFileSelect = vi.fn();
    render(<Dropzone onFileSelect={handleFileSelect} />);

    const file = new File(["text data"], "notes.txt", {
      type: "text/plain",
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [file],
    });

    fireEvent.change(input);
    expect(handleFileSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/Only files ending with \.pdf are supported/)).toBeDefined();
  });

  it("displays validation error when file exceeds size limit", () => {
    const handleFileSelect = vi.fn();
    // 1 MB limit for test
    render(<Dropzone onFileSelect={handleFileSelect} maxSizeBytes={1024 * 1024} />);

    // Create 2 MB file
    const file = new File([new Uint8Array(2 * 1024 * 1024)], "large.pdf", {
      type: "application/pdf",
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [file],
    });

    fireEvent.change(input);
    expect(handleFileSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/File size exceeds the 1 MB limit/)).toBeDefined();
  });

  it("shows a soft warning banner between 50 MB and 150 MB without blocking upload", () => {
    const handleFileSelect = vi.fn();
    render(<Dropzone onFileSelect={handleFileSelect} />);

    const softLargeFile = new File(["%PDF-1.4"], "huge-report.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(softLargeFile, "size", {
      value: 75 * 1024 * 1024,
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [softLargeFile],
    });

    fireEvent.change(input);
    expect(handleFileSelect).toHaveBeenCalledWith(softLargeFile);
    expect(screen.getByRole("status").textContent).toMatch(/Large PDF detected \(75 MB\)/i);
  });
});

