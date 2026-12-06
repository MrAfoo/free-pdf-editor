import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PDFHexString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import { readFormFields, type FormFieldValue } from "@/lib/pdf/form-fields";
import { loadPDFDocument } from "@/lib/pdf/load-pdf";

const sample = () => new Uint8Array(fs.readFileSync(path.join(process.cwd(), "tests/corpus/form-acroform.pdf")));

describe("AcroForm filling", () => {
  it("reads existing controls and saves interactive fields with their appearances", async () => {
    const originalBytes = sample();
    const loaded = await loadPDFDocument(originalBytes);
    try {
      const fields = await readFormFields(loaded.pdfDocProxy);
      expect(fields).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "full_name", kind: "text", maxLength: 100 }),
        expect.objectContaining({ name: "comments", kind: "text", multiline: true }),
        expect.objectContaining({ name: "subscribe", kind: "checkbox", value: false }),
        expect.objectContaining({ name: "contact", kind: "radio", value: "Email" }),
        expect.objectContaining({ name: "country", kind: "select", value: "Pakistan" }),
      ]));
      const formEdits = new Map<string, FormFieldValue>([
        ["full_name", "Sample Name"],
        ["comments", "Line one\nLine two"],
        ["subscribe", true],
        ["contact", "Phone"],
        ["country", "United Kingdom"],
      ]);
      const bytes = await exportModifiedPDF({
        originalBytes, pages: loaded.pages, formEdits,
      });
      const result = await PDFDocument.load(bytes);
      const form = result.getForm();
      expect(form.getTextField("full_name").getText()).toBe("Sample Name");
      expect(form.getTextField("comments").getText()).toBe("Line one\nLine two");
      expect(form.getCheckBox("subscribe").isChecked()).toBe(true);
      expect(form.getRadioGroup("contact").getSelected()).toBe("Phone");
      expect(form.getDropdown("country").getSelected()).toEqual(["United Kingdom"]);
      expect(form.getTextField("email").getText()).toBe("");

      const flattened = await exportModifiedPDF({
        originalBytes, pages: loaded.pages, formEdits, flattenForms: true,
      });
      const flat = await loadPDFDocument(flattened);
      try {
        expect(await readFormFields(flat.pdfDocProxy)).toEqual([]);
        const page = await flat.pdfDocProxy.getPage(1);
        const text = (await page.getTextContent()).items.flatMap((item) => "str" in item ? [item.str] : []);
        expect(text).toEqual(expect.arrayContaining(["Sample Name", "Line one", "Line two", "United Kingdom"]));
      } finally {
        await flat.destroy();
      }
    } finally {
      await loaded.destroy();
    }
  });

  it("preserves dropdown export values and flattens filled forms after reordering pages", async () => {
    const input = await PDFDocument.create();
    input.addPage();
    const page = input.addPage();
    const dropdown = input.getForm().createDropdown("priority");
    dropdown.setOptions(["Normal", "Urgent"]);
    dropdown.addToPage(page, { x: 44, y: 650, width: 100, height: 24 });
    dropdown.acroField.setOptions([
      { value: PDFHexString.fromText("N"), display: PDFHexString.fromText("Normal") },
      { value: PDFHexString.fromText("U"), display: PDFHexString.fromText("Urgent") },
    ]);
    const originalBytes = await input.save();
    const loaded = await loadPDFDocument(originalBytes);
    try {
      expect(await readFormFields(loaded.pdfDocProxy)).toEqual([
        expect.objectContaining({
          name: "priority", pages: [1],
          options: [{ value: "N", label: "Normal" }, { value: "U", label: "Urgent" }],
        }),
      ]);
      const formEdits = new Map([["priority", "U"]]);
      const editable = await exportModifiedPDF({ originalBytes, pages: loaded.pages, formEdits });
      const savedDropdown = (await PDFDocument.load(editable)).getForm().getDropdown("priority");
      expect(savedDropdown.getSelected()).toEqual(["U"]);

      const reordered = await exportModifiedPDF({
        originalBytes, pages: [...loaded.pages].reverse(), formEdits,
      });
      const flat = await loadPDFDocument(reordered);
      try {
        expect(await readFormFields(flat.pdfDocProxy)).toEqual([]);
        const page = await flat.pdfDocProxy.getPage(1);
        expect((await page.getTextContent()).items).toEqual(expect.arrayContaining([
          expect.objectContaining({ str: "Urgent" }),
        ]));
      } finally {
        await flat.destroy();
      }
    } finally {
      await loaded.destroy();
    }
  });
});
