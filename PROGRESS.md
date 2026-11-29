# PDF Editor Implementation Progress

## Step Checklist

- [x] **STEP A — Read-only check & audit findings**
  - **Date:** 2026-11-28
  - **Branch:** none (read-only inspection; checked on `master`)
  - **Notes:** Verified `TextAnnotation` & `ImageAnnotation` capabilities in `annotation-layer.tsx`, `export-pdf.ts`, `toolbar.tsx`, and `types/pdf.ts`. Note: `PDF_EDITOR_PROMPTS.md` was not present in the repo root on disk, so P12/P13 diffs could not be written to that file directly (trimmed P12/P13 text documented below and reported). Note also that P01 changes and `tests/corpus/` already exist uncommitted in the working tree on `master`.
- [x] **STEP B — P01: Quick fixes**
  - **Date:** 2026-11-28
  - **Branch:** `p01-quick-fixes`
  - **Notes:** Completed all 6 P01 fixes and tests: (1) container `ResizeObserver` Fit Width & Fit Page respecting 90°/270° rotation, `scrollbarGutter: "stable"` + 50ms debounce, validated `Page [input] of N` jump box, and `Fit Width` / `Fit Page` toolbar buttons; (2) `V`/`H`/`T`/`D`/`+`/`=`/`-`/`0`/`?` shortcuts ignoring editable targets and `Ctrl`/`Meta`/`Alt`, plus `ShortcutsDialog`; (3) mouse drag-to-pan for Hand tool with `touchAction: "pan-x pan-y"`; (4) `Tab`/`Shift+Tab` Dialog focus trap + focus restore; (5) updated stale copy in `app/page.tsx` and `toolbar.tsx`; (6) `.ttf,.otf` accept filter and SFNT header check in `registerCustomFont`. Verified with `tsc --noEmit`, `eslint`, and `vitest run` (`28` files, `157` tests).
- [x] **STEP C — P02: Test safety net**
  - **Date:** 2026-11-28
  - **Branch:** `p02-tests`
  - **Notes:** Added `tests/unit/editor-page.test.tsx`, `tests/unit/editor-shell-components.test.tsx`, `tests/unit/utils-and-render.test.ts`, and `tests/corpus.test.ts` covering `tests/corpus/*.pdf` (including expected clean failures for `encrypted-password-corpus123.pdf` and `broken-truncated.pdf`, plus full load/extract/analyze/no-op-export checks for all other corpus PDFs). Fixed minimal cleanup bug in `renderPageThumbnail` (`canvas.width = canvas.height = 0` moved into `finally`).
- [x] **STEP D — P03: Performance**
  - **Date:** 2026-11-28
  - **Branch:** `p03-performance`
  - **Notes:** Completed all 6 P03 sub-steps with individual commits: (1) cached parsed source `PDFDocument` by `rawBytes` identity in `source-doc-cache.ts`; (2) debounced live preview rebuilds (`120ms`) using latest edits + cancelling stale builds in `canvas-area.tsx`; (3) virtualized `EditorSidebar` thumbnails with `IntersectionObserver` (`rootMargin: "200px"`), visible ±5 window, and >100-page eviction; (4) moved heavy `pdf-lib` operations into `pdf.worker.ts` + `worker-client.ts` with non-neutering buffer copies, progress callbacks, and automatic main-thread fallback; (5) added soft warnings at `50 MB / 300 pages` and raised hard limits to `150 MB / 1000 pages`; (6) deduplicated Undo/Redo image payloads via `history-assets.ts`.
- [x] **P04 — Text search (`Ctrl+F`)**
  - **Date:** 2026-11-28
  - **Branch:** `p04-text-search`
  - **Notes:** Added `lib/pdf/search.ts` (`searchDocumentText` with literal escaping, case/whole-word options, multi-item rects, `textEdits` support, ~10-page cooperative yielding, and `AbortSignal`), floating `SearchBar` (`Ctrl/Cmd+F`, `Enter`/`Shift+Enter`, `Esc`), `SearchHighlightLayer` (yellow/orange highlights across zoom & rotation), and TopBar Search icon.
- [x] **P05 — Outline / bookmarks sidebar**
  - **Date:** 2026-11-28
  - **Branch:** `p05-outline`
  - **Notes:** Added `lib/pdf/outline.ts` (`extractPdfOutline` using `getOutline`/`getDestination`/`getPageIndex`, depth cap at 12, cycle guard, `http`/`https`/`mailto` external URL sanitization, and `resolveOutlineTargetPageIndex` mapping across reordered/deleted pages), `components/editor/outline-tree.tsx` (collapsible ARIA tree with arrow/Enter/Space keyboard navigation), and `Thumbnails | Bookmarks` tabs in `components/editor/sidebar.tsx` retaining cached thumbnails on switch. Added `tests/unit/p05-outline.test.tsx` (7 tests).
