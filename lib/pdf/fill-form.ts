import {
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  type PDFFont,
} from "pdf-lib";
import { embedFontForStyle, isTextSupportedByWinAnsi } from "@/lib/pdf/font-manager";
import type { FormEdits } from "@/lib/pdf/form-fields";

export async function prepareFormForExport(
  doc: PDFDocument,
  edits: FormEdits | undefined,
  flatten: boolean
): Promise<boolean> {
  const entry = doc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (!entry || entry.has(PDFName.of("XFA"))) {
    if (edits?.size) throw new Error("This PDF does not have a supported AcroForm.");
    return Boolean(entry && !flatten);
  }
  if (!edits?.size && !flatten) return true;

  const form = doc.getForm();
  const fields = new Map(form.getFields().map((field) => [field.getName(), field]));
  let standardFont: PDFFont | undefined;
  let unicodeFont: PDFFont | undefined;
  const fontFor = async (text: string) => {
    if (isTextSupportedByWinAnsi(text.replace(/[\r\n\t]/g, " ")).supported) {
      return standardFont ??= await doc.embedFont(StandardFonts.Helvetica);
    }
    return unicodeFont ??= (await embedFontForStyle(doc, { fontFamily: "LiberationSans" })).pdfFont;
  };

  for (const [name, value] of edits ?? []) {
    try {
      const field = fields.get(name);
      if (!field || field.isReadOnly()) throw new Error("This field is read-only or unavailable.");
      if (field instanceof PDFTextField && typeof value === "string") {
        field.setText(value);
        field.updateAppearances(await fontFor(value));
      } else if (field instanceof PDFCheckBox && typeof value === "boolean") {
        if (value) field.check();
        else field.uncheck();
        field.defaultUpdateAppearances();
      } else if (field instanceof PDFRadioGroup && typeof value === "string") {
        const onValues = field.acroField.getOnValues();
        const optionIndex = onValues.findIndex((option) => option.decodeText() === value);
        field.select(optionIndex >= 0 ? field.getOptions()[optionIndex] : value);
        field.defaultUpdateAppearances();
      } else if ((field instanceof PDFDropdown || field instanceof PDFOptionList) && typeof value === "string") {
        const option = field.acroField.getOptions().find((item) => item.value.decodeText() === value);
        if (!option) throw new Error("Choose a listed option.");
        const label = (option.display ?? option.value).decodeText();
        // pdf-lib generates the appearance from the display label. The saved value
        // must still be the export value declared in the PDF's option list.
        field.select(label);
        const fontText = field instanceof PDFOptionList ? field.getOptions().join(" ") : label;
        field.updateAppearances(await fontFor(fontText));
        field.acroField.dict.set(PDFName.of("V"), PDFHexString.fromText(value));
      } else {
        throw new Error("This field type cannot be filled.");
      }
    } catch (error) {
      throw new Error(`Could not save form field "${name}". ${error instanceof Error ? error.message : ""}`);
    }
  }

  if (flatten) form.flatten({ updateFieldAppearances: false });
  return !flatten;
}
