export type EditorShortcutAction =
  | "tool-select"
  | "tool-hand"
  | "tool-copy"
  | "tool-text"
  | "tool-draw"
  | "zoom-in"
  | "zoom-out"
  | "zoom-reset"
  | "open-shortcuts";

export interface ShortcutEntry {
  keys: string[];
  description: string;
}

export const EDITOR_SHORTCUTS_LIST: ShortcutEntry[] = [
  { keys: ["V"], description: "Select & edit PDF text, images, or overlays" },
  { keys: ["H"], description: "Hand tool (drag to pan)" },
  { keys: ["C"], description: "Copy text selection tool" },
  { keys: ["T"], description: "Text overlay tool" },
  { keys: ["D"], description: "Freehand pen draw tool" },
  { keys: ["+", "="], description: "Zoom in" },
  { keys: ["-"], description: "Zoom out" },
  { keys: ["0"], description: "Reset zoom to 100%" },
  { keys: ["Ctrl/⌘", "F"], description: "Find text in document" },
  { keys: ["Ctrl/⌘", "P"], description: "Print current document" },
  { keys: ["Ctrl/⌘", "Z"], description: "Undo last change" },
  { keys: ["Ctrl/⌘", "Y"], description: "Redo change" },
  { keys: ["Delete"], description: "Delete selected annotation" },
  { keys: ["?"], description: "Open keyboard shortcuts reference" },
];

/**
 * Returns true when keyboard events originate inside an editable text field or
 * contentEditable region so single-key shortcuts do not hijack user typing.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as HTMLElement;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (typeof el.getAttribute === "function") {
    const contentEditableAttr = el.getAttribute("contenteditable");
    if (contentEditableAttr === "" || contentEditableAttr === "true") {
      return true;
    }
  }
  if (typeof el.closest === "function") {
    const editableAncestor = el.closest(
      "input, textarea, select, [contenteditable='true'], [contenteditable='']"
    );
    if (editableAncestor) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves single-key editor shortcuts while ignoring editable inputs and modifier combos.
 */
export function resolveEditorShortcut(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">
): EditorShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isEditableTarget(event.target)) {
    return null;
  }

  const key = event.key;
  if (key === "?") return "open-shortcuts";
  if (key === "+" || key === "=") return "zoom-in";
  if (key === "-") return "zoom-out";
  if (key === "0") return "zoom-reset";

  switch (key.toLowerCase()) {
    case "v":
      return "tool-select";
    case "h":
      return "tool-hand";
    case "c":
      return "tool-copy";
    case "t":
      return "tool-text";
    case "d":
      return "tool-draw";
    default:
      return null;
  }
}