- [x] **P06 — Text selection and copy on the canvas**
  - **Date:** 2026-11-29
  - **Branch:** `p06-text-selection`
  - **Notes:** Added `"copy"` (`Copy Text`, shortcut `C`) editor mode, `lib/pdf/clipboard.ts` (`copyTextToClipboard` with `navigator.clipboard.writeText` + `textarea`/`execCommand("copy")` fallback), `components/editor/selectable-text-overlay.tsx` (transparent viewport-transform-aligned spans across zoom and `0°/90°/180°/270°` rotation with `ctx.measureText` horizontal `scaleX` stretching, floating `"Copy"` button on non-empty DOM selection, zero interference in `Select` mode), `"Copy line text"` button in `TextPropertiesPanel`, and `tests/unit/p06-text-selection.test.tsx` (8 tests). Staged `tests/corpus/GI-AIWMD affan.pdf`.
- [x] **P07 — Export dialog with Save As**
  - **Date:** 2026-11-29
  - **Branch:** `p07-export-dialog`
  - **Notes:** Added `lib/pdf/save-file.ts` (`sanitizePdfFilename`, `savePdfBytes` using `window.showSaveFilePicker` with `AbortError` silent cancel & `downloadPdfBytes` fallback + `PdfExportOptions` extension point), `components/editor/export-dialog.tsx` (Save As dialog with filename validation & summary), `components/tools/output-filename-input.tsx` wired into `/tools/merge`, `/tools/split`, and `/tools/images-to-pdf`, wired `ExportDialog` into `app/editor/page.tsx`, updated `tests/unit/editor-page.test.tsx`, and added `tests/unit/p07-export-dialog.test.tsx` (5 tests) + full page mount suite `tests/unit/p07-tools-pages.test.tsx` (3 tests).
- [x] **P08 — Print**
  - **Date:** 2026-11-29
  - **Branch:** `p08-print`
  - **Notes:** Added `lib/pdf/print-pdf.ts` (`printPdfBytes` creating a Blob URL into a hidden iframe, calling `contentWindow.print()` on load, cleaning up DOM + revoking URL on `afterprint` or 60s fallback timeout, with new-tab fallback when iframe printing is unsupported/mobile), added `Print PDF` button in `EditorTopBar`, added `Ctrl/Cmd+P` (`preventDefault` only when a document is open) + double-trigger lock in `app/editor/page.tsx` printing the current edited PDF (`runExportModifiedPDF`) or original `rawBytes`, and added `tests/unit/p08-print.test.tsx` (4 tests).
- [x] **P09 — Insert blank page, duplicate page, extract pages inside the editor**
  - **Date:** 2026-11-29
  - **Branch:** `p09-page-management`
  - **Notes:** Added `uid` & `sourceType` (`"original" | "blank"`) to `PDFPageInfo` and `pageUid` keying (`getPageUid`, `matchesPageKey`) across `annotations`, `textEdits`, `imageEdits`, `AnnotationLayer`, `TextLayer`, `ImageLayer`, `SelectableTextOverlay`, `EditorCanvasArea`, `EditorSidebar`, `search.ts`, `outline.ts`, and `exportModifiedPDF`. Added `insertBlankPage`, `duplicatePage`, and `duplicatePageBundle` in `lib/pdf/page-operations.ts`, isolated `copyPages()` calls for duplicate source pages + `addPage([w, h])` for blank pages in `lib/pdf/export-pdf.ts`, blank-page white canvas/thumbnail guards avoiding out-of-range `getPage`, and Sidebar Insert Blank / Duplicate / multi-select Extract actions wired through Undo/Redo. Added `tests/unit/p09-page-management.test.tsx` (5 tests).
- [x] **P10 — Split every N pages + PDF to images (introduces `jszip`)**
  - **Date:** 2026-11-29
  - **Branch:** `p10-split-and-images`
  - **Notes:** Installed `jszip` (`package.json` + `package-lock.json`); added `splitPdfIntoChunks`, `getPresetPageIndices` (`odd`/`even`), and `exportPdfPagesToImages` (`png`/`jpeg`, `72/150/300` DPI, per-page canvas & `pageProxy` cleanup, canvas dimension/pixel clamping + warnings) in `lib/pdf/tools.ts`; added `buildZipBytes`, `downloadFilesAsZip`, `downloadFileBytes`, `downloadBlob` in `lib/pdf/export-pdf.ts`; upgraded `/tools/split` with `Custom Ranges | Every N Pages | Individual Pages` modes, `Odd`/`Even` preset buttons, progress bar, and ZIP download; created `/tools/pdf-to-images` route + Home card + Header/Footer navigation links; added `tests/unit/p10-split-and-images.test.tsx` (5 tests).

---

## Findings

