import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  sanitizePdfFilename,
  savePdfBytes,
  isSaveAbortError,
} from "@/lib/pdf/save-file";
import * as exportPdfModule from "@/lib/pdf/export-pdf";
import { ExportDialog } from "@/components/editor/export-dialog";
import { OutputFilenameInput } from "@/components/tools/output-filename-input";

describe("P07 — sanitizePdfFilename & savePdfBytes", () => {
  const originalShowSaveFilePicker = (
    window as unknown as { showSaveFilePicker?: unknown }
  ).showSaveFilePicker;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalShowSaveFilePicker !== undefined) {
      (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker =
        originalShowSaveFilePicker;
    } else {
      delete (window as unknown as { showSaveFilePicker?: unknown })
        .showSaveFilePicker;
    }
  });

  it("strips forbidden characters, auto-appends .pdf, and rejects empty filenames", () => {
    expect(sanitizePdfFilename("quarterly-report")).toEqual({
      valid: true,
      filename: "quarterly-report.pdf",
    });

    expect(sanitizePdfFilename("Report.PDF")).toEqual({
      valid: true,
      filename: "Report.pdf",
    });

    expect(sanitizePdfFilename('  bad<name>:with/slashes*and?chars".pdf  ')).toEqual({
      valid: true,
      filename: "bad-name-with-slashes-and-chars.pdf",
    });

    expect(sanitizePdfFilename("").valid).toBe(false);
    expect(sanitizePdfFilename("   ...   ").valid).toBe(false);
    expect(sanitizePdfFilename(".pdf").valid).toBe(false);
  });

  it("uses window.showSaveFilePicker when available and handles AbortError silently", async () => {
    const downloadSpy = vi
      .spyOn(exportPdfModule, "downloadPdfBytes")
      .mockImplementation(() => {});

    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({
      createWritable: async () => ({ write, close }),
    });
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = picker;

    const sampleBytes = new Uint8Array([37, 80, 68, 70]);
    const okResult = await savePdfBytes(sampleBytes, "draft:one");
    expect(okResult).toEqual({
      saved: true,
      cancelled: false,
      filename: "draft-one.pdf",
    });
    expect(picker).toHaveBeenCalledWith(
      expect.objectContaining({ suggestedName: "draft-one.pdf" })
    );
    expect(write).toHaveBeenCalledWith(sampleBytes);
    expect(close).toHaveBeenCalledTimes(1);
    expect(downloadSpy).not.toHaveBeenCalled();

    // User cancels Save As dialog -> AbortError must not throw or trigger fallback download
    const abortErr = new DOMException("The user aborted a request.", "AbortError");
    expect(isSaveAbortError(abortErr)).toBe(true);
    picker.mockRejectedValueOnce(abortErr);

    const cancelResult = await savePdfBytes(sampleBytes, "draft-one.pdf");
    expect(cancelResult).toEqual({
      saved: false,
      cancelled: true,
      filename: "draft-one.pdf",
    });
    expect(downloadSpy).not.toHaveBeenCalled();
  });

  it("falls back to downloadPdfBytes when showSaveFilePicker is absent and guards SSR", async () => {
    delete (window as unknown as { showSaveFilePicker?: unknown })
      .showSaveFilePicker;
    const downloadSpy = vi
      .spyOn(exportPdfModule, "downloadPdfBytes")
      .mockImplementation(() => {});

    const sampleBytes = new Uint8Array([1, 2, 3]);
    const res = await savePdfBytes(sampleBytes, "invoice");
    expect(res).toEqual({
      saved: true,
      cancelled: false,
      filename: "invoice.pdf",
    });
    expect(downloadSpy).toHaveBeenCalledWith(sampleBytes, "invoice.pdf");

    // SSR guard when global window is undefined
    vi.stubGlobal("window", undefined);
    const ssrRes = await savePdfBytes(sampleBytes, "ssr-doc");
    expect(ssrRes).toEqual({
      saved: false,
      cancelled: false,
      filename: "ssr-doc.pdf",
    });
  });
});

describe("P07 — ExportDialog & OutputFilenameInput", () => {
  it("renders summary, validates empty filenames, and submits sanitized name with export options", async () => {
    const onConfirmExport = vi.fn().mockResolvedValue(undefined);

    render(
      <ExportDialog
        open={true}
        onOpenChange={vi.fn()}
        defaultFilename="contract-edited.pdf"
        pageCount={5}
        pendingEditsCount={3}
        onConfirmExport={onConfirmExport}
      />
    );

    expect(screen.getByText("5 pages")).toBeTruthy();
    expect(screen.getByText("3 pending edits")).toBeTruthy();

    const input = screen.getByLabelText("File name") as HTMLInputElement;
    const saveBtn = screen.getByRole("button", { name: /^Save PDF$/i }) as HTMLButtonElement;
    expect(input.value).toBe("contract-edited.pdf");
    expect(saveBtn.disabled).toBe(false);

    // Reject empty filename
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be empty/i);
    expect(saveBtn.disabled).toBe(true);

    // Enter unsanitized name without .pdf extension
    fireEvent.change(input, { target: { value: "signed:contract/v2" } });
    expect(saveBtn.disabled).toBe(false);
    expect(screen.getByText("signed-contract-v2.pdf")).toBeTruthy();

    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(onConfirmExport).toHaveBeenCalledWith(
      "signed-contract-v2.pdf",
      expect.any(Object)
    );
  });

  it("validates inline filename in OutputFilenameInput", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <OutputFilenameInput value="merged-document.pdf" onChange={onChange} />
    );

    const input = screen.getByLabelText("Output PDF filename") as HTMLInputElement;
    expect(input.value).toBe("merged-document.pdf");

    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).toHaveBeenCalledWith("");

    rerender(<OutputFilenameInput value="" onChange={onChange} />);
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be empty/i);
  });
});
