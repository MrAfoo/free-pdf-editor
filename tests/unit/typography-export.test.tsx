import React from "react";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";
import { extractPageText } from "@/lib/pdf/text-extraction";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import {
  analyzePageTextCapabilities,
  buildSinglePagePreviewPdf,
  bytesToLatin1,
  extractPageContentStreamBytes,
  extractStreamTextOps,
  inspectPageFonts,
  parseContentStream,
  writePageContentStream,
} from "@/lib/pdf/editing-engine";
import { preloadBundledLiberationFont } from "@/lib/pdf/font-manager";
import { createPdfWithCustomText } from "@/tests/fixtures/pdf-fixtures";
import { ExistingTextEdit, PDFTextBlock } from "@/types/pdf";
import { TextPropertiesPanel } from "@/components/editor/text-properties-panel";

describe("Phase 7.3 — Typography Styling & Font Substitution Export", () => {
  beforeAll(async () => {
    const fontsDir = path.join(process.cwd(), "public", "fonts");
    preloadBundledLiberationFont(
      "Regular",
      new Uint8Array(
        await fs.readFile(path.join(fontsDir, "LiberationSans-Regular.ttf"))
      )
    );
    preloadBundledLiberationFont(
      "Bold",
      new Uint8Array(
        await fs.readFile(path.join(fontsDir, "LiberationSans-Bold.ttf"))
      )
    );
  });

  it("changes text color and font size in content stream without leaking color to sibling blocks", async () => {
    const originalBytes = await createPdfWithCustomText([
      { text: "Title Heading", x: 54, y: 720, size: 14 },
      { text: "Unmodified Body Copy", x: 54, y: 680, size: 12 },
    ]);

    const loaded = await loadPDFDocument(originalBytes);
    const extracted = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );
    const titleBlock = extracted.blocks.find((b) =>
      b.text.includes("Title Heading")
    )!;
    const bodyBlock = extracted.blocks.find((b) =>
      b.text.includes("Unmodified Body Copy")
    )!;

    const styleEdit: ExistingTextEdit = {
      id: "style-1",
      blockId: titleBlock.id,
      pageIndex: 0,
      originalBlock: titleBlock,
      currentText: titleBlock.text,
      currentBounds: titleBlock.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      style: {
        fontSize: 24,
        color: "#2563eb", // Blue
      },
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes,
      pages: loaded.pages,
      textEdits: [styleEdit],
    });
    await loaded.destroy();

    // 1. Reopen via PDF.js and verify fontSize & preserved sibling
    const reopened = await loadPDFDocument(exportedBytes);
    const reopenedExtract = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );

    const newTitle = reopenedExtract.blocks.find((b) =>
      b.text.includes("Title Heading")
    )!;
    const newBody = reopenedExtract.blocks.find((b) =>
      b.text.includes("Unmodified Body Copy")
    )!;
    expect(newTitle.style.fontSize).toBeCloseTo(24, 0);
    expect(newBody.style.fontSize).toBeCloseTo(12, 0);

    // 2. Verify color detection picks up blue (#2563eb) for title and keeps body black (#000000)
    const caps = await analyzePageTextCapabilities(
      exportedBytes,
      0,
      reopenedExtract.blocks
    );
    expect(caps[newTitle.id].detectedColorHex).toBe("#2563eb");
    expect(caps[bodyBlock.id] ?? caps[newBody.id]).toBeDefined();
    expect(caps[newBody.id].detectedColorHex).toBe("#000000");

    // 3. Verify Tf and rg operators in content stream
    const pdfLibDoc = await PDFDocument.load(exportedBytes);
    const rawStream = bytesToLatin1(
      extractPageContentStreamBytes(pdfLibDoc.getPages()[0].node)
    );
    expect(rawStream).toMatch(/24\s+Tf/);
    expect(rawStream).toMatch(/0\.1451\s+0\.3882\s+0\.9216\s+rg/);
    await reopened.destroy();
  });

  it("preserves the color and position of neighboring text in preview and exported PDFs", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([612, 792]);
    const font = await source.embedFont(StandardFonts.Helvetica);
    page.node.setFontDictionary(PDFName.of("F1"), font.ref);
    writePageContentStream(source, page, [
      "1 0 0 rg",
      "BT /F1 14 Tf 1 0 0 1 54 700 Tm",
      "[(Na) -30 (me : Syed Affan Ali)] TJ",
      "0 -25 Td (Adjacent text) Tj ET",
    ].join("\n"));
    const originalBytes = await source.save();
    const loaded = await loadPDFDocument(originalBytes);
    const extracted = await extractPageText(await loaded.pdfDocProxy.getPage(1), 0);
    const block = extracted.blocks.find((candidate) => candidate.text.startsWith("Name"))!;
    expect(block.text).toBe("Name : Syed Affan Ali");
    const edit: ExistingTextEdit = {
      id: "color-range",
      blockId: block.id,
      pageIndex: 0,
      originalBlock: block,
      currentText: block.text,
      currentBounds: block.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      style: { colorRanges: [{ start: 0, end: 4, color: "#ffffff" }] },
      updatedAt: 0,
    };

    const outputs = await Promise.all([
      buildSinglePagePreviewPdf(originalBytes, 0, [edit]),
      exportModifiedPDF({ originalBytes, pages: loaded.pages, textEdits: [edit] }),
    ]);
    await loaded.destroy();
    for (const bytes of outputs) {
      const pdf = await PDFDocument.load(bytes);
      const node = pdf.getPages()[0].node;
      const parsed = parseContentStream(bytesToLatin1(extractPageContentStreamBytes(node)));
      expect(parsed.operators.filter((op) => op.operator === "TJ")
        .flatMap((op) => op.operands[0].raw.match(/-30/g) ?? [])).toEqual(["-30"]);
      const { textOps } = extractStreamTextOps(parsed, inspectPageFonts(node), node);
      const painted = textOps.filter((op) => op.decodedText.trim());
      expect(painted.map((op) => [op.decodedText, op.stateBefore.fillColorHex])).toEqual([
        ["Name", "#ffffff"],
        [" : Syed Affan Ali", "#ff0000"],
        ["Adjacent text", "#ff0000"],
      ]);

      const reopened = await loadPDFDocument(bytes);
      const output = await extractPageText(await reopened.pdfDocProxy.getPage(1), 0);
      expect(output.blocks.map((entry) => entry.text)).toEqual(extracted.blocks.map((entry) => entry.text));
      expect(output.blocks[0].bounds.width).toBeCloseTo(block.bounds.width, 4);
      await reopened.destroy();
    }
  });

  it("applies a swatch only to the highlighted characters and can reset to the whole line", () => {
    const block: PDFTextBlock = {
      id: "text-color",
      pageIndex: 0,
      pageNumber: 1,
      text: "Name : Syed Affan Ali",
      bounds: { x: 0, y: 0, width: 160, height: 12 },
      style: { fontName: "Helvetica", fontFamily: "Helvetica", fontSize: 12, color: "#ff0000" },
      items: [],
    };
    const onStyleBlock = vi.fn();
    render(
      <TextPropertiesPanel
        selectedBlock={block}
        onDeselect={vi.fn()}
        onStyleBlock={onStyleBlock}
        openStyleTrigger={1}
      />
    );
    const selection = screen.getByLabelText<HTMLTextAreaElement>("Highlight the text you want to recolor");
    selection.focus();
    selection.setSelectionRange(0, 4);
    fireEvent.select(selection);
    expect(screen.getByText("Color applies to “Name”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set color White" }));
    expect(onStyleBlock).toHaveBeenLastCalledWith(block, {
      colorRanges: [{ start: 0, end: 4, color: "#ffffff" }],
    });

    fireEvent.click(screen.getByRole("button", { name: "Use whole line" }));
    fireEvent.click(screen.getByRole("button", { name: "Set color Purple" }));
    expect(onStyleBlock).toHaveBeenLastCalledWith(block, { color: "#9333ea", colorRanges: undefined });
  });

  it("substitutes a subset/ToUnicode font with Liberation Sans TTF via fontkit to unlock unseen Unicode glyphs", async () => {
    // Build a PDF with a synthetic subset font containing ONLY glyphs 'A' and 'B'
    const baseDoc = await PDFDocument.create();
    const page = baseDoc.addPage([612, 792]);
    const cmapContent = `
      begincmap
      2 beginbfchar
      <0001> <0041>
      <0002> <0042>
      endbfchar
      endcmap
    `;
    const cmapRef = baseDoc.context.register(baseDoc.context.flateStream(cmapContent));
    const subsetFontDict = baseDoc.context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: "BAAAAA+Calibri",
      Encoding: "Identity-H",
      ToUnicode: cmapRef,
    });
    const fontRef = baseDoc.context.register(subsetFontDict);
    page.node.setFontDictionary(PDFName.of("F9"), fontRef);
    const streamRef = baseDoc.context.register(
      baseDoc.context.flateStream("BT /F9 14 Tf 1 0 0 1 54 700 Tm <00010002> Tj ET")
    );
    page.node.set(PDFName.of("Contents"), streamRef);
    const subsetBytes = await baseDoc.save();

    // Verify block location & subset warning using our parser + dummy extracted block matching (54, 700)
    const pdfLibReload = await PDFDocument.load(subsetBytes);
    const pNode = pdfLibReload.getPages()[0].node;
    const fMap = inspectPageFonts(pNode);
    const ops = extractStreamTextOps(
      parseContentStream(bytesToLatin1(extractPageContentStreamBytes(pNode))),
      fMap,
      pNode
    );
    expect(ops.textOps[0].decodedText).toBe("AB");

    const subsetBlock: PDFTextBlock = {
      id: "p0-b0",
      pageIndex: 0,
      pageNumber: 1,
      text: "AB",
      bounds: { x: 54, y: 697, width: 20, height: 14 },
      style: {
        fontName: "BAAAAA+Calibri",
        fontFamily: "Calibri",
        fontSize: 14,
      },
      items: [
        {
          id: "p0-i0",
          itemIndex: 0,
          pageIndex: 0,
          pageNumber: 1,
          text: "AB",
          fontName: "BAAAAA+Calibri",
          transform: [14, 0, 0, 14, 54, 700],
          width: 20,
          height: 14,
          dir: "ltr",
          hasEOL: false,
          bounds: { x: 54, y: 697, width: 20, height: 14 },
          style: {
            fontName: "BAAAAA+Calibri",
            fontFamily: "Calibri",
            fontSize: 14,
          },
        },
      ],
    };

    const caps = await analyzePageTextCapabilities(subsetBytes, 0, [subsetBlock]);
    expect(caps[subsetBlock.id].fontWarning).toMatch(/Subset font/i);

    // Replace "AB" with previously impossible characters "Hello Łódź 2026!" via LiberationSans TTF substitution
    const subEdit: ExistingTextEdit = {
      id: "sub-1",
      blockId: subsetBlock.id,
      pageIndex: 0,
      originalBlock: subsetBlock,
      currentText: "Hello Łódź 2026!",
      currentBounds: subsetBlock.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      style: {
        fontFamily: "LiberationSans",
        isBold: true,
        fontSize: 18,
        color: "#dc2626",
      },
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes: subsetBytes,
      pages: [
        {
          pageIndex: 0,
          pageNumber: 1,
          rotation: 0,
          dimensions: { width: 612, height: 792 },
          isDeleted: false,
        },
      ],
      textEdits: [subEdit],
    });

    // Reopen genuine exported PDF with PDF.js and confirm full Unicode string renders & extracts cleanly!
    const reopened = await loadPDFDocument(exportedBytes);
    const extracted = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    expect(extracted.blocks).toHaveLength(1);
    expect(extracted.blocks[0].text).toBe("Hello Łódź 2026!");
    expect(extracted.blocks[0].style.fontSize).toBeCloseTo(18, 0);
    await reopened.destroy();
  });

  it("picks a substitute font when changing the appearance of a Type 3 line", () => {
    const block: PDFTextBlock = {
      id: "p0-b0",
      pageIndex: 0,
      pageNumber: 1,
      text: "Sample",
      bounds: { x: 54, y: 700, width: 25, height: 14 },
      style: { fontName: "F3", fontFamily: "sans-serif", fontSize: 8.49 },
      items: [],
    };
    const onStyleBlock = vi.fn();
    render(
      <TextPropertiesPanel
        selectedBlock={block}
        onDeselect={vi.fn()}
        onStyleBlock={onStyleBlock}
        capability={{
          canEditText: false,
          canDelete: true,
          canMove: true,
          canStyle: true,
          mode: "delete_move_only",
          useReplacementFontOnEdit: true,
        }}
      />
    );
    const styleButton = screen.getByRole("button", { name: "Style" });
    fireEvent.click(styleButton);
    expect(styleButton.getAttribute("aria-expanded")).toBe("true");
    fireEvent.blur(screen.getByLabelText("Font size in points"));
    expect(onStyleBlock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Set color Red"));
    expect(onStyleBlock).toHaveBeenCalledWith(
      block,
      expect.objectContaining({ fontFamily: "Helvetica", color: "#dc2626" })
    );
    fireEvent.click(screen.getByLabelText("Increase font size"));
    expect(onStyleBlock).toHaveBeenCalledWith(
      block,
      expect.objectContaining({ fontFamily: "Helvetica", fontSize: 9.5 })
    );
  });

  it("TextPropertiesPanel enables Style controls, supports color/size/font changes, and substitutes subset fonts", () => {
    const onStyleBlock = vi.fn();
    const onEditText = vi.fn();

    const subsetBlock: PDFTextBlock = {
      id: "p0-b0",
      pageIndex: 0,
      pageNumber: 1,
      text: "AB",
      bounds: { x: 54, y: 700, width: 25, height: 14 },
      style: { fontName: "BAAAAA+Calibri", fontFamily: "Calibri", fontSize: 14 },
      items: [],
    };

    const subsetCap = {
      canEditText: true,
      canDelete: true,
      canMove: true,
      canStyle: true,
      mode: "direct" as const,
      detectedColorHex: "#000000",
      fontWarning: 'Subset font "BAAAAA+Calibri" embeds only limited characters.',
      fontInfo: {
        fontKey: "F9",
        baseFont: "BAAAAA+Calibri",
        subtype: "Type0",
        isSubset: true,
        isStandard14: false,
        encodingKind: "tounicode" as const,
        hasToUnicode: true,
        isTwoByteCID: true,
        byteToUnicode: new Map([[1, "A"], [2, "B"]]),
        unicodeToCode: new Map([["A", 1], ["B", 2]]),
      },
    };

    const { rerender } = render(
      <TextPropertiesPanel
        selectedBlock={subsetBlock}
        onDeselect={vi.fn()}
        capability={subsetCap}
        onEditText={onEditText}
        onDeleteBlock={vi.fn()}
        onMoveBlock={vi.fn()}
        onStyleBlock={onStyleBlock}
      />
    );

    const styleBtn = screen.getByRole("button", { name: /Style/i }) as HTMLButtonElement;
    expect(styleBtn.disabled).toBe(false);
    fireEvent.click(styleBtn);

    // Click Red color swatch
    fireEvent.click(screen.getByLabelText("Set color Red"));
    expect(onStyleBlock).toHaveBeenCalledWith(
      subsetBlock,
      expect.objectContaining({ color: "#dc2626" })
    );

    // Click Increase Font Size (+1pt)
    fireEvent.click(screen.getByLabelText("Increase font size"));
    expect(onStyleBlock).toHaveBeenCalledWith(
      subsetBlock,
      expect.objectContaining({ fontSize: 15 })
    );

    // Click Auto-Substitute Font CTA
    fireEvent.click(screen.getByRole("button", { name: /Auto-Substitute Font/i }));
    expect(onStyleBlock).toHaveBeenCalledWith(
      subsetBlock,
      expect.objectContaining({ fontFamily: "Helvetica" })
    );

    // Rerender with substituted style active, then verify previously rejected 'Z' becomes valid!
    rerender(
      <TextPropertiesPanel
        selectedBlock={subsetBlock}
        onDeselect={vi.fn()}
        activeEdit={{
          id: "ed-sub",
          blockId: subsetBlock.id,
          pageIndex: 0,
          originalBlock: subsetBlock,
          currentText: "AB",
          currentBounds: subsetBlock.bounds,
          deltaX: 0,
          deltaY: 0,
          isDeleted: false,
          style: { fontFamily: "Helvetica", fontSize: 15, color: "#dc2626" },
          updatedAt: 1,
        }}
        capability={subsetCap}
        onEditText={onEditText}
        onDeleteBlock={vi.fn()}
        onMoveBlock={vi.fn()}
        onStyleBlock={onStyleBlock}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Edit Text/i }));
    const textarea = screen.getByLabelText("Edit PDF text content") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Hello Zebra 2026" } });
    const applyBtn = screen.getByRole("button", { name: /Apply Text/i }) as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(false);
    fireEvent.click(applyBtn);
    expect(onEditText).toHaveBeenCalledWith(subsetBlock, "Hello Zebra 2026");
  });

  it("switches font family/bold/italic cleanly inside shared BT..ET without altering sibling text", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    // Write two lines separated by newline so pdf-lib puts them in a single shared BT..ET block
    page.drawText("Line Alpha\nLine Beta", {
      x: 54,
      y: 700,
      size: 14,
      lineHeight: 20,
    });
    const sharedBytes = await pdfDoc.save();

    const loaded = await loadPDFDocument(sharedBytes);
    const extracted = await extractPageText(
      await loaded.pdfDocProxy.getPage(1),
      0
    );
    expect(extracted.blocks.length).toBe(2);

    const alphaBlock = extracted.blocks.find((b) =>
      b.text.includes("Line Alpha")
    )!;
    expect(alphaBlock).toBeDefined();

    const styleEdit: ExistingTextEdit = {
      id: "shared-style-1",
      blockId: alphaBlock.id,
      pageIndex: 0,
      originalBlock: alphaBlock,
      currentText: "Alpha Serif Bold",
      currentBounds: alphaBlock.bounds,
      deltaX: 0,
      deltaY: 0,
      isDeleted: false,
      style: {
        fontFamily: "TimesRoman",
        isBold: true,
        isItalic: true,
        fontSize: 20,
        color: "#059669",
      },
      updatedAt: Date.now(),
    };

    const exportedBytes = await exportModifiedPDF({
      originalBytes: sharedBytes,
      pages: loaded.pages,
      textEdits: [styleEdit],
    });
    await loaded.destroy();

    const reopened = await loadPDFDocument(exportedBytes);
    const reopenedExtract = await extractPageText(
      await reopened.pdfDocProxy.getPage(1),
      0
    );
    const alphaNew = reopenedExtract.blocks.find((b) =>
      b.text.includes("Alpha Serif Bold")
    )!;
    const betaSibling = reopenedExtract.blocks.find((b) =>
      b.text.includes("Line Beta")
    )!;

    expect(alphaNew).toBeDefined();
    expect(alphaNew.style.fontSize).toBeCloseTo(20, 0);

    // Sibling in original BT..ET stays Helvetica 14pt black!
    expect(betaSibling).toBeDefined();
    expect(betaSibling.style.fontSize).toBeCloseTo(14, 0);

    const caps = await analyzePageTextCapabilities(
      exportedBytes,
      0,
      reopenedExtract.blocks
    );
    expect(caps[alphaNew.id].fontInfo?.baseFont).toMatch(/Times.*BoldItalic/i);
    expect(caps[alphaNew.id].detectedColorHex).toBe("#059669");
    expect(caps[betaSibling.id].fontInfo?.baseFont).toMatch(/Helvetica/i);
    expect(caps[betaSibling.id].detectedColorHex).toBe("#000000");
    await reopened.destroy();
  });
});