| capability | yes/no | evidence |
|---|---|---|
| 1a. `TextAnnotation` resized after placement | **Yes** | `RESIZE_CORNERS` (`nw`, `ne`, `sw`, `se`) rendered when `canResize` is true (`isSelected && activeTool === "select" && editingTextId !== annot.id && (annot.type === "image" \|\| annot.type === "text")`) in `components/editor/annotation-layer.tsx` (lines 41–71, 705–768); `computeResizedScreenRect` + `screenRectToPdfRect` update `width` (min `40pt`) and `height` (min `18pt`) on pointer up (`lines 417–483`). |
| 1b. Export wraps `TextAnnotation` text inside its width | **No** | `exportModifiedPDF` splits only on explicit newlines via `(textAnnot.text \|\| "").split("\n")` and calls `copiedPage.drawText(line, { x, y, size, font, color })` without `maxWidth` or glyph-width wrapping (`lib/pdf/export-pdf.ts`, lines 131–159). Screen preview uses CSS `whitespace-pre-wrap break-words` (`components/editor/annotation-layer.tsx`, line 852), so export can differ from on-screen wrapping. |
| 2a. `ImageAnnotation` resized after placement | **Yes** | Corner resize handles (`nw`, `ne`, `sw`, `se`) rendered when `canResize` is true in `components/editor/annotation-layer.tsx` (lines 705–768); `handleStartInteraction` (`lines 505–540`) + `computeResizedScreenRect` (`lines 401–425`) lock aspect ratio by default for `"image"` (`Shift` toggles free resize) and update `x`, `y`, `width` (min `12pt`), `height` (min `12pt`) (`lines 473–484`). (`computeResizedScreenRect` is shared from `lib/pdf/annotations.ts`, lines 211–274.) |
| 2b. `ImageAnnotation` rotated after placement | **No** | No per-annotation rotation handle, angle state, or rotate control exists in `components/editor/annotation-layer.tsx` (lines 871–943), and `exportModifiedPDF` calls `copiedPage.drawImage(embeddedImage, { x, y, width, height })` without passing `rotate` or reading `imageAnnot.rotation` (`lib/pdf/export-pdf.ts`, lines 183–190). |
| 3a. Fonts available to `TextAnnotation` | **Standard 14 subset only** (`Helvetica`, `TimesRoman`, `Courier`) | Restricted by type `fontFamily: "Helvetica" \| "TimesRoman" \| "Courier"` (`types/pdf.ts`, line 62), toolbar `<select>` options (`components/editor/toolbar.tsx`, lines 438–450), and `getStandardFont` (`lib/pdf/export-pdf.ts`, lines 67–82). Custom uploaded fonts and bundled Liberation Sans TTF are not supported for `TextAnnotation`. |
| 3b. Colors available to `TextAnnotation` | **4 presets in UI** (`#000000`, `#2563eb`, `#dc2626`, `#16a34a`) | Toolbar exposes `colorPalette` with Black, Blue, Red, and Green swatches only (`components/editor/toolbar.tsx`, lines 119–124, 456–470); default is `#000000` (`toolbar.tsx`, line 37). No arbitrary/hex color input or post-placement color picker exists. Export parses any hex via `hexToRgb` (`lib/pdf/export-pdf.ts`, line 134). |
| 3c. Bold / Italic supported on `TextAnnotation` | **No** | `TextAnnotation` has no `isBold` or `isItalic` properties (`types/pdf.ts`, lines 57–63), toolbar has no bold/italic toggles (`components/editor/toolbar.tsx`, lines 409–473), and `getStandardFont` embeds only regular `StandardFonts.Helvetica` / `TimesRoman` / `Courier` (`lib/pdf/export-pdf.ts`, lines 67–82). |

### Reference Gap-Only Specs for Missing File `PDF_EDITOR_PROMPTS.md` (P12 & P13)

- **P12 gaps only:** Add `isBold`, `isItalic`, `customFontId`, `align` and widen `fontFamily` to `string` in `types/pdf.ts`; add post-placement floating controls on selected `TextAnnotation` (font family/custom TTF, size, free hex color input, bold/italic, alignment) and edge width/height handles if needed alongside existing corner resize handles (`annotation-layer.tsx`); update `export-pdf.ts` `case "text"` to use `embedFontForStyle` (`font-manager.ts`), greedy + hard word wrap via `font.widthOfTextAtSize` within `annot.width`, and WinAnsi-to-LiberationSans fallback via `validateTextWithFontStyle`.
- **P13 gaps only:** Keep existing shared `computeResizedScreenRect` (`lib/pdf/annotations.ts`) and corner resize handles (`AnnotationLayer`), add per-image rotate 90° button + free rotation input/handle to `AnnotationLayer`, pass `rotate: degrees(...)` with visual-center `x`/`y` compensation in `export-pdf.ts` `case "image"`, and reuse `embedImageDataUrl` from `image-mutator.ts` instead of duplicating PNG/JPG decoding.
