import type { PDFDocumentProxy } from "pdfjs-dist";

export type FormFieldValue = string | boolean;
export type FormEdits = ReadonlyMap<string, FormFieldValue>;

interface FieldBase {
  name: string;
  pages: number[];
}

export type EditorFormField = FieldBase & (
  | { kind: "text"; value: string; multiline: boolean; maxLength?: number }
  | { kind: "checkbox"; value: boolean }
  | { kind: "radio" | "select"; value: string; options: { value: string; label: string }[] }
);

interface PdfWidget {
  type?: string;
  page?: number;
  hidden?: boolean;
  editable?: boolean;
  password?: boolean;
  value?: string | null;
  exportValues?: string;
  multiline?: boolean;
  charLimit?: number;
  multipleSelection?: boolean;
  items?: Array<{ exportValue: string; displayValue: string }>;
}

export async function readFormFields(document: PDFDocumentProxy): Promise<EditorFormField[]> {
  if (document.isPureXfa) return [];
  const metadata = await document.getMetadata?.().catch(() => null);
  if ((metadata?.info as { IsXFAPresent?: boolean } | undefined)?.IsXFAPresent) return [];
  const objects = await document.getFieldObjects?.();
  const fields: EditorFormField[] = [];
  for (const [name, objectsForField] of Object.entries(objects ?? {})) {
    const widgets = (objectsForField as PdfWidget[]).filter(
      (widget) => typeof widget.page === "number" && widget.page >= 0 && !widget.hidden
    );
    const first = widgets[0];
    if (!first || widgets.some((widget) => widget.editable === false)) continue;
    const pages = [...new Set(widgets.map((widget) => widget.page!))];
    const value = first.value ?? "";
    switch (first.type) {
      case "text":
        if (!first.password) {
          fields.push({
            name, pages, kind: "text", value, multiline: Boolean(first.multiline),
            maxLength: first.charLimit && first.charLimit > 0 ? first.charLimit : undefined,
          });
        }
        break;
      case "checkbox":
        if (new Set(widgets.map((widget) => widget.exportValues)).size === 1) {
          fields.push({ name, pages, kind: "checkbox", value: value !== "" && value !== "Off" });
        }
        break;
      case "radiobutton": {
        const options = [...new Set(widgets.flatMap((widget) =>
          widget.exportValues ? [widget.exportValues] : []
        ))].map((option) => ({ value: option, label: option }));
        if (options.length) fields.push({ name, pages, kind: "radio", value, options });
        break;
      }
      case "combobox":
      case "listbox":
        if (!first.multipleSelection && first.items?.length) {
          const options = first.items.map(({ exportValue, displayValue }) => ({
            value: exportValue, label: displayValue,
          }));
          const selected = options.find((option) => option.value === value) ??
            options.find((option) => option.label === value);
          fields.push({ name, pages, kind: "select", value: selected?.value ?? "", options });
        }
        break;
    }
  }
  return fields;
}
