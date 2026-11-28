# PDF Feature Audit & Implementation Roadmap

**Audit Date:** 2026-11-27  
**Repository Root:** `f:\vs\Projects\pdf`  
**Constraint:** Strictly client-side / browser-local architecture (zero server uploads, zero external API calls with document bytes).

---

## 1. Project Summary

### 1.1 Verified Tech Stack
From `package.json` and `next.config.ts`:
- **Framework:** `next` `16.4.3` (App Router, `cacheComponents: true`, `partialPrefetching: true`, `experimental.agentFeedback: true`, Turbopack CSS rule via `@tailwindcss/turbopack`)
- **UI & Styling:** `react` `19.3.0`, `react-dom` `19.3.0`, `tailwindcss` `^4`, `lucide-react` `^1.64.0`, `clsx` `^2.1.1`, `tailwind-merge` `^3.7.0`
- **PDF & Font Engine (100% Client-Side):**
  - `pdfjs-dist` `^5.4.624` (via `pdfjs-dist/legacy/build/pdf.mjs`, worker served locally from `public/pdf.worker.min.mjs`)
  - `pdf-lib` `^1.17.1` (with bundled `@pdf-lib/standard-fonts`)
  - `@pdf-lib/fontkit` `^1.1.1` (TTF/OTF embedding, bundled Liberation Sans fonts in `public/fonts/`)
- **Testing & Quality:** `typescript` `^5`, `eslint` `^9` (`eslint-config-next` `16.4.3`), `vitest` `^4.1.12`, `@vitejs/plugin-react` `^4.7.0`, `jsdom` `^27.0.1`, `@testing-library/react` `^16.3.3`, `@testing-library/dom` `^10.4.2`

### 1.2 Verification Commands Executed (Current Checkout)
| Command | Result | Details |
|---|---|---|
| `npx tsc --noEmit` | **PASS** (exit 0) | 0 TypeScript errors (`strict: true`) |
| `npm run lint` | **PASS** (exit 0) | 0 ESLint errors, 0 warnings |
| `npx vitest run` | **PASS** (exit 0) | **26 test files passed, 147 tests passed** in jsdom |

### 1.3 Network & Storage Privacy Check
Grep across `app/`, `components/`, and `lib/` for `fetch(`, `XMLHttpRequest`, `sendBeacon`, `http://`, `https://`, analytics trackers, and persistence APIs (`localStorage`, `sessionStorage`, `indexedDB`, `new Worker`):
- **Zero** `XMLHttpRequest`, **zero** `sendBeacon`, **zero** third-party URLs or analytics scripts, **zero** `localStorage`/`sessionStorage`/`indexedDB` document persistence.
- The only `fetch(url)` call in source code is `lib/pdf/font-manager.ts:138` (`loadLiberationSansFont`), which loads local static assets from `/fonts/LiberationSans-*.ttf`.
- PDF.js initializes its worker from local static file `/pdf.worker.min.mjs` (`lib/pdf/load-pdf.ts:31`).
- Fonts in `app/layout.tsx` use Next.js `next/font/google` (`Geist`, `Geist_Mono`), which self-hosts font files during Next.js build rather than streaming user data.

### 1.4 Complete Application Map

#### Routes (`app/`)
- `/` ([app/page.tsx](file:///f:/vs/Projects/pdf/app/page.tsx)) — Landing page, prominent `Dropzone`, `GlobalDropOverlay`, tool directory (`ToolCard`s), privacy pillars
- `/editor` ([app/editor/page.tsx](file:///f:/vs/Projects/pdf/app/editor/page.tsx)) — Interactive PDF editor workspace (`EditorTopBar`, `EditorToolbar`, `EditorSidebar`, `EditorCanvasArea`, `GlobalDropOverlay`)
- `/tools/merge` ([app/tools/merge/page.tsx](file:///f:/vs/Projects/pdf/app/tools/merge/page.tsx)) — Multi-PDF upload, queue reordering, and local merge export
- `/tools/split` ([app/tools/split/page.tsx](file:///f:/vs/Projects/pdf/app/tools/split/page.tsx)) — Thumbnail selection & page-range extraction (`1-3, 5, 8-10`)
- `/tools/images-to-pdf` ([app/tools/images-to-pdf/page.tsx](file:///f:/vs/Projects/pdf/app/tools/images-to-pdf/page.tsx)) — PNG/JPEG/WebP conversion with A4/Letter/Fit, orientation, margins
- `/privacy` ([app/privacy/page.tsx](file:///f:/vs/Projects/pdf/app/privacy/page.tsx)) — Local processing architecture & privacy policy page

#### Major Components (`components/`)
- **Editor:** `EditorTopBar` (`top-bar.tsx`), `EditorToolbar` (`toolbar.tsx`), `EditorSidebar` (`sidebar.tsx`), `EditorCanvasArea` (`canvas-area.tsx`), `ImageLayer` (`image-layer.tsx`), `ImagePropertiesPanel` (`image-properties-panel.tsx`), `TextLayer` (`text-layer.tsx`), `TextPropertiesPanel` (`text-properties-panel.tsx`), `TypographyToolbar` (`typography-toolbar.tsx`), `AnnotationLayer` (`annotation-layer.tsx`)
- **Layout & Navigation:** `Header` (`components/layout/header.tsx`), `Footer` (`components/layout/footer.tsx`), `ToolCard` (`components/tools/tool-card.tsx`)
- **Upload & UI Primitives:** `Dropzone` (`dropzone.tsx`), `GlobalDropOverlay` (`global-drop-overlay.tsx`), `Button`, `Badge`, `Dialog` (+ `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogCloseButton`), `StatusMessage`

#### Editor Tools & Toolbar Actions (`components/editor/toolbar.tsx` & `top-bar.tsx`)
- **Tools (`EditorTool`):**
  1. `select` ("Select" — select & edit PDF text blocks, embedded PDF images, and overlay annotations)
  2. `hand` ("Pan Hand" — cursor-grab mode; note: canvas relies on native overflow scrollbars rather than pointer drag-to-pan)
  3. `text` ("Text Overlay" — place floating `TextAnnotation` with font family, size, color)
  4. `image` ("Image Overlay" — opens file picker `image/png,image/jpeg,image/webp` for `ImageAnnotation`)
  5. `draw` ("Freehand Pen" — stroke width `2..8px`, color palette)
  6. `highlight` ("Highlight" — translucent highlight rectangle, opacity `20%/35%/50%`)
- **Top Bar & Toolbar Actions:** Open PDF, Close Document, Undo (`Ctrl+Z`), Redo (`Ctrl+Y`/`Ctrl+Shift+Z`), Toggle Sidebar, Export PDF, Zoom Out (`50%` min), Zoom In (`300%` max), Reset Zoom / Fit, Rotate Current Page (`+90°`). Sidebar actions: Rotate CCW/CW, Move Page Up/Down, Drag Reorder, Delete Page.

#### Keyboard Shortcuts Verified
- `Ctrl+Z` / `Cmd+Z` — Undo (`app/editor/page.tsx:166-195`)
- `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z` — Redo (`app/editor/page.tsx:166-195`)
- `ArrowLeft` / `PageUp`, `ArrowRight` / `PageDown` — Previous / Next Page (`components/editor/canvas-area.tsx:340-365`)
- `Escape` — Close `Dialog` (`dialog.tsx:14`), deselect `TextLayer` (`text-layer.tsx:106`), deselect `ImageLayer` (`image-layer.tsx:180`), deselect/cancel `AnnotationLayer` (`annotation-layer.tsx:114` & inline `<textarea>`), cancel inline text editing in `TextPropertiesPanel`
- `Delete` / `Backspace` — Delete selected `AnnotationLayer` overlay (`annotation-layer.tsx:110`), selected `TextLayer` block (`text-layer.tsx:109`), or selected `ImageLayer` image (`image-layer.tsx:183`)
- `Enter` / `Ctrl+Enter` / `Cmd+Enter` — Save/apply inline overlay edits, PDF text edits, coordinate inputs, and dropzone activation (`Space`/`Enter`)
- `Shift` (held during `ImageLayer` corner resize) — Toggle proportional aspect lock (`image-layer.tsx:214`)
- *Note:* Tooltips in `toolbar.tsx` advertise `(V)`, `(H)`, `(+)`, `(-)`, **but no keyboard listeners implement those shortcuts.**

#### Exported Functions in `lib/pdf/`
- `lib/pdf/load-pdf.ts`: `ensurePdfWorker`, `loadPDFDocument`
- `lib/pdf/render-pdf.ts`: `renderPDFPageToCanvas`, `renderPageThumbnail`
- `lib/pdf/page-operations.ts`: `normalizeRotation`, `rotatePage`, `reorderPages`, `deletePage`
- `lib/pdf/tools.ts`: `mergePDFDocuments`, `splitOrExtractPDF`, `parsePageRanges`, `imagesToPDF`, `readImageFileAsBytes`
- `lib/pdf/annotations.ts`: `screenToPdfCoordinates`, `pdfToScreenCoordinates`, `screenRectToPdfRect`, `pdfRectToScreenRect`, `hexToRgb`, `generateAnnotationId`, `getAnnotationTimestamp`, `isPointInsideRect`
- `lib/pdf/export-pdf.ts`: `exportModifiedPDF`, `downloadPdfBytes`
- `lib/pdf/pending-file.ts`: `setPendingPdfFile`, `getAndClearPendingPdfFile`
- `lib/pdf/text-bounds.ts`: `normalizeFontFamily`, `computeItemBounds`, `unionBounds`, `areItemsOnSameLine`
- `lib/pdf/text-extraction.ts`: `clearTextExtractionCache`, `extractPageText`, `clusterItemsIntoBlocks`
- `lib/pdf/font-manager.ts`: `getFontkit`, `preloadBundledLiberationFont`, `loadLiberationSansFont`, `registerCustomFont`, `getRegisteredCustomFonts`, `getRegisteredCustomFontById`, `clearRegisteredCustomFonts`, `getAvailableFontCatalog`, `isTextSupportedByWinAnsi`, `validateTextWithFontStyle`, `recommendSubstituteFont`, `embedFontForStyle`
- `lib/pdf/editing-engine/encoding.ts`: `parseToUnicodeCMap`, `decodePdfStringBytes`, `inspectFontsFromResources`, `inspectPageFonts`, `validateTextForFont`, `encodeTextToPdfBytes`, `computeTextAdvanceWidth`
- `lib/pdf/editing-engine/form-xobject-utils.ts`: `decodePdfStreamBytes`, `readMatrixFromDict`, `invertAffineMatrix`, `expandFormBBoxForPageRect`, `resolveXObjectEntry`, `getXObjectSubtypesFromResources`, `ensureIsolatedResourcesDict`, `registerResourceInResourcesDict`, `ensurePageMutableResources`, `buildFlateRawStreamWithDict`
- `lib/pdf/editing-engine/form-xobject-session.ts`: `PageStreamSession`
- `lib/pdf/editing-engine/content-stream-parser.ts`: `bytesToLatin1`, `latin1ToBytes`, `multiplyMatrices`, `inverseTransformDelta`, `extractPageContentStreamBytes`, `getPageCropBoxOffset`, `tokenizeContentStream`, `parseContentStream`, `extractStreamTextOps`
- `lib/pdf/editing-engine/content-stream-writer.ts`: `formatPdfNumber`, `formatTmOperator`, `formatPdfLiteralString`, `formatPdfHexString`, `buildTextShowSequence`, `applyStreamPatches`, `writePageContentStream`
- `lib/pdf/editing-engine/text-locator.ts`: `locateTextBlockInStream`
- `lib/pdf/editing-engine/editing-capabilities.ts`: `evaluateBlockCapability`, `validateReplacementForCapability`, `analyzePageTextCapabilities`, `analyzePageContent`
- `lib/pdf/editing-engine/image-extractor.ts`: `computeImageBoundsFromCtm`, `extractPageImagesFromLeaf`, `extractImagesFromPdfBytes`
- `lib/pdf/editing-engine/image-mutator.ts`: `embedImageDataUrl`, `applyImageEditsToPageAsync`
- `lib/pdf/editing-engine/text-mutator.ts`: `invertMatrix2D`, `hasStyleChanges`, `applySingleTextEditToRawStream`, `applyTextEditsToPage`, `applyTextEditsToPageAsync`
- `lib/pdf/editing-engine/preview-builder.ts`: `buildSinglePagePreviewPdf`
- (`lib/validation/file-validation.ts`: `DEFAULT_MAX_FILE_SIZE_BYTES`, `DEFAULT_MAX_PAGE_COUNT`, `SUPPORTED_PDF_MIME_TYPES`, `SUPPORTED_IMAGE_MIME_TYPES`, `validatePdfFile`, `validateImageFile`, `validatePageCount`)

---

## 2. Feature Audit Matrix

| # | Feature | Tier | Status | Evidence |
|---|---|---|---|---|
| 1 | Open PDF (picker, drag-drop), large files without UI freeze | Basic | **PARTIAL** | `Dropzone`, `GlobalDropOverlay`, `loadPDFDocument` (`/pdf.worker.min.mjs`); hard 50 MB/500p cap in `file-validation.ts`; eager thumbnails in `sidebar.tsx`; `pdf-lib` work runs on main thread (`load-pdf.test.ts`, `validation.test.ts`, `dropzone-component.test.tsx`, `global-drop-and-image-drag.test.tsx`) |
| 2 | Smooth page rendering, zoom, fit-to-width, navigation | Basic | **PARTIAL** | `renderPDFPageToCanvas` (`lib/pdf/render-pdf.ts`), zoom 50%–300%, prev/next nav (`canvas-area.tsx`); `handleFitToWidth` (`app/editor/page.tsx:875`) hardcodes `zoom = 1.0` and `fitToWidth` prop is ignored in `canvas-area.tsx`; no continuous multi-page scroll (`toolbar-component.test.tsx`) |
| 3 | Page thumbnails sidebar | Basic | **PRESENT** | `EditorSidebar` (`components/editor/sidebar.tsx`) + `renderPageThumbnail` (`lib/pdf/render-pdf.ts`) with rotation badges & responsive drawer; also `app/tools/split/page.tsx` |
| 4 | Outline/bookmarks sidebar | Basic | **MISSING** | No calls to `pdfDocProxy.getOutline()` or `/Outlines` parsing anywhere in `app/`, `components/`, or `lib/` |
| 5 | Text search with highlighted matches & next/previous | Basic | **MISSING** | No search query state, match highlighting layer, or document-wide search index |
| 6 | Text selection and copy | Basic | **PARTIAL** | `TextLayer` + `TextPropertiesPanel` (`select-text` preview box) copies clicked line blocks; canvas has `select-none` (`text-layer.tsx:206`) with no native character/word drag selection or `Ctrl+C` canvas copy (`text-layer.test.tsx`) |
| 7 | Page management (rotate, delete, reorder, insert blank, extract) | Basic | **PARTIAL** | `rotatePage`, `deletePage`, `reorderPages` (`lib/pdf/page-operations.ts`), HTML5 drag reorder (`sidebar.tsx`), extract via `/tools/split` (`splitOrExtractPDF`); **insert blank/duplicate page** is missing (`page-operations.test.ts`, `export-pdf.test.ts`) |
| 8 | Merge PDFs | Basic | **PRESENT** | `mergePDFDocuments` (`lib/pdf/tools.ts`) & `MergePdfPage` (`app/tools/merge/page.tsx`) with reordering & validation (`pdf-tools.test.ts`) |
| 9 | Split PDFs (ranges, every N pages) | Basic | **PARTIAL** | `splitOrExtractPDF`, `parsePageRanges` (`lib/pdf/tools.ts`), `SplitPdfPage` (`app/tools/split/page.tsx`); supports ranges & thumbnails; **split every N pages** & multi-file ZIP output missing (`pdf-tools.test.ts`) |
| 10 | Download/export, save-as with filename | Basic | **PARTIAL** | `exportModifiedPDF` + `downloadPdfBytes` (`lib/pdf/export-pdf.ts`); hardcoded `${baseName}-edited.pdf` / `merged-document.pdf` with no editable Save-As filename UI (`export-pdf.test.ts`, `e2e-workflow.test.ts`) |
| 11 | Print | Basic | **MISSING** | No `window.print()`, `@media print`, or print trigger in any route or toolbar |
| 12 | Dark mode / responsive/mobile layout | Basic | **PARTIAL** | OS `prefers-color-scheme: dark` Tailwind classes (`globals.css`), responsive sidebar/toolbar menus (`sidebar.tsx`, `toolbar.tsx`); no manual theme toggle, no pinch/touch pan optimization |
| 13 | Annotations (highlight, underline, strike, sticky, freehand, shapes, arrows, stamps) | Intermediate | **PARTIAL** | `AnnotationLayer` + `exportModifiedPDF` implement `draw`, `highlight`, `text`, `image`; **underline, strikethrough, sticky notes, shapes, arrows, stamps** missing (`annotations.test.ts`, `annotations-export.test.ts`) |
| 14 | Add text boxes (font, size, color, position, drag/resize) | Intermediate | **PARTIAL** | `TextAnnotation` in `AnnotationLayer` & `export-pdf.ts` supports font (3 Standard14), size, color, inline edit, move, delete; **no resize handles** and no Unicode/LiberationSans font support on overlay text (`overlay-and-text-ux.test.tsx`) |
| 15 | Add images (insert, move, resize, rotate) | Intermediate | **PARTIAL** | `ImageAnnotation` in `AnnotationLayer` & `app/editor/page.tsx` supports insert (PNG/JPG/WebP), drag-to-move, delete, export; **no resize handles and no rotate controls** on overlay images (`global-drop-and-image-drag.test.tsx`, `overlay-and-text-ux.test.tsx`) |
| 16 | Edit or replace existing embedded images | Intermediate | **PRESENT** | `extractPageImagesFromLeaf` (`image-extractor.ts`), `applyImageEditsToPageAsync` (`image-mutator.ts`), `ImageLayer`, `ImagePropertiesPanel`, `buildSinglePagePreviewPdf`, `exportModifiedPDF` (`image-and-form-editing.test.ts`, `image-editing-ui.test.tsx`) |
| 17 | Form filling (text, checkbox, radio, dropdown) and flatten | Intermediate | **MISSING** | No `PDFForm` / AcroForm widget extraction, interactive overlay inputs, or `.flatten()` support |
| 18 | Visual signature (draw / type / upload image) with placement | Intermediate | **MISSING** | No dedicated signature modal, cursive type generator, reusable signature store, or signature placement tool |
| 19 | Compression/optimization presets (downsampling, object streams) | Intermediate | **MISSING** | Uses default `pdfDoc.save()`; no image downsampling, stream optimization UI, or compression presets |
| 20 | Images to PDF; PDF to images (PNG/JPG, DPI choice) | Intermediate | **PARTIAL** | `imagesToPDF` (`lib/pdf/tools.ts`, `/tools/images-to-pdf`, `pdf-tools.test.ts`) works; **PDF to images export** with PNG/JPG & DPI choice is missing |
| 21 | Export to Word/Excel/PowerPoint (basic) | Intermediate | **MISSING** | No `.docx` / `.xlsx` / `.pptx` conversion library or exporter |
| 22 | Password protect/unlock and permissions | Intermediate | **MISSING** | `loadPDFDocument` & `tools.ts` catch `"PasswordException"` and show an error (`ignoreEncryption: false`); no password unlock prompt, no decrypt-on-open, no write encryption/permissions (`pdf-lib` lacks native encryption) |
| 23 | Metadata editing | Intermediate | **MISSING** | No PDF `/Info` or XMP inspector/editor (`getTitle`/`setTitle`, author, keywords, etc.) |
| 24 | Undo/redo across ALL edit types | Intermediate | **PRESENT** | `EditorHistorySnapshot` (`pages`, `annotations`, `textEdits`, `imageEdits`) + `Ctrl+Z`/`Ctrl+Y`/`Ctrl+Shift+Z` + `EditorTopBar` buttons in `app/editor/page.tsx` *(no dedicated UI integration test for `EditorPage` Undo/Redo)* |
| 25 | Autosave/recovery from crash or accidental tab close | Intermediate | **MISSING** | Zero `indexedDB`/`localStorage` persistence (`beforeunload` prompt only in `app/editor/page.tsx:118`); documented as intentional in `app/privacy/page.tsx` |
| 26 | Keyboard shortcuts and accessibility of the UI itself | Intermediate | **PARTIAL** | `Ctrl+Z/Y`, arrows, `Esc`, `Del/Backspace`, ARIA labels/roles (`ui-components.test.tsx`, `dialog-component.test.tsx`, `image-editing-ui.test.tsx`); advertised `(V)/(H)/(+)/(-)` shortcuts unimplemented in `toolbar.tsx`, `Dialog` lacks Tab focus trap |
| 27 | True text editing inside existing paragraphs (reflow, matching, Unicode, RTL, ligatures, subset) | Advanced | **PARTIAL** | Single-line `PDFTextBlock` & Form XObject stream edit/delete/move/style, ToUnicode/CID + `@pdf-lib/fontkit` Unicode LiberationSans & custom TTF (`content-stream-parser.test.ts`, `text-mutator.test.ts`, `text-editing-integration.test.ts`, `typography-export.test.tsx`, `image-and-form-editing.test.ts`); **missing paragraph reflow, RTL/BiDi shaping, ligature shaping, Type3/Symbol text rewrite** |
| 28 | Font handling: detect missing fonts, user font upload, fallback warnings | Advanced | **PARTIAL** | `inspectFontsFromResources`, `evaluateBlockCapability`, `registerCustomFont`, `TypographyToolbar` (`.ttf`/`.otf` upload & warnings in `font-manager.test.ts`); missing document-wide font audit UI, `.woff` decompression in `registerCustomFont` (`accept` includes `.woff` but `@pdf-lib/fontkit` expects raw SFNT unless unwrapped), and missing PDF.js canvas fallback alerts |
| 29 | OCR for scanned PDFs with searchable text layer | Advanced | **MISSING** | No OCR engine (`tesseract.js`) and no invisible OCR PDF text-layer writer |
| 30 | Permanent redaction (content removed from streams, metadata, hidden text) | Advanced | **MISSING** | Only whole-block deletion (`text-mutator.ts`) / image deletion; no region-based stream/path clipping redaction, search-and-redact, or metadata/hidden-text scrubber |
| 31 | Cryptographic signatures (PKCS#7/PAdES, certs, timestamps) & verification | Advanced | **MISSING** | No `/Sig` ByteRange inspection, PKCS#7/CMS generation, certificate parsing, or verification |
| 32 | Form creation (add fields, properties, JS calculations/validation) | Advanced | **MISSING** | No AcroForm authoring UI or `pdfDoc.getForm().create*` builders |
| 33 | Compare two PDFs (text diff and visual diff) | Advanced | **MISSING** | No dual-document diff engine or side-by-side comparison route |
| 34 | Watermarks, headers/footers, page numbers, Bates numbering | Advanced | **MISSING** | No batch overlay stamping engine or route/dialog |
| 35 | Batch processing of many files | Advanced | **MISSING** | Only `/tools/merge` & `/tools/images-to-pdf` accept multi-file inputs into a single PDF; no multi-file job runner or ZIP packager |
| 36 | PDF/A conversion and PDF/UA accessibility tagging | Advanced | **MISSING** | No `/OutputIntents` ICC embedding, PDF/A compliance sanitization, or `/StructTreeRoot` tagging |
| 37 | Repair of corrupted/malformed PDFs | Advanced | **MISSING** | Invalid PDFs fail cleanly with errors (`load-pdf.test.ts`); no xref/stream repair engine |
| 38 | Embedded attachments (list/add/extract) | Advanced | **MISSING** | No `/EmbeddedFiles` inspection, extraction, or `pdfDoc.attach()` UI |
| 39 | Linearization (fast web view) | Advanced | **MISSING** | Standard `pdfDoc.save()` output only; no byte-serving optimization / linearization |
| 40 | Crop/resize pages, page boxes, N-up/booklet layouts | Advanced | **MISSING** | `getPageCropBoxOffset` reads boxes only; no UI or mutator to crop/scale MediaBox/CropBox or impose N-up/booklets |
| 41 | Hyperlink creation and editing, internal links | Advanced | **MISSING** | Canvas ignores `/Link` annotations; export cannot create URI or GoTo links |
| 42 | AI features (summarize, chat, translate), privacy-compatible | Advanced | **MISSING** | No WebGPU/WASM local model integration |
| 43 | PWA / offline support | Advanced | **MISSING** | No Web App Manifest (`manifest.webmanifest`) and no Service Worker offline cache in `public/` or `app/` |

---

## 3. Tier Status Counts

| Tier | PRESENT | PARTIAL | MISSING | UNVERIFIED | Total |
|---|---|---|---|---|---|
| **Basic** | 2 | 7 | 3 | 0 | **12** |
| **Intermediate** | 2 | 5 | 7 | 0 | **14** |
| **Advanced** | 0 | 2 | 15 | 0 | **17** |
| **TOTAL** | **4** | **14** | **25** | **0** | **43** |

---

## 4. Detailed Implementation Plans (All `PARTIAL` & `MISSING` Features)

### BASIC TIER

#### #1 Open PDF (picker, drag-drop), handle large files without freezing the UI — `PARTIAL`
1. **Missing/Broken:** Hard 50 MB / 500-page rejection in `lib/validation/file-validation.ts`; `EditorSidebar` renders all page thumbnails eagerly on load (`components/editor/sidebar.tsx:63-104`); `pdf-lib` loads, analyzes streams (`analyzePageContent`), and exports (`exportModifiedPDF`) on the main UI thread.
2. **Recommended Approach:** Existing stack + native **Web Worker** (`new Worker(new URL(..., import.meta.url))`) for `pdf-lib` parsing/mutation/export, plus `IntersectionObserver` lazy thumbnail rendering and streaming/progressive limits up to 150 MB (with warning banners instead of hard blocks above 50 MB). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/workers/pdf-lib.worker.ts` & client RPC wrapper `lib/pdf/workers/pdf-worker-client.ts` transferring `Uint8Array` via `Transferable` buffers (returning cloned bytes cleanly so source memory isn't neutered unexpectedly).
   - Update `lib/pdf/editing-engine/editing-capabilities.ts` (`analyzePageContent`), `lib/pdf/editing-engine/preview-builder.ts`, `lib/pdf/export-pdf.ts`, and `lib/pdf/tools.ts` to support running inside the Web Worker with progress callbacks (`onProgress(pct)`).
   - Update `components/editor/sidebar.tsx` to use `IntersectionObserver` (`rootMargin: "200px"`) so `renderPageThumbnail` only renders visible +/- 5 thumbnails, LRU-evicting distant data URLs above 100 pages.
   - Update `lib/validation/file-validation.ts` to distinguish soft warning thresholds (50 MB / 300 pages) from hard OOM caps (e.g., 150 MB / 1000 pages).
4. **UI Location:** `/editor` (`EditorSidebar`, loading progress banner in `app/editor/page.tsx`), `/tools/merge`, `/tools/split`.
5. **Edge Cases & Failure Modes:** `Transferable` neutering original `rawBytes` in caller -> always pass `.slice()` or copy back cleanly; Worker initialization fallback if browser blocks module workers in strict CSP -> fall back automatically to main-thread execution; memory pressure on Safari iOS (<512 MB tab limit) -> warn user above 50 MB.
6. **Test Plan:** Unit test `IntersectionObserver` thumbnail deferral in `sidebar-lazy.test.tsx`; test worker RPC fallback & non-neutering of `rawBytes` in `worker-client.test.ts`; test 100-page synthetic PDF fixture load/export latency.
7. **Effort & Dependencies:** **M**; independent foundation that accelerates #19, #34, #35.

#### #2 Smooth page rendering, zoom, fit-to-width, page navigation — `PARTIAL`
1. **Missing/Broken:** `handleFitToWidth` in `app/editor/page.tsx:875` hardcodes `setZoom(1.0)` while `EditorCanvasArea` ignores the `fitToWidth` prop (`canvas-area.tsx:75-101`); single-page rendering only (no continuous scroll mode, no page-number jump input, no Fit-to-Page mode).
2. **Recommended Approach:** Existing stack (`ResizeObserver` on `containerRef` in `EditorCanvasArea` + virtualized page viewport or single/continuous toggle). Zero new dependencies.
3. **Steps:**
   - Wire `ResizeObserver` on `containerRef` inside `components/editor/canvas-area.tsx` computing `availableWidth = clientWidth - padding` and rotated page width (`rotation % 180 === 90 ? height : width`), emitting `onComputedZoomChange` back to `app/editor/page.tsx` when `fitToWidth === true`.
   - Add editable `Page [input] of N` jump box in `components/editor/canvas-area.tsx` floating bottom/top nav bar and `Fit Width` / `Fit Page` buttons in `components/editor/toolbar.tsx`.
   - Optionally add a "Single Page / Continuous Scroll" toggle using virtualized page slots (`IntersectionObserver` mounting canvas + `ImageLayer`/`TextLayer` only for nearby 3 pages).
4. **UI Location:** `EditorToolbar` (Zoom group), `EditorCanvasArea` floating page bar.
5. **Edge Cases & Failure Modes:** Rotation 90°/270° swapping intrinsic width/height for fit calculation; `fitToWidth` feedback loop with scrollbar appearing/disappearing -> debounce resize or reserve `scrollbar-gutter: stable`.
6. **Test Plan:** `canvas-area.test.tsx` mocking `ResizeObserver` to assert 612pt page inside 1288px container yields ~2.0 zoom at 0° and calculates height at 90°; test page-jump input validation (`0`, `>numPages`, `NaN`).
7. **Effort & Dependencies:** **S** (Fit-to-Width + page jump) / **M** (continuous virtual scroll); no prerequisites.

#### #4 Outline/bookmarks sidebar — `MISSING`
1. **Missing/Broken:** No PDF document outline (`/Outlines`) viewer or destination navigation.
2. **Recommended Approach:** Existing `pdfjs-dist` API (`pdfDocProxy.getOutline()` and `pdfDocProxy.getDestination(dest)` / `getPageIndex(ref)`). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/outline.ts` (`extractPdfOutline(pdfDocProxy): Promise<OutlineNode[]>` resolving destination page indices & explicit XYZ/Fit coordinates cleanly).
   - Create `components/editor/outline-tree.tsx` (collapsible recursive tree with keyboard navigation).
   - Update `components/editor/sidebar.tsx` to add a 2-tab header: **Thumbnails** | **Bookmarks** (switching view without discarding cached thumbnails).
4. **UI Location:** `/editor` -> `EditorSidebar` top tab bar.
5. **Edge Cases & Failure Modes:** Deeply nested or cyclic outline trees (cap depth to 12 & track visited nodes); external URI bookmarks (display safely without auto-navigating or mark external URL clearly); PDFs with empty outlines (clean empty state message); page reordering changing index vs `originalPageIndex` (resolve target by matching `page.pageIndex` in `pages` array!).
6. **Test Plan:** Unit test `extractPdfOutline` using a `pdf-lib` document containing custom `/Outlines` + nested child items, asserting resolved `pageIndex` matches after `reorderPages`.
7. **Effort & Dependencies:** **S**; uses `loadPDFDocument`.

#### #5 Text search with highlighted matches & next/previous — `MISSING`
1. **Missing/Broken:** No full-document search, match index, match highlight boxes, or Next/Prev cycling.
2. **Recommended Approach:** Build a lazy/progressive client-side search index over `pageProxy.getTextContent()` (reusing `extractPageText` caching/clustering utilities from `lib/pdf/text-extraction.ts`, plus `textEdits` overrides so edited text is searchable!). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/search.ts` (`searchDocumentText(pdfDocProxy, query, textEdits, options)` yielding per-page `SearchMatch[]` with exact PDF bounding rectangles derived from matched character offsets inside `PDFTextItem.bounds`).
   - Create `components/editor/search-bar.tsx` (floating `Ctrl+F` overlay with query input, Case Sensitive / Whole Word toggles, `Match X of Y`, Next/Prev buttons, `Esc` close).
   - Create `components/editor/search-highlight-layer.tsx` rendered inside `EditorCanvasArea` highlighting all current-page matches in yellow and the active match in orange via `pdfRectToScreenRect`.
   - Wire `Ctrl+F`/`Cmd+F` inside `app/editor/page.tsx` when a document is open.
4. **UI Location:** `/editor` -> `EditorTopBar` search icon + floating top-right `SearchBar` inside `EditorCanvasArea`.
5. **Edge Cases & Failure Modes:** Matches spanning multiple `PDFTextItem` chunks on one line; searching a 300-page PDF blocking UI -> chunk across `requestAnimationFrame` / yield every 10 pages with abort controller on query change; matches inside deleted or edited `textEdits` must reflect current text rather than stale bytes; rotated pages & zoom sync.
6. **Test Plan:** Unit test `searchDocumentText` across multi-page + multi-item lines + `textEdits` (deleted and replaced text); UI test `SearchBar` + `SearchHighlightLayer` verifying `Enter`/Next advances page automatically.
7. **Effort & Dependencies:** **M**; complements #6.

#### #6 Text selection and copy — `PARTIAL`
1. **Missing/Broken:** `TextLayer` (`components/editor/text-layer.tsx:206`) sets `select-none` and forces full-line click selection; users cannot drag-select specific words/phrases directly on the PDF canvas or copy with `Ctrl+C`.
2. **Recommended Approach:** Mount PDF.js's official transparent `TextLayer` (or aligned `<span>` runs positioned from `PDFTextItem` transforms at `select-text`) in a dedicated **Read/Copy** or non-destructive text-selection mode / layer underneath interactive handles, or allow `Alt`/drag-select in `hand`/reader mode + `Ctrl+C` copying highlighted PDF text. Note: keep `TextLayer` editing clickboxes clean in `select` mode or separate **Text Select (Copy)** vs **Edit Content** cleanly! Zero new dependencies (`pdfjs-dist` already includes `TextLayer`!).
3. **Steps:**
   - Create `components/editor/selectable-text-overlay.tsx` using `pdfjsLib.TextLayer` (or aligned transparent spans from `extractPageText`) active when `activeTool === "hand"` (or a new `"copy-text"` cursor tool in `EditorToolbar`).
   - Support browser native `window.getSelection()` + `Ctrl+C`, plus a subtle floating `"Copy Selection"` button when non-empty text is selected on the canvas.
   - Add a quick `"Copy Line Text"` icon button in `TextPropertiesPanel` (`navigator.clipboard.writeText`).
4. **UI Location:** `EditorToolbar` (Text Copy cursor mode or active during Pan/Read), `EditorCanvasArea`, `TextPropertiesPanel`.
5. **Edge Cases & Failure Modes:** Overlapping DOM text spans drifting from canvas pixels at non-100% zoom or 90°/180°/270° rotation -> align spans strictly via `viewport.transform` from `pdfjs-dist`; `navigator.clipboard` missing in insecure contexts -> fallback to `document.execCommand("copy")` or textarea copy; avoid blocking `TextLayer` clicks in `select` mode.
6. **Test Plan:** Component test rendering selectable spans at 150% zoom & 90° rotation, plus clipboard copy button mock in `TextPropertiesPanel`.
7. **Effort & Dependencies:** **M**; complements #5 & #13 (highlight/underline/strikethrough on selected text!).

#### #7 Page management: rotate, delete, reorder, insert blank, extract — `PARTIAL`
1. **Missing/Broken:** **Insert blank page** (and duplicate page / insert pages from another PDF inside `/editor`) is missing; extracting selected pages requires leaving `/editor` for `/tools/split`.
2. **Recommended Approach:** Existing stack (`pdf-lib` + `page-operations.ts`). Because `exportModifiedPDF` reads from `originalBytes` by `page.pageIndex`, blank/inserted pages require extending `PDFPageInfo` with `sourceType?: "original" | "blank" | "external"` (and optional `externalBytes?: Uint8Array`).
3. **Steps:**
   - Extend `PDFPageInfo` in `types/pdf.ts` (`sourceType?: "original" | "blank"`, optional `externalDocId?: string` / `externalPageIndex?: number`).
   - Add `insertBlankPage(pages, afterIndex, dimensions?)` and `duplicatePage(...)` in `lib/pdf/page-operations.ts`.
   - Update `lib/pdf/export-pdf.ts` (`exportModifiedPDF`) and `components/editor/canvas-area.tsx` / `sidebar.tsx` to render blank pages cleanly on `<canvas>` (fill white without calling `pdfDocProxy.getPage(pageNumber)` out-of-bounds!) and generate blank pages via `newPdfDoc.addPage([dims.width, dims.height])` on export.
   - Add **Insert Blank Page** & **Extract Current/Selected Pages** buttons in `EditorSidebar` page action toolbar.
4. **UI Location:** `EditorSidebar` action bar (`Insert Blank`, `Duplicate`, `Extract`) and `app/editor/page.tsx`.
5. **Edge Cases & Failure Modes:** `pdfDocProxy.getPage(...)` throwing out-of-range error if a blank page has synthetic `pageIndex = -1` -> branch rendering/extraction cleanly when `sourceType === "blank"`; `annotations`/`textEdits`/`imageEdits` keyed by `pageIndex` must key blank pages by a unique synthetic negative index or `page.uid` so two blank pages don't share annotations!
6. **Test Plan:** Unit tests for `insertBlankPage`, `duplicatePage`, unique ID isolation on 2 blank pages with annotations, and `exportModifiedPDF` reopen validation.
7. **Effort & Dependencies:** **M**; fits cleanly into `EditorHistorySnapshot` Undo/Redo.

#### #9 Split PDFs (ranges, every N pages) — `PARTIAL`
1. **Missing/Broken:** Currently only extracts a single PDF matching custom ranges (`1-3, 5`). Missing **Split Every N Pages** (fixed chunking), **Extract Every Page as Separate PDF**, and **Even/Odd presets**.
2. **Recommended Approach:** Existing stack for single-range/even-odd + **`jszip`** (`~100 KB minified`, MIT/GPLv3 dual-licensed) ONLY for multi-file `.zip` download when splitting produces >=2 output PDFs.
3. **Steps:**
   - Add `splitPdfIntoChunks(bytes, chunkSize)` and `getPresetPageIndices(totalPages, "even" | "odd")` in `lib/pdf/tools.ts`.
   - Install `jszip` (browser-local ZIP generation in memory) and add `downloadFilesAsZip(files: { name: string; bytes: Uint8Array }[], zipName)` in `lib/pdf/export-pdf.ts`.
   - Add mode tabs in `app/tools/split/page.tsx`: **Custom Ranges** | **Every N Pages** | **Individual Pages**, with Odd/Even quick buttons.
4. **UI Location:** `/tools/split` (`SplitPdfPage`).
5. **Edge Cases & Failure Modes:** Chunk size `<= 0` or `> pageCount`; browser memory exhaustion on splitting 400 pages into 400 independent PDFs inside a single ZIP -> stream chunks sequentially & report progress bar; browsers blocking multiple rapid downloads without ZIP.
6. **Test Plan:** Unit tests for `splitPdfIntoChunks(10 pages, chunk 3 -> [3,3,3,1])`, Odd/Even helpers, and valid ZIP output check.
7. **Effort & Dependencies:** **S** (with `jszip`).

#### #10 Download/export, save-as with filename — `PARTIAL`
1. **Missing/Broken:** All routes hardcode download names (`${baseName}-edited.pdf`, `merged-document.pdf`, etc.) with no Save-As input or dialog.
2. **Recommended Approach:** Existing stack (`Dialog` + File System Access API `window.showSaveFilePicker()` with graceful `downloadPdfBytes` anchor fallback on Firefox/Safari). Zero new dependencies.
3. **Steps:**
   - Create `components/editor/export-dialog.tsx` with filename input (sanitizing forbidden filesystem chars, auto-appending `.pdf`), file summary (pages, pending edits/annotations), and optional native `showSaveFilePicker` Save-As flow.
   - Update `app/editor/page.tsx` (`handleExportPDF`) and utility routes (`merge`, `split`, `images-to-pdf`) with inline filename inputs.
4. **UI Location:** `EditorTopBar` (`Export PDF` -> opens compact Export/Save-As modal or inline filename input in `merge`/`split`/`images-to-pdf`).
5. **Edge Cases & Failure Modes:** Empty filename or whitespace; user cancelling `showSaveFilePicker` (`AbortError` shouldn't show error banner!); SSR window checks.
6. **Test Plan:** Component test for `ExportDialog` filename sanitization + `AbortError` handling on mocked `showSaveFilePicker`.
7. **Effort & Dependencies:** **S**; no prerequisites.

#### #11 Print — `MISSING`
1. **Missing/Broken:** No print button, print stylesheet, or print PDF pipeline.
2. **Recommended Approach:** Existing stack: generate the up-to-date PDF bytes via `exportModifiedPDF(...)` (or `originalBytes` if unmodified), create a temporary `Blob` URL (`application/pdf`), load into a hidden `<iframe>` (`display: none`), wait for `iframe.onload`, invoke `iframe.contentWindow.print()`, and revoke Blob URL after print/cleanup (plus fallback `<canvas>` print view for browsers lacking built-in iframe PDF print plugins). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/print-pdf.ts` (`printPdfBytes(bytes): Promise<void>`).
   - Add Print icon button (`aria-label="Print PDF"`, `Ctrl+P` shortcut) in `components/editor/top-bar.tsx` and wire `handlePrintPDF` in `app/editor/page.tsx`.
   - Add `@media print` utility rules in `app/globals.css` suppressing editor chrome if fallback canvas printing is used.
4. **UI Location:** `/editor` -> `EditorTopBar` (next to Export PDF) + `Ctrl+P`/`Cmd+P`.
5. **Edge Cases & Failure Modes:** Some headless/mobile browsers don't trigger `iframe.onload` on `application/pdf` blobs -> implement fallback rendering pages cleanly into a hidden print container or opening blob tab; prevent double print triggers while exporting; always revoke `URL.createObjectURL`.
6. **Test Plan:** Unit test `printPdfBytes` Blob lifecycle & iframe creation/cleanup (`jsdom` spies) and `Ctrl+P` handler test.
7. **Effort & Dependencies:** **S**; depends on `exportModifiedPDF`.

#### #12 Dark mode / responsive/mobile layout — `PARTIAL`
1. **Missing/Broken:** Strictly follows OS `prefers-color-scheme`; no user theme switcher button; mobile touch panning/pinch-zoom and mobile touch-drag on `AnnotationLayer` / `ImageLayer` lack pointer-touch polish (`hand` tool only sets `cursor-grab` without drag-to-scroll!).
2. **Recommended Approach:** Existing stack (`tailwindcss` v4 `@custom-variant dark (&:where(.dark, .dark *));` in `app/globals.css`, `ThemeProvider` / light-dark-system preference stored strictly as non-document UI preference, and pointer-panning in `EditorCanvasArea` when `activeTool === "hand"`). Zero new dependencies.
3. **Steps:**
   - Update `app/globals.css` with Tailwind v4 class-based dark variant, and create `components/layout/theme-toggle.tsx` (`Sun`/`Moon` toggle in `Header` & `EditorTopBar`).
   - Implement actual drag-to-pan scrolling on `containerRef` in `components/editor/canvas-area.tsx` when `activeTool === "hand"` (`scrollLeft`/`scrollTop` delta on `pointermove`).
   - Ensure touch action (`touch-action: pan-x pan-y` on `hand`, `touch-action: none` ONLY on actively dragged handles) prevents blocking page scroll on mobile screens.
4. **UI Location:** Global `Header` + `EditorTopBar` theme button; `EditorCanvasArea` `hand` tool behavior.
5. **Edge Cases & Failure Modes:** Hydration flash between SSR and client theme (inline lightweight pre-paint script in `layout.tsx` or `suppressHydrationWarning` on `<html>`); sticky bottom `TextPropertiesPanel`/`ImagePropertiesPanel` overlapping narrow 360px screens -> cap mobile height and compact inputs cleanly.
6. **Test Plan:** Test drag-to-pan in `canvas-area.tsx` with `activeTool="hand"`, and theme toggle state persistence check.
7. **Effort & Dependencies:** **S**; no prerequisites.

---

### INTERMEDIATE TIER

#### #13 Annotations: highlight, underline, strikethrough, sticky notes, freehand, shapes, arrows, stamps — `PARTIAL`
1. **Missing/Broken:** Currently only `draw`, `highlight`, `text`, and `image` exist (`types/pdf.ts:43`). Missing: `underline`, `strikethrough`, `note` (sticky note + popup comment thread), `rect`/`circle`/`line` shapes, `arrow`, and `stamp` (e.g., "APPROVED", "CONFIDENTIAL", "DRAFT").
2. **Recommended Approach:** Existing stack (`AnnotationLayer` SVG + CSS overlays, `pdf-lib` drawing primitives: `drawLine`, `drawRectangle`, `drawEllipse`, SVG/polygon arrowheads via triangles + `drawText` badges for stamps + `/Text` annotation or sticky icon + printable note summary). Zero new dependencies.
3. **Steps:**
   - Expand `AnnotationType` & union interfaces in `types/pdf.ts` (`MarkupAnnotation` for underline/strike, `StickyNoteAnnotation`, `ShapeAnnotation` rect/ellipse/line/arrow, `StampAnnotation`).
   - Extend `EditorToolbar` (`components/editor/toolbar.tsx`) with grouped annotation dropdowns (`Markup`, `Shapes`, `Sticky Note`, `Stamp`) and contextual property strips (fill color, stroke width, stamp preset).
   - Update `components/editor/annotation-layer.tsx` to render, place, drag-move, edit sticky-note popup text, and resize shapes/arrows.
   - Update `lib/pdf/export-pdf.ts` to serialize each new annotation type into exact PDF geometry (`drawLine` with arrowhead trigonometry, `drawRectangle`/`drawEllipse`, PDF sticky note icon/text or `/Annot /Subtype /Text` dictionary).
4. **UI Location:** `/editor` -> `EditorToolbar`, `AnnotationLayer`, and collapsible `Annotations` list or sticky popup popover.
5. **Edge Cases & Failure Modes:** Rotation (`0/90/180/270`) inverting arrowhead direction or sticky-note anchor corners -> use `screenToPdfCoordinates` for start/end vertices independently; opacity/blend modes on highlights obscuring text (pdf-lib supports `opacity`, or draw translucent rectangles reliably).
6. **Test Plan:** Unit tests for coordinate/arrowhead geometry across all 4 rotations; `annotations-export.test.ts` extended to export every new annotation type and reopen via `pdfjs-dist` confirming valid operators & `/Annots`.
7. **Effort & Dependencies:** **L**; builds on `annotations.ts` and benefits from #6 (snap underline/strikethrough/highlight directly to selected text spans!).

#### #14 Add text boxes (font, size, color, position, drag/resize) — `PARTIAL`
1. **Missing/Broken:** `TextAnnotation` has no resize handles (`width`/`height` cannot be resized after placement), supports only 3 Standard 14 fonts (`Helvetica`, `TimesRoman`, `Courier`), only 4 color presets + 7 font sizes, no bold/italic, and doesn't reflow multi-line text inside a resized box width cleanly on export.
2. **Recommended Approach:** Existing stack: reuse corner resize handle pattern from `ImageLayer` + reuse `font-manager.ts` (`LiberationSans` + bold/italic + arbitrary color hex input) inside `AnnotationLayer` and `export-pdf.ts`. Zero new dependencies.
3. **Steps:**
   - Extend `TextAnnotation` in `types/pdf.ts` with `isBold?: boolean`, `isItalic?: boolean`, `customFontId?: string`, and update `fontFamily` type to `string`.
   - Add 4/edge resize handles (`ew` width wrapping + corner resize) and double-click/floating toolbar font/color/size/alignment controls in `components/editor/annotation-layer.tsx` (updating `screenRectToPdfRect`).
   - Update `lib/pdf/export-pdf.ts` case `"text"` to embed fonts via `embedFontForStyle` (`font-manager.ts`) and perform greedy word-wrapping within `textAnnot.width` using `font.widthOfTextAtSize(...)`.
4. **UI Location:** `/editor` -> `EditorToolbar` (`text` property strip) + `AnnotationLayer` selected text box + floating toolbar.
5. **Edge Cases & Failure Modes:** Long unbroken word wider than `textAnnot.width` -> hard character wrap fallback; WinAnsi vs Unicode font mismatch -> reuse `validateTextWithFontStyle` and auto-switch to `LiberationSans` if user types non-Latin characters.
6. **Test Plan:** Unit test word wrapping & Unicode export via `LiberationSans` in `annotations-export.test.ts`; UI test for horizontal resize changing `annot.width`.
7. **Effort & Dependencies:** **M**; reuses `lib/pdf/font-manager.ts`.

#### #15 Add images (insert, move, resize, rotate) — `PARTIAL`
1. **Missing/Broken:** `ImageAnnotation` in `AnnotationLayer` supports insert, move, and delete, **but lacks resize handles and rotation controls** (even though `BaseAnnotation.rotation` exists in `types/pdf.ts:53`).
2. **Recommended Approach:** Existing stack: extract a shared corner-resize hook/component from `ImageLayer` (`image-layer.tsx`) so both `ImageAnnotation` overlays (`AnnotationLayer`) and existing PDF images share resize math cleanly, plus add 90°/free rotation (`copiedPage.drawImage(..., { rotate: degrees(...) })`). Zero new dependencies.
3. **Steps:**
   - Add optional `freeRotation?: number` (or reuse `rotation` in degrees) and `lockAspectRatio?: boolean` on `ImageAnnotation` in `types/pdf.ts`.
   - Extract `computeResizedScreenRect` into `lib/pdf/annotations.ts` (shared by `ImageLayer` and `AnnotationLayer`), add 4 corner resize handles + Rotate 90° button in `AnnotationLayer` (`components/editor/annotation-layer.tsx`).
   - Update `lib/pdf/export-pdf.ts` case `"image"` to pass `rotate: degrees(...)` (and embed via shared `embedImageDataUrl` helper from `image-mutator.ts`).
4. **UI Location:** `/editor` -> `AnnotationLayer` selected image floating bar & corner handles.
5. **Edge Cases & Failure Modes:** `pdf-lib`'s `drawImage` rotates around `(x, y)` bottom-left corner rather than image center -> adjust `(x, y)` anchor compensation when rotating so visual center stays fixed!
6. **Test Plan:** Unit test `drawImage` center-preserving rotation compensation + UI resize handle test in `global-drop-and-image-drag.test.tsx`.
7. **Effort & Dependencies:** **S**; reuses `ImageLayer` patterns & `embedImageDataUrl`.

#### #17 Form filling (text, checkbox, radio, dropdown) and flatten — `MISSING`
1. **Missing/Broken:** Zero AcroForm parsing, interactive field inputs on canvas, or form flattening.
2. **Recommended Approach:** Existing stack (`pdf-lib` `pdfDoc.getForm()` exposes `PDFTextField`, `PDFCheckBox`, `PDFRadioGroup`, `PDFDropdown`, `PDFOptionList` + `.flatten()`, and `pdfjs-dist` `pageProxy.getAnnotations()` provides exact `/Widget` screen rects & field names/types!). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/forms.ts` (`extractFormFields(rawBytes)` using `pdf-lib` + page widget rects -> `PDFFormField[]`; `applyFormFieldValues(pdfDoc, fieldValues, flatten)` calling `setText`, `check`/`uncheck`, `select`, `form.updateFieldAppearances()`, and optional `form.flatten()`).
   - Add `formValues: Record<string, string | boolean | string[]>` + `flattenForms: boolean` into `app/editor/page.tsx` and `EditorHistorySnapshot` (Undo/Redo!).
   - Create `components/editor/form-layer.tsx` rendering positioned native HTML inputs (`<input>`, `<input type="checkbox">`, `<input type="radio">`, `<select>`) over `EditorCanvasArea` aligned via `pdfRectToScreenRect`.
   - Update `lib/pdf/export-pdf.ts` (`exportModifiedPDF`) to fill & optionally flatten form fields cleanly.
4. **UI Location:** `/editor` -> automatic interactive `FormLayer` over pages containing AcroForm widgets, plus a `"Form Fields Detected • Flatten on Export"` toggle banner in `EditorToolbar`/`EditorTopBar`.
5. **Edge Cases & Failure Modes:** XFA dynamic forms (`AcroForm /XFA`) unsupported by `pdf-lib` -> detect and show clear read-only notice; rotated page form inputs; duplicate radio buttons sharing a field name across options; checkbox export appearance mismatches -> call `form.updateFieldAppearances(standardFont)` cleanly.
6. **Test Plan:** Create synthetic AcroForm PDF in test with text field, checkbox, radio group, dropdown -> fill, export (flattened and unflattened), reload with `pdf-lib` & `pdfjs-dist` verifying values + flattened widget removal.
7. **Effort & Dependencies:** **M**; prerequisite for #32.

#### #18 Visual signature (draw / type / upload image) with placement — `MISSING`
1. **Missing/Broken:** No signature capture pad, signature font generator, saved signature drawer, or dedicated Sign workflow.
2. **Recommended Approach:** Existing stack (HTML5 `<canvas>` smooth Bézier signature pad + typed-to-PNG `<canvas>` renderer using cursive CSS/bundled font + PNG/JPG upload with optional white-background removal -> inserted as `ImageAnnotation` or dedicated `SignatureAnnotation`). Zero new dependencies.
3. **Steps:**
   - Create `components/editor/signature-modal.tsx` (`Dialog` with 3 tabs: **Draw** on smooth pointer canvas, **Type** with cursive/serif style selector rendered cleanly to transparent PNG `<canvas>`, **Upload** image with background-threshold transparency toggle).
   - Manage in-memory `savedSignatures: SavedSignature[]` in `app/editor/page.tsx` (session-only unless user exports, preserving zero-persistence privacy unless explicit).
   - Add **Sign** button in `EditorToolbar` letting user pick/create a signature and click canvas to place at proportional size (with resize from #15).
4. **UI Location:** `/editor` -> `EditorToolbar` ("Sign") -> `SignatureModal` -> places onto `AnnotationLayer`.
5. **Edge Cases & Failure Modes:** High-DPI signature canvas scaling (`devicePixelRatio`); white JPEG background covering underlying PDF signature line -> offer simple luminance threshold chroma-key (`RGB > 235 -> alpha = 0`) when uploading scanned paper signatures.
6. **Test Plan:** Component test for Draw/Type/Upload signature generation producing valid transparent `data:image/png;base64,...` data URL and placing onto `AnnotationLayer` -> `exportModifiedPDF`.
7. **Effort & Dependencies:** **M**; works best alongside #15 (overlay resize).

#### #19 Compression/optimization presets (downsampling, object streams) — `MISSING`
1. **Missing/Broken:** Exports always run `pdfDoc.save()` with default flags and full uncompressed/unscaled raster XObjects.
2. **Recommended Approach:** Existing stack for basic optimization (`pdfDoc.save({ useObjectStreams: true })`, stripping unreferenced XObjects/metadata + downsampling large embedded `/Subtype /Image` XObjects using `pdfjs-dist` or `<canvas>` JPEG re-encoding at configurable DPI/quality presets: **Low (300 DPI / 90%)**, **Balanced (150 DPI / 75%)**, **Max Compression (96 DPI / 60%)**). *Alternative for structural font subsetting/stream deduplication later:* `qpdf-wasm` (`~2–3 MB`, Apache-2.0) — not required for MVP image downsampling + object streams!
3. **Steps:**
   - Create `lib/pdf/compress-pdf.ts` (`compressPdfBytes(bytes, preset, onProgress)`): inspects `/XObject /Subtype /Image` streams, decodes image bytes (`DCTDecode`/JPEG directly via `Image` + `<canvas>`, or raw Flate pixel buffers), resamples down if effective DPI > preset DPI, re-embeds compressed JPEG via `pdfDoc.embedJpg`, replaces stream ref, and saves with `useObjectStreams: true`.
   - Create `/tools/compress` route (`app/tools/compress/page.tsx`) + optional preset dropdown in `ExportDialog` (#10).
   - Register tool card on `app/page.tsx` and link in `Header`/`Footer`.
4. **UI Location:** `/tools/compress` + `ExportDialog` preset option in `/editor`.
5. **Edge Cases & Failure Modes:** Compressed output accidentally larger than original (keep original if `out.byteLength >= in.byteLength`!); images with `/SMask` (alpha channel) losing transparency if blindly converted to JPEG -> skip or composite on white / preserve PNG for masked/bi-level (`CCITTFaxDecode`) scans!
6. **Test Plan:** Unit test verifying a PDF with a high-res 2000×2000 image compresses below original byte size while remaining valid under `pdfjs-dist` and preserving `/SMask` transparency.
7. **Effort & Dependencies:** **M**; benefits from Web Worker (#1).

#### #20 Images to PDF; PDF to images (PNG/JPG, DPI choice) — `PARTIAL`
1. **Missing/Broken:** Images to PDF exists (`lib/pdf/tools.ts`, `/tools/images-to-pdf`), **but PDF to images (PNG/JPG + DPI + multi-page download) is completely missing**.
2. **Recommended Approach:** Existing `pdfjs-dist` rendering (`pageProxy.getViewport({ scale: dpi / 72 })` -> offscreen `<canvas>` -> `canvas.toBlob("image/png" | "image/jpeg", quality)`) + **`jszip`** (`~100 KB`, MIT/GPLv3) for bundling multi-page image sets cleanly.
3. **Steps:**
   - Create `exportPdfPagesToImages(bytes, { format: "png" | "jpeg", dpi: 72 | 150 | 300, quality, pageIndices, onProgress })` in `lib/pdf/tools.ts` (reusing explicit canvas cleanup `canvas.width = 0; canvas.height = 0;` + `pageProxy.cleanup()` from `render-pdf.ts`).
   - Create `app/tools/pdf-to-images/page.tsx` with format/DPI/quality controls, page-range picker (reusing `parsePageRanges`), single-page direct download, and multi-page `.zip` export.
   - Add tool entry to `app/page.tsx`, `Header`, and `Footer`.
4. **UI Location:** New route `/tools/pdf-to-images` + navigation links.
5. **Edge Cases & Failure Modes:** Browser `<canvas>` max pixel limit (~16,384 px or ~268 MP) at 300 DPI on huge poster PDFs -> clamp scale cleanly & warn user; memory spike holding 50 uncompressed bitmaps -> append blobs incrementally to JSZip and clear canvas each page!
6. **Test Plan:** Unit test `exportPdfPagesToImages` checking generated image count & DPI pixel dimensions (`612×792` @ 144 DPI = `1224×1584`).
7. **Effort & Dependencies:** **S** (`jszip` shared with #9).

#### #21 Export to Word/Excel/PowerPoint (basic) — `MISSING`
1. **Missing/Broken:** No Office document exporter.
2. **Recommended Approach:** Requires lightweight client-side Office XML/ZIP generators because `pdf-lib`/`pdfjs-dist` only handle PDFs:
   - Word (`.docx`): **`docx`** (`~250 KB`, MIT) mapping extracted `PDFTextBlock` lines/paragraphs (`extractPageText`) + extracted page images (`image-extractor.ts`) per page.
   - Excel (`.xlsx`): **`xlsx` / `exceljs`** or **`write-excel-file`** (`~80 KB`, MIT) for tabular X/Y grid reconstruction.
   - PowerPoint (`.pptx`): **`pptxgenjs`** (`~350 KB`, MIT) placing extracted text boxes & images onto slides.
3. **Steps:**
   - Start with basic PDF-to-DOCX reconstruction in `lib/pdf/export-office.ts` grouping `extractPageText` blocks by vertical spacing & reading order + embedding raster images from `extractImagesFromPdfBytes`.
   - Add `/tools/pdf-to-word` (or Export As dropdown in `/editor`) with honest notice: *"Best-effort text/image layout reconstruction; complex multi-column tables may shift."*
4. **UI Location:** `ExportDialog` dropdown or `/tools/pdf-to-word`.
5. **Edge Cases & Failure Modes:** Scanned PDFs yielding blank Word doc -> detect zero text blocks and prompt user to run OCR (#29) first; multi-column layouts interleaving lines unless spatial column segmentation is applied (`clusterItemsIntoBlocks` currently sorts strictly by Y then X).
6. **Test Plan:** Unit test converting multi-line + image PDF -> valid `.docx` ZIP containing `word/document.xml` with extracted strings & embedded media.
7. **Effort & Dependencies:** **L**; benefits from #27 layout column analysis and #29 OCR.

#### #22 Password protect/unlock and permissions — `MISSING`
1. **Missing/Broken:** `pdf-lib` `1.17.1` **has no native PDF encryption write support** and only reads unencrypted documents (`ignoreEncryption: false` rejects encrypted PDFs in `load-pdf.ts:153` and `tools.ts:54` — though `loadPDFDocument` never passes a user password into `pdfjsLib.getDocument({ password })`).
2. **Recommended Approach:**
   - **Unlock / Inspect (Existing stack):** `pdfjsLib.getDocument({ data, password })` ALREADY decrypts AES-128 / AES-256 / RC4 PDFs in memory for viewing/re-printing, though `pdf-lib` cannot load encrypted bytes directly to preserve structure unless decrypted first.
   - **True Encryption, Decryption & Permissions (`@neslinesli93/qpdf-wasm` or `qpdf-wasm` ~2.0–3.5 MB WASM, Apache-2.0):** Needed cleanly to decrypt PDFs into standard unencrypted bytes for `pdf-lib` editing, AND to encrypt exported PDFs with RC4-128/AES-256 user/owner passwords + permissions (disable printing, copying, modifying).
3. **Steps:**
   - Integrate `qpdf-wasm` dynamically (`import()` on demand so initial editor bundle stays small) inside `lib/pdf/security.ts`: `decryptPdfWithPassword(bytes, password)`, `encryptPdfWithPassword(bytes, { userPassword, ownerPassword, permissions })`.
   - Update `loadPDFDocument` (`lib/pdf/load-pdf.ts`) + `app/editor/page.tsx` to catch `PasswordException`, open a **Password Prompt `Dialog`**, pass `password` into `pdfjs` / `qpdf.decrypt`, and load decrypted bytes seamlessly.
   - Add **Security / Protect PDF** modal in `EditorTopBar` (and/or `/tools/protect`) for setting open/owner passwords and permission flags on export.
4. **UI Location:** `/editor` (`PasswordPromptDialog` on open + Protect button in `EditorTopBar` / `ExportDialog`) + `/tools/protect`.
5. **Edge Cases & Failure Modes:** Incorrect password retry loop (`NeedPassword` vs `IncorrectPassword`); WASM binary loading path in Next.js (`public/qpdf.wasm`); memory overhead loading WASM on mobile Safari -> load lazily ONLY when opening encrypted file or clicking Protect.
6. **Test Plan:** Test decrypting an encrypted fixture PDF with correct & wrong passwords, verifying `exportModifiedPDF` can re-encrypt with AES-256 and restrict printing permissions.
7. **Effort & Dependencies:** **M–L** (due to `qpdf-wasm` bundling/async init); unlocks editing on password-protected PDFs.

#### #23 Metadata editing — `MISSING`
1. **Missing/Broken:** No PDF `/Info` or XMP inspection/editing (`PDFDocumentMetadata` only reads DOM `File` metadata).
2. **Recommended Approach:** Existing `pdf-lib` API (`pdfDoc.getTitle()`, `setTitle`, `getAuthor`, `setAuthor`, `getSubject`, `setSubject`, `getKeywords`, `setKeywords`, `getCreator`, `setCreator`, `getProducer`, `setProducer`, `getCreationDate`, `setModificationDate`) + optional XMP stream removal/sync. Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/metadata.ts` (`readPdfMetadata(bytes)`, `applyPdfMetadata(pdfDoc, meta)`).
   - Add `documentInfo: PdfDocumentInfoEdit | null` to `app/editor/page.tsx` + `EditorHistorySnapshot` and wire into `exportModifiedPDF` (`lib/pdf/export-pdf.ts`).
   - Create `components/editor/document-properties-dialog.tsx` accessible from `EditorTopBar` (Info icon / Document Properties) with fields for Title, Author, Subject, Keywords, Creator, plus a `"Strip Identifying Metadata"` quick button.
4. **UI Location:** `/editor` -> `EditorTopBar` ("Document Properties" button) -> `DocumentPropertiesDialog`.
5. **Edge Cases & Failure Modes:** XMP metadata stream (`/Metadata` on Catalog) remaining out of sync with `/Info` dictionary when tools inspect XMP -> offer `"Remove XMP Metadata Stream"` or sync catalog `/Metadata` cleanly.
6. **Test Plan:** Unit test setting Title/Author/Keywords -> `exportModifiedPDF` -> reload in `pdf-lib` & `pdfjs-dist` (`getMetadata()`) verifying updated fields.
7. **Effort & Dependencies:** **S**; foundational for #30 (redaction metadata scrubbing).

#### #25 Autosave/recovery from crash or accidental tab close — `MISSING`
1. **Missing/Broken:** Unsaved edits live solely in React state; crash/refresh loses work (only `beforeunload` browser confirmation exists).
2. **Recommended Approach:** Native browser **IndexedDB** (with lightweight wrapper or `idb-keyval` `~600 B`, Apache-2.0 — or 40 lines of raw `indexedDB` helper with zero dependencies!), strictly **opt-in** (toggle in Editor TopBar: `"Local Draft Recovery: Off/On"` so privacy commitment `"no persistent residues"` holds unless user enables it, with auto-purge on Save/Close/Clear!).
3. **Steps:**
   - Create `lib/storage/draft-recovery.ts` (IndexedDB store `pdf-editor-drafts` storing `{ fileName, rawBytes, pages, annotations, textEdits, imageEdits, savedAt }`, gated by user consent toggle + quota guard).
   - Add `"Auto-backup Draft locally"` toggle & `"Restore Previous Session"` banner in `app/editor/page.tsx` (prompting user on `/editor` mount if an unclosed draft exists, with **Restore** or **Discard & Wipe**).
   - Wipe draft from IndexedDB explicitly on `Close Document` or `Discard`!
   - Update `/privacy` page wording transparently so the opt-in draft cache is documented clearly.
4. **UI Location:** `/editor` (`EditorTopBar` opt-in switch + top recovery banner).
5. **Edge Cases & Failure Modes:** `QuotaExceededError` on 45 MB PDFs -> catch gracefully, downgrade or exclude `rawBytes` if needed, or cap draft history to 1 document; private/incognito IndexedDB unavailability -> catch and fail silently without breaking editor.
6. **Test Plan:** Mock/polyfilled IndexedDB unit tests verifying save, restore snapshot fidelity, `QuotaExceededError` handling, and verified deletion on `Close Document`.
7. **Effort & Dependencies:** **M**; independent.

#### #26 Keyboard shortcuts and accessibility of the UI itself — `PARTIAL`
1. **Missing/Broken:** Tooltips in `toolbar.tsx` advertise `(V)`, `(H)`, `(+)`, `(-)` that aren't implemented; `Dialog` (`components/ui/dialog.tsx`) lacks Tab focus trapping and focus restoration on close; no skip-to-content link targeting `#main-content`; `role="slider"` resize handles in `image-layer.tsx` have `tabIndex={0}` without Arrow-key keyboard resizing; `TextLayer` & `AnnotationLayer` lack Arrow-key micro-nudging; no shortcut cheat-sheet modal (`?`).
2. **Recommended Approach:** Existing stack (React `useEffect` key handlers + lightweight focus-trap hook inside `dialog.tsx`). Zero new dependencies.
3. **Steps:**
   - Implement global editor shortcuts (`V`=Select, `H`=Pan Hand, `T`=Text Overlay, `D`=Draw, `+/=`=Zoom In, `-`=Zoom Out, `0`=Reset Zoom, `?`=Shortcuts Help modal) inside `app/editor/page.tsx` (ignoring inputs/textareas/modifiers).
   - Add Arrow-key nudging (`1pt`, `Shift+Arrow = 10pt`) to selected `TextLayer`, `ImageLayer` (+ corner resize sliders), and `AnnotationLayer` items.
   - Add focus trap + `previouslyFocusedElement.focus()` restore to `components/ui/dialog.tsx`, and add a screen-reader-only `"Skip to editor workspace"` link in `app/layout.tsx` / `Header`.
4. **UI Location:** Global (`layout.tsx`, `dialog.tsx`) and `/editor` (`toolbar.tsx`, `app/editor/page.tsx`, `KeyboardShortcutsDialog`).
5. **Edge Cases & Failure Modes:** Shortcuts firing while typing in `<input>`, `<textarea>`, `<select>`, or `contentEditable`; colliding with browser native `Ctrl+` zoom vs single-key `+`/`-`.
6. **Test Plan:** Extend `dialog-component.test.tsx` (Tab wrapping + focus restore), `image-editing-ui.test.tsx` (Arrow-key resize/nudge), and add shortcut integration tests.
7. **Effort & Dependencies:** **S**; no prerequisites.

---

### ADVANCED TIER

#### #27 True text editing inside existing paragraphs: reflow, font matching, substitution, Unicode, RTL, ligatures, subset fonts — `PARTIAL`
1. **Missing/Broken:**
   - Edits operate per single line (`PDFTextBlock` clustered horizontally), with **no multi-line paragraph detection or line-wrap reflow** when inserted text exceeds column/paragraph width.
   - No **RTL / BiDi** logical-to-visual reordering (e.g., Arabic/Hebrew contextual shaping or right-aligned anchor shifting).
   - No **OpenType ligature / GSUB/GPOS shaping** beyond basic `@pdf-lib/fontkit` cmap encoding (`pdfFont.encodeText`).
   - Direct editing still unsupported on `Type3`, `Symbol`/`ZapfDingbats`, vertical text (`wMode=1`), and skewed/non-axis-aligned multi-line hitboxes; no rich inline **per-word mixed styling** inside one line.
2. **Recommended Approach:** Existing stack (`@pdf-lib/fontkit` + `text-bounds.ts` + `text-mutator.ts`) handles reflow + RTL basic shaping + richer font matching!
   - **Paragraph Grouping & Reflow (No new deps):** Group vertically adjacent `PDFTextBlock` lines sharing consistent font size, line height (`~1.05x–1.5x fontSize`), and left/right/center margin into `PDFTextParagraph`, compute column width (`maxLineWidth` or page margin bounds), wrap text using actual `font.widthOfTextAtSize(...)` (from `pdf-lib` `PDFFont` / `StandardFonts` metrics), and rewrite multi-line `BT..ET` sequence (`Td` lines) cleanly!
   - **Font Matching:** Expand `BUILT_IN_FONT_CATALOG` + bundle additional open-source OFL TTF metrics (e.g., Liberation Serif, Liberation Mono, Noto Sans / Amiri or Noto Naskh Arabic if RTL enabled) in `public/fonts/`.
   - **RTL / Ligatures:** Implement lightweight Unicode BiDi ordering + Arabic contextual presentation-form shaping (`Intl`/small ~3 KB shaping table or `bidi-js` `~15 KB`, MIT) before `pdfFont.encodeText`, plus optional `font.layout(text)` (already inside `@pdf-lib/fontkit`!).
3. **Steps:**
   - Create `lib/pdf/paragraph-grouping.ts` (`groupBlocksIntoParagraphs`) and `lib/pdf/reflow-engine.ts` (`reflowParagraphLines(text, maxWidth, measureFn)`).
   - Add `"Edit Line"` vs `"Edit Paragraph (Reflow)"` mode in `TextPropertiesPanel` & batch multi-line replacement in `text-mutator.ts`.
   - Bundle `LiberationSerif-*.ttf` & `LiberationMono-*.ttf` (SIL/OFL) in `public/fonts/` to improve serif/mono full-Unicode fallback fidelity alongside `LiberationSans-*.ttf`.
   - Use `@pdf-lib/fontkit` `parsedFont.layout(text)` / BiDi pre-pass when editing RTL/ligature-heavy text with custom/bundled TTF fonts.
4. **UI Location:** `/editor` -> `TextLayer` (optional Paragraph grouping toggle in `TextPropertiesPanel`) + `TypographyToolbar`.
5. **Edge Cases & Failure Modes:** Multi-column academic PDFs accidentally merging across column gutters (strict X-overlap check required before grouping lines!); overflowing paragraph colliding into image/footer below (detect collision & warn user in `TextPropertiesPanel`!); right-aligned / justified columns shifting left margin if origin anchor assumes LTR left edge.
6. **Test Plan:** Unit tests for paragraph clustering (rejecting 2-column merges), greedy word reflow across 3 lines -> content-stream rewrite -> reopen verifying line breaks & no overlapping sibling blocks; RTL Arabic/Hebrew test with Noto/custom TTF.
7. **Effort & Dependencies:** **L**; builds directly on `lib/pdf/editing-engine/*` and #28.

#### #28 Font handling: detect missing fonts, user font upload, fallback warnings — `PARTIAL`
1. **Missing/Broken:** No document-wide **Font Audit Panel** listing every font across pages (`embedded`, `subset`, `non-embedded`, `Type3`); `TypographyToolbar` file input accepts `.woff` (`accept=".ttf,.otf,.woff"`) even though `@pdf-lib/fontkit` / `pdf-lib` cannot decode WOFF1/WOFF2 streams directly without SFNT conversion; PDF.js canvas fallback rendering issues when non-embedded fonts are missing from the user's OS are not surfaced; custom uploaded fonts lack a UI manager to delete/rename.
2. **Recommended Approach:** Existing stack (`encoding.ts` + `font-manager.ts`); restrict `accept` to `.ttf,.otf` (or add tiny pure-JS WOFF1 zlib unwrapper ~60 lines using `pako` already bundled inside `pdf-lib`!). Zero new dependencies.
3. **Steps:**
   - Add `auditDocumentFonts(rawBytes)` in `lib/pdf/editing-engine/encoding.ts` aggregating unique `FontResourceInfo` entries across all pages (marking embedded vs non-embedded, subset vs full, Type3, missing ToUnicode).
   - Fix `.woff` bug in `components/editor/typography-toolbar.tsx` (`accept=".ttf,.otf"` or validate SFNT magic bytes `0x00010000` / `OTTO` cleanly inside `registerCustomFont` with an actionable error).
   - Preload `LiberationSans` metadata on editor mount or fallback cleanly in `validateTextWithFontStyle` so glyph validation never falsely passes before async TTF load.
   - Add **Document Fonts** section/popover in `EditorTopBar` / `EditorSidebar` + delete/manage button for uploaded custom TTFs (`removeCustomFont`).
4. **UI Location:** `/editor` -> `EditorTopBar` ("Fonts" status pill) + `TypographyToolbar`.
5. **Edge Cases & Failure Modes:** Variable fonts (`fvar` axis) unsupported by `pdf-lib` subsetting/embedding -> catch cleanly during `registerCustomFont`; duplicate `/FontFile2` inspection on huge documents -> run once lazily when opening Document Fonts panel.
6. **Test Plan:** Unit test `auditDocumentFonts` on mixed embedded/subset/Type3 PDFs, invalid WOFF/corrupt font rejection in `registerCustomFont`.
7. **Effort & Dependencies:** **S–M**; complements #27.

#### #29 OCR for scanned PDFs with a searchable text layer — `MISSING`
1. **Missing/Broken:** Scanned/image-only PDFs produce `blocks.length === 0` (`extractPageText`) and cannot be searched, copied, or text-edited.
2. **Recommended Approach:** Add **`tesseract.js`** (`~60 KB` JS + WASM worker + per-language `.traineddata` fetched lazily on user confirmation, OR optionally bundled `/tessdata/eng.traineddata.gz` locally in `public/tessdata/` for 100% air-gapped zero-network privacy! License: Apache-2.0; English `traineddata.gz` ~2–11 MB depending on `tessdata_fast` vs `best`). *Strict privacy rule:* clearly inform user before loading any language model not stored in `public/`.
3. **Steps:**
   - Add `tesseract.js` dependency & configure local worker/traineddata paths cleanly.
   - Create `lib/pdf/ocr.ts`:
     - `isPageLikelyScanned(pageProxy, textItems, pageImages)` (true when `< 10` characters and image covers `>= 60%` of page area).
     - `runOcrOnPage(pageProxy, lang, onProgress)`: renders high-DPI grayscale canvas (200–300 DPI), runs `tesseract.js` word-level bounding boxes, maps words to PDF coordinates, and writes invisible PDF text (`3 Tr` rendering mode = neither fill nor stroke!) at exact word coordinates using `LiberationSans` (`font-manager.ts`).
   - Create `components/editor/ocr-dialog.tsx` + banner when scanned page is detected in `EditorCanvasArea` ("Scanned page detected — Run Local OCR to make text searchable & editable").
4. **UI Location:** `/editor` -> contextual `"Run OCR"` banner on scanned pages + `/tools/ocr` (or `EditorToolbar` OCR tool).
5. **Edge Cases & Failure Modes:** Very slow/RAM-heavy on 50+ page scans -> process sequentially 1 page at a time, terminating `worker.terminate()` cleanly on cancel/unmount; skewed scans -> pass deskew/angle from Tesseract OSD; invisible text (`3 Tr`) becoming selectable via #6 & #5 and optionally convertible to editable blocks if masked cleanly over background.
6. **Test Plan:** Unit test `writeInvisibleOcrTextLayer` with mocked Tesseract word bounding boxes verifying `3 Tr` operator export -> reopening via `pdfjs-dist` `extractPageText` yields searchable text at exact coordinates!
7. **Effort & Dependencies:** **L** (requires `tesseract.js`); directly unlocks #5, #6, #21, #30 for scanned PDFs!

#### #30 Permanent redaction (content removed from streams, metadata, hidden text) — `MISSING`
1. **Missing/Broken:** Text/image block deletion removes whole blocks (`text-mutator.ts`, `image-mutator.ts`), **but there is no true region-based redaction** (splitting text strings mid-line, clipping vector graphics/paths under a box, slicing or blacking out pixel regions inside intersecting raster images, and scrubbing `/Info`, `/Metadata`, `/Outlines`, `/Annots`, comments, hidden text).
2. **Recommended Approach:** Existing stack (`content-stream-parser.ts`, `image-mutator.ts`, `<canvas>` image pixel erasure, `pdf-lib` Catalog cleanup) — zero new dependencies!
3. **Steps:**
   - Create `lib/pdf/redaction.ts`:
     - **Text partial-span splitting:** Given redaction PDF rect `[rx, ry, rw, rh]`, inspect character/item bounding boxes; split `Tj`/`TJ` string glyphs inside `rx..rx+rw` cleanly and rewrite untouched prefix + repositioned suffix with shifted `Tm`, leaving zero redacted bytes in the stream!
     - **Vector path/shape redaction:** Remove path fill/stroke groups whose bounding box falls inside redaction rect, or clip with negative ClipBox (`re W n`).
     - **Raster image redaction:** Extract intersecting embedded image (`PDFRawStream`), decode onto `<canvas>` via PDF.js/Image, paint solid black (`#000000`) over mapped pixel coordinates, re-encode PNG/JPEG, and replace image XObject!
     - **Metadata & Hidden Content Scrubbing:** Clear `/Info`, delete Catalog `/Metadata` (XMP), `/PieceInfo`, hidden OC layers (`/OCProperties` optional strip), invisible `3 Tr` text inside redacted rects, and paint visible black redaction boxes at target rects.
   - Add `"Redact"` tool in `EditorToolbar` with `"Mark for Redaction"` preview boxes (red dashed outline) + `"Apply & Scrub Permanently"` confirmation `Dialog` (explaining irreversible stream removal).
4. **UI Location:** `/editor` -> `EditorToolbar` ("Redact") + `RedactionApplyDialog`.
5. **Edge Cases & Failure Modes:** **CRITICAL SECURITY FAILURE MODE:** Redacting a Form XObject that is shared by other pages -> MUST use `PageStreamSession` cloning so only intended content is scrubbed (or scrub globally if search-and-redact); ligatures/kerning shifting suffix baseline after splitting mid-word -> compute exact advance width of removed prefix via `computeTextAdvanceWidth` (`encoding.ts`) before placing suffix! Also warn honestly on unsupported vector shading/complex patterns intersecting the box.
6. **Test Plan:** Adversarial redaction tests: mark middle word of `"Secret SSN 123-45-6789 is confidential"`, apply redaction, verify via `pdfjs-dist` AND raw decompressed `extractPageContentStreamBytes` that `"123-45-6789"` hex/ASCII does NOT exist anywhere in the exported PDF binary, and verify Metadata/XMP removal!
7. **Effort & Dependencies:** **L**; builds on `lib/pdf/editing-engine/*` and #23.

#### #31 Cryptographic signatures (PKCS#7/PAdES, certificates, timestamping) & verification — `MISSING`
1. **Missing/Broken:** No digital signature creation or cryptographic verification.
2. **Recommended Approach:** Requires **`pkijs` + `asn1js`** (`~250 KB`, BSD-3-Clause) or **`node-forge`** (`~300 KB`, BSD/GPL) + browser **Web Crypto API** (`crypto.subtle`) to parse PKCS#12 (`.p12`/`.pfx`) client certificates and construct DER-encoded CMS `SignedData` (PKCS#7 detached / PAdES-B-B) over PDF `/ByteRange` hashes! Note: RFC 3161 TSA timestamping requires an external TSA HTTP endpoint, which violates strict offline/no-network mode unless explicitly opted into by the user!
3. **Steps:**
   - Create `lib/pdf/digital-signatures.ts`:
     - **Verification:** Parse `/AcroForm /Fields` `/FT /Sig` dictionaries -> read `/Contents` CMS hex bytes and `/ByteRange [a b c d]` slices -> compute SHA-256 over the two byte ranges (`crypto.subtle.digest`) and verify CMS signature & certificate chain against CMS/trusted certs via `pkijs`.
     - **Signing:** Reserve `/Contents <0000...>` + placeholder `/ByteRange [0 ...]` via `pdf-lib`, save PDF bytes, compute exact byte offsets & CMS detached `SignedData` using user's `.p12`/`.pfx` key (`pkijs`), splice hex signature into reserved `/Contents` slot cleanly!
   - Create `components/editor/signature-verify-banner.tsx` showing valid/tampered/unknown-CA signature status on open, plus **Sign with Certificate (.pfx/.p12)** tab inside #18 (`SignatureModal`).
4. **UI Location:** `/editor` -> Top status banner when signed PDF is opened + `CertificateSignDialog`.
5. **Edge Cases & Failure Modes:** Incremental PDF updates (`%%EOF` + xref appended rather than full rewrite via `pdf-lib.save()`) required to avoid invalidating earlier signatures on multi-signer PDFs!; browser `crypto.subtle` lacking support for older SHA-1 legacy certs (use `pkijs` fallback); TSA timestamping disabled unless user explicitly opts in with a custom TSA URL.
6. **Test Plan:** Generate self-signed X.509 cert in test -> sign PDF -> verify valid signature + intact `/ByteRange` -> mutate 1 byte in stream -> verify signature fails as tampered!
7. **Effort & Dependencies:** **L** (requires `pkijs` + `asn1js`); complements #18.

#### #32 Form creation (add fields, properties, JavaScript calculations/validation) — `MISSING`
1. **Missing/Broken:** Cannot add interactive AcroForm fields or edit field names/validation.
2. **Recommended Approach:** Existing stack (`pdf-lib` `pdfDoc.getForm().createTextField`, `createCheckBox`, `createRadioGroup`, `createDropdown` + `/AA` Additional-Actions dictionary `/C`, `/V`, `/K` for AcroJS strings if needed). Zero new dependencies.
3. **Steps:**
   - Create `FormFieldDraft` state & `components/editor/form-builder-layer.tsx` allowing drag/drop placement & resizing of Text Box, Checkbox, Radio Group, Dropdown widgets.
   - Create `components/editor/form-field-properties-panel.tsx` (field name, tooltip, required, multiline, font size, options list, read-only, optional AcroJS script string).
   - Serialize newly created fields via `pdfDoc.getForm().create*` inside `lib/pdf/export-pdf.ts`.
4. **UI Location:** `/editor` -> **Form Designer** mode toggle in `EditorToolbar` + `FormFieldPropertiesPanel`.
5. **Edge Cases & Failure Modes:** Colliding duplicate field names unintentionally linking two separate inputs; AcroJS execution isn't evaluated inside the browser editor preview (note: never `eval()` untrusted PDF JavaScript from third-party files! Keep JS strictly write-only metadata!).
6. **Test Plan:** Unit test authoring text/checkbox/dropdown fields -> `exportModifiedPDF` -> reload in `pdf-lib` asserting `form.getFields()` names, options, and rects.
7. **Effort & Dependencies:** **M**; builds directly on #17 (`FormLayer`).

#### #33 Compare two PDFs (text diff and visual diff) — `MISSING`
1. **Missing/Broken:** No PDF comparison route or diff algorithm.
2. **Recommended Approach:** Existing stack (`extractPageText` + LCS/Myers line diffing in TypeScript + `<canvas>` pixel-by-pixel XOR/red-green overlay diff via `renderPDFPageToCanvas` `ImageData` comparison). Optionally `diff` package (`~15 KB`, BSD-3-Clause) or 50-line LCS word-diff function with zero dependencies.
3. **Steps:**
   - Create `lib/pdf/compare-pdfs.ts` (`comparePdfDocuments(bytesA, bytesB)` returning per-page text diff chunks + pixel-diff canvas heatmaps).
   - Create `app/tools/compare/page.tsx` with side-by-side sync-scroll viewers, **Text Diff** | **Visual Pixel Diff** tabs, and change navigation buttons.
   - Add tool card on `app/page.tsx` & `Header`.
4. **UI Location:** New route `/tools/compare`.
5. **Edge Cases & Failure Modes:** Mismatched page counts or page dimensions between A & B -> scale canvases to matching DPI before `ImageData` comparison; huge 200-page diffs -> compute lazily page-by-page as user navigates!
6. **Test Plan:** Unit test modifying 1 word + moving 1 image -> `comparePdfDocuments` detects exact modified line and non-zero pixel diff bounding box.
7. **Effort & Dependencies:** **M**; no prerequisites.

#### #34 Watermarks, headers/footers, page numbers, Bates numbering — `MISSING`
1. **Missing/Broken:** No multi-page batch watermark, header/footer, page numbering, or Bates stamping utility.
2. **Recommended Approach:** Existing stack (`pdf-lib` `drawText` / `drawImage` + `embedFontForStyle` across target `pageIndices` with rotation `degrees(...)`, opacity, margins, template variables `{page}`, `{total}`, `{bates:PREFIX:6:100}`). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/stamping.ts` (`applyWatermark`, `applyHeadersFootersAndBates`).
   - Add modal tabs in `/editor` (`EditorToolbar` -> **Watermark / Page Numbers**) AND/OR dedicated `/tools/watermark` route with live miniature preview + page range (`parsePageRanges`).
   - Store applied stamps in undoable state or run directly on export pipeline.
4. **UI Location:** `/editor` (`WatermarkDialog`) and `/tools/watermark`.
5. **Edge Cases & Failure Modes:** Rotated pages (90°/180°/270°) placing header/footer/Bates numbers along the wrong visual edge -> compute visual top/bottom margins accounting for `page.getRotation().angle` + `CropBox` origin!
6. **Test Plan:** Unit test applying rotated diagonal watermark + `{page}/{total}` footer + 6-digit Bates stamp across mixed 0°/90° pages -> reopen via `pdfjs-dist` extracting exact Bates & footer strings.
7. **Effort & Dependencies:** **S–M**; reuses `font-manager.ts` and `parsePageRanges`.

#### #35 Batch processing of many files — `MISSING`
1. **Missing/Broken:** No batch queue runner applying operations (compress, watermark, protect, OCR, PDF-to-images, metadata strip) to 10–50 PDFs and bundling outputs.
2. **Recommended Approach:** Existing stack + Web Worker (#1) + **`jszip`** (`~100 KB`, shared with #9/#20) for downloading processed files cleanly in one ZIP archive.
3. **Steps:**
   - Create `lib/pdf/batch-runner.ts` (`runBatchPipeline(files, operationFn, { concurrency: 1, onFileProgress, abortSignal })`).
   - Create `app/tools/batch/page.tsx` with multi-file queue table (per-file status: Pending / Running / Done / Error), operation selector (Compress / Strip Metadata / Watermark / Encrypt / Extract Page Ranges / To Images), Cancel button, and Download All (`.zip`).
4. **UI Location:** New route `/tools/batch` + card on landing page.
5. **Edge Cases & Failure Modes:** Running multiple files concurrently blowing browser heap memory -> enforce **sequential execution (`concurrency: 1`)**, explicitly nulling input/output `Uint8Array` refs once added cleanly to JSZip; partial failure must NOT abort other files in queue.
6. **Test Plan:** Unit test `runBatchPipeline` with 3 valid PDFs + 1 corrupt PDF verifying 3 succeed, 1 records error cleanly, and ZIP archive contains 3 valid outputs.
7. **Effort & Dependencies:** **M**; depends on `jszip` and desired batch operations (#19, #20, #23, #34).

#### #36 PDF/A conversion and PDF/UA / accessibility tagging — `MISSING`
1. **Missing/Broken:** No PDF/A archiving compliance or `/StructTreeRoot` tagged PDF generation.
2. **Recommended Approach:**
   - **Basic PDF/A-1b/2b (Client-side):** Very difficult to guarantee 100% ISO 19005 validation in pure `pdf-lib` because PDF/A mandates embedding EVERY font, device-independent sRGB ICC color profile (`/OutputIntents`), synchronized XMP PDF/A schema, and forbidding transparency (PDF/A-1b) or encryption.
   - **Recommended Engine:** **`ghostscript-wasm` / `verapdf` or `mupdf-wasm`** (`~6–15 MB` WASM, AGPL/GPL licensing caveats!) vs limited pure-JS PDF/A-2b packaging (`pdf-lib` + bundled minimal sRGB `.icc` + XMP `/Metadata` + ensuring `LiberationSans` embedded fonts). Flag **GPL/AGPL license review** before bundling Ghostscript/MuPDF WASM in proprietary apps!
   - **PDF/UA Tagging:** Extend `pdf-lib` structure tree builder (`StructTreeRoot`, `StructElem` `/H1`, `/P`, `/Figure` + `/Alt` text, `/MarkInfo << /Marked true >>`, `/Lang`) matching `extractPageText` + `PDFImageItem` reading order.
3. **Steps:**
   - Decide compliance target (`PDF/A-2b` allows transparency; avoid `PDF/A-1b` rasterization unless using WASM).
   - Create `lib/pdf/pdfa.ts` (embed sRGB ICC profile `/OutputIntents`, XMP `pdfaid:part="2" pdfaid:conformance="B"`, verify zero unembedded Standard14 fonts remain) & `lib/pdf/tagging.ts` (`/StructTreeRoot` tagging generator + Alt-text inputs in `ImagePropertiesPanel`).
   - Add `/tools/accessibility` or export compliance option in `ExportDialog`.
4. **UI Location:** `ExportDialog` ("PDF/A-2b Archive Export" checkbox) + `ImagePropertiesPanel` Alt-Text field.
5. **Edge Cases & Failure Modes:** Standard 14 fonts (Helvetica/Times/Courier) make a PDF fail PDF/A checks -> must auto-substitute all Standard 14 fonts to embedded TTF (`LiberationSans`) during PDF/A export! Transparency blending in PDF/A-1b invalidates compliance.
6. **Test Plan:** Unit test inspecting exported `/Catalog` for `/OutputIntents`, `/Metadata` XMP PDF/A tags, `/MarkInfo`, `/StructTreeRoot`, and 0 non-embedded fonts.
7. **Effort & Dependencies:** **L**; depends on #27, #28, and ICC asset bundling.

#### #37 Repair of corrupted/malformed PDFs — `MISSING`
1. **Missing/Broken:** Malformed/truncated PDFs fail immediately in `PDFDocument.load` (`load-pdf.ts`, `tools.ts`).
2. **Recommended Approach:** **`qpdf-wasm`** (~2–3.5 MB WASM, Apache-2.0 — shared with #22!) handles broken xref tables, missing `%%EOF`, stray garbage headers, and object-stream reconstruction in browser memory far more reliably than `pdf-lib`. Alternatively, a best-effort JS pre-scanner scanning for `%PDF-` offset + `obj ... endobj` table rebuild as lightweight fallback.
3. **Steps:**
   - Integrate `qpdf-wasm` (`repairPdfBytes(bytes)` running QPDF normalization `--qdf` / clean rewrite without encryption).
   - Surface `"Attempt Automatic Repair"` button in error alert banners (`app/editor/page.tsx`, `merge`, `split`) when `loadPDFDocument` fails with `InvalidPDFException` (plus `/tools/repair` route).
4. **UI Location:** Recovery action in error `StatusMessage` + `/tools/repair`.
5. **Edge Cases & Failure Modes:** Zero-byte or completely non-PDF files cannot be repaired -> verify `%PDF-` signature within first 1024 bytes or presence of `obj`/`endobj` tokens before attempting WASM repair.
6. **Test Plan:** Unit test corrupting xref offsets in a valid PDF byte array -> `repairPdfBytes` recovers readable PDF passing `loadPDFDocument`.
7. **Effort & Dependencies:** **M** (shared `qpdf-wasm` setup with #22).

#### #38 Embedded attachments (list/add/extract) — `MISSING`
1. **Missing/Broken:** Zero support for `/Names /EmbeddedFiles` or `/FileAttachment` annotations.
2. **Recommended Approach:** Existing stack (`pdf-lib` natively has `pdfDoc.attach(bytes, filename, options)` AND reads Catalog `/Names -> /EmbeddedFiles -> /Names` array -> `/EF -> /F` `PDFRawStream` via `decodePdfStreamBytes` already built in `form-xobject-utils.ts`!). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/attachments.ts`: `extractEmbeddedAttachments(bytes)` (inspecting Catalog `/EmbeddedFiles` name tree + page `/FileAttachment` annotations) and `applyAttachmentEdits(pdfDoc, additions, deletions)`.
   - Add **Attachments** tab inside `EditorSidebar` (3rd tab or paperclip button in `EditorTopBar`) listing attachments (`name`, `size`, `mime`), Download button (`Blob` export), Add Attachment picker, and Delete button.
   - Wire `attachmentEdits` into `app/editor/page.tsx` and `exportModifiedPDF`.
4. **UI Location:** `/editor` -> `EditorSidebar` ("Attachments" tab) or `EditorTopBar` paperclip panel.
5. **Edge Cases & Failure Modes:** Deep balanced `/Kids` B-tree in `/EmbeddedFiles` (not just flat `/Names`) -> write recursive name-tree walker; security risk extracting executable `.exe`/`.js`/`.html` attachments -> sanitize filenames & display extension warning before download!
6. **Test Plan:** Unit test calling `pdfDoc.attach(...)` -> `extractEmbeddedAttachments` returns exact filename/bytes -> delete/add via `applyAttachmentEdits` -> verify on reopen.
7. **Effort & Dependencies:** **S**; reuses `decodePdfStreamBytes`.

#### #39 Linearization (fast web view) — `MISSING`
1. **Missing/Broken:** Exported PDFs are standard non-linearized `pdf-lib` output (`pdf-lib` cannot write linearization hint tables `/Linearized`).
2. **Recommended Approach:** **`qpdf-wasm`** (~2–3.5 MB WASM, Apache-2.0, shared with #22 & #37) provides `qpdf --linearize` directly in the browser (`linearizePdfBytes(bytes)`). Zero other JS libraries support full PDF 1.7 linearization.
3. **Steps:**
   - Expose `linearizePdfBytes(bytes)` in `lib/pdf/optimize-wasm.ts` backed by `qpdf-wasm`.
   - Add `"Optimize for Fast Web View (Linearize)"` checkbox inside `ExportDialog` (#10) and optional step inside `/tools/compress` (#19).
4. **UI Location:** `ExportDialog` & `/tools/compress`.
5. **Edge Cases & Failure Modes:** Memory overhead running `qpdf-wasm` on 50 MB PDFs right after `exportModifiedPDF`; verifying `/Linearized` dictionary appears as the first object in resulting bytes.
6. **Test Plan:** Unit test verifying first 512 bytes of linearized output contain `/Linearized` dictionary and reopen cleanly in `pdfjs-dist`.
7. **Effort & Dependencies:** **S** (once `qpdf-wasm` is integrated in #22/#37); otherwise **M**.

#### #40 Crop/resize pages, page boxes, N-up/booklet layouts — `MISSING`
1. **Missing/Broken:** Only reads `CropBox`/`MediaBox` offsets (`getPageCropBoxOffset`); cannot interactively crop pages, change page sizes (e.g., Letter -> A4 with scaling), edit Trim/Bleed/Art boxes, or arrange N-up (2-up/4-up/booklet saddle-stitch).
2. **Recommended Approach:** Existing stack (`pdf-lib` `page.setCropBox`, `page.setMediaBox`, `page.setBleedBox`, `page.setTrimBox`, `page.scale(...)`, plus `pdfDoc.embedPage` for N-up / booklet imposition). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/layout-tools.ts` (`applyPageCrop`, `resizePagesWithScale`, `imposeNUpPdf`, `imposeBookletPdf`).
   - Add **Crop** tool in `EditorToolbar` (drawing/adjusting crop rectangle overlay on `EditorCanvasArea` + margin inputs + Apply to Current/All pages) wired into `PDFPageInfo` & `exportModifiedPDF`.
   - Create `/tools/impose` (or add Layout tab in `EditorToolbar` / tools menu) for N-up (2/4/6/9 pages per sheet) & Booklet imposition.
4. **UI Location:** `/editor` (`Crop` tool in `EditorToolbar` + Crop panel) and `/tools/impose` (Page Resize / N-Up / Booklet).
5. **Edge Cases & Failure Modes:** `CropBox` coordinate inversion on rotated pages (`0/90/180/270`) -> convert screen crop rect via `screenRectToPdfRect`! Downstream `TextLayer`/`ImageLayer` alignment must use updated `CropBox` offset after cropping; booklet page padding with blank pages to multiple of 4 (`totalPages % 4 !== 0`).
6. **Test Plan:** Unit tests for CropBox application + re-opened viewport dimensions in `pdfjs-dist`, N-up 4-page -> 1-page output check, and 5-page -> 8-page booklet signature ordering check `[blank,1,2,blank,...]`.
7. **Effort & Dependencies:** **M**; integrates cleanly with `screenRectToPdfRect`.

#### #41 Hyperlink creation and editing, internal links — `MISSING`
1. **Missing/Broken:** Existing `/Link` annotations inside PDFs are not clickable or editable on the canvas, and users cannot add web (`https://...`) or internal page-jump links.
2. **Recommended Approach:** Existing stack (`pdfjs-dist` `pageProxy.getAnnotations()` inspects `/Link` `url` & `dest`; `pdf-lib` writes `/Annot` `/Subtype /Link` with `/A << /S /URI /URI (...) >>` or `/Dest [pageRef /Fit]`). Zero new dependencies.
3. **Steps:**
   - Create `lib/pdf/links.ts` (`extractPageLinks(pageProxy)` and `writeLinksToPage(pdfDoc, page, links)`).
   - Create `components/editor/link-layer.tsx` (in `hand`/read mode: clickable external/internal links with URL tooltip; in `select` or new `"link"` tool: create/edit/move/delete link rectangles with modal/panel choosing External URL vs Internal Page #).
   - Wire `linkEdits` into `app/editor/page.tsx` (`EditorHistorySnapshot`) & `exportModifiedPDF`.
4. **UI Location:** `/editor` -> `EditorToolbar` ("Link") + `LinkLayer` + `LinkPropertiesPanel`.
5. **Edge Cases & Failure Modes:** **XSS / malicious URI schemes (`javascript:`, `data:`, `vbscript:`) inside existing PDF links** -> strictly whitelist `http:`, `https:`, `mailto:` before opening or rendering hrefs! Internal `/Dest` targets pointing to deleted/reordered pages -> map target page via `pages` array on export (`page.pageIndex` -> `copiedPages[newIdx].ref`).
6. **Test Plan:** Unit test `sanitizeLinkUrl` rejecting `javascript:alert(1)`, plus creating URI + internal page-2 links -> `exportModifiedPDF` -> `pdfjs-dist` `getAnnotations()` verification.
7. **Effort & Dependencies:** **M**; shares page-mapping awareness with #7.

#### #42 AI features (summarize, chat, translate), privacy-compatible — `MISSING`
1. **Missing/Broken:** No local AI features.
2. **Recommended Approach:** To satisfy the hard constraint (*no uploads, no network calls with user data*), cloud LLM APIs (`OpenAI`/`Gemini`/`Anthropic`) are **disqualified** unless user explicitly opts out of local-only mode. Client-side privacy-preserving option requires WebGPU-backed local models via **`@mlc-ai/web-llm`** or **`@huggingface/transformers`** (`~500 KB` JS + quantized `0.5B–3B` ONNX/WebGPU model weights downloaded `~300 MB–1.8 GB` once into CacheStorage; Apache-2.0).
3. **Steps:**
   - Gate behind an explicit **Opt-In Local AI Assistant** drawer checking `navigator.gpu` (WebGPU capability) and warning user of initial local model weight download size (`~400+ MB`).
   - Run inference inside a dedicated Web Worker (`lib/ai/local-llm.worker.ts`) fed with extracted text from `extractPageText` (capped per context window via chunked map-reduce summarization).
   - Provide **Summarize Document**, **Ask Question (Local RAG over page embeddings/keywords)**, and **Translate Page**.
4. **UI Location:** `/editor` -> `EditorTopBar` ("Local AI (Beta)") -> collapsible right side panel.
5. **Edge Cases & Failure Modes:** Devices without WebGPU (`Safari` older versions / low-VRAM laptops) -> gracefully disable/explain requirement rather than crashing tab with OOM; prompt injection inside malicious PDF text -> strictly isolate UI rendering (plain markdown, never execute commands); downloading external weights violates air-gapped zero-network expectations unless user explicitly clicks "Download Model Locally".
6. **Test Plan:** Mock WebLLM worker tests verifying chunked prompt construction, citation page numbers, and clean cancellation/termination on drawer close.
7. **Effort & Dependencies:** **L** (requires `@mlc-ai/web-llm` / `@huggingface/transformers`); works far better after #29 (OCR) for scanned docs.

#### #43 PWA / offline support — `MISSING`
1. **Missing/Broken:** No `manifest.webmanifest`, no icons configured for install, and no Service Worker precaching `/editor`, `/tools/*`, `/pdf.worker.min.mjs`, and `/fonts/LiberationSans-*.ttf`. Next.js `cacheComponents` & static export do not provide offline Service Worker execution by themselves.
2. **Recommended Approach:** Native Web App Manifest (`app/manifest.ts` built into Next.js App Router!) + lightweight custom Service Worker (`public/sw.js` or **`@serwist/next`** `~50 KB` build plugin, MIT) precaching app routes, `/pdf.worker.min.mjs`, `/fonts/*.ttf`, and Next static JS/CSS chunks.
3. **Steps:**
   - Add `app/manifest.ts` returning `MetadataRoute.Manifest` (name, short_name, `display: "standalone"`, `file_handlers` for `application/pdf` so OS "Open With" can launch `/editor` directly!, SVG/PNG icons in `public/icons/`).
   - Add Workbox/Serwist or clean cache-first static asset + stale-while-revalidate route Service Worker (`public/sw.js`) registered safely client-side (`useEffect` in `components/layout/sw-register.tsx`) **with cache versioning and zero caching of user documents**.
   - Handle `window.launchQueue` on `/editor` for PWA `file_handlers` OS launch!
4. **UI Location:** Browser Install prompt + `/editor` offline status badge.
5. **Edge Cases & Failure Modes:** `next.config.ts` dev vs prod SW registration causing stale dev HMR bundles -> ONLY register `/sw.js` when `process.env.NODE_ENV === "production"`! Also ensure WASM/font assets (`pdf.worker.min.mjs`, `LiberationSans-*.ttf`) are explicitly included in precache manifest.
6. **Test Plan:** Unit test `app/manifest.ts` structure + `launchQueue` handler test opening dropped/launched PDF file into `/editor`.
7. **Effort & Dependencies:** **M**; huge UX win combined with #1 and #25.

---

## 5. Cross-Cutting Audit

### 5.1 Performance
- **PDF.js Web Worker:** Configured cleanly via `pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"` (`lib/pdf/load-pdf.ts`), keeping PDF parsing and canvas rasterization off the main thread. `activeRenderTasks` cancels superseded zoom/page renders cleanly (`lib/pdf/render-pdf.ts`), and `renderPageThumbnail` zeros `canvas.width = 0; canvas.height = 0;` plus `pageProxy.cleanup()` on finish.
- **Main-Thread Bottlenecks Observed:**
  1. `EditorSidebar` (`sidebar.tsx:63-104`) renders thumbnails for **all** pages sequentially on load (no `IntersectionObserver`), locking bandwidth/CPU on 100–500 page files.
  2. `pdf-lib` executes entirely on the main thread: `analyzePageContent` (`PDFDocument.load(rawBytes)`), `buildSinglePagePreviewPdf` (`PDFDocument.load(rawBytes)` + `copyPages` + `save()` on **every single keystroke/drag commit** in `textEdits` / `imageEdits` via `canvas-area.tsx:249-290`), `mergePDFDocuments`, and `exportModifiedPDF`. Re-parsing a 40 MB `rawBytes` on every subtle move/color tweak causes noticeable UI lag.
  3. `EditorHistorySnapshot` in `app/editor/page.tsx` stores entire `imageDataUrl` base64 strings directly inside undo/redo arrays without deduplicated asset tables, multiplying memory footprint across rapid image edits.
  4. `loadPDFDocument` stores `rawBytes` alongside `pdfDocProxy` (duplicating raw file bytes across `pdf.worker` + main thread + every `buildSinglePagePreviewPdf` `.slice()`).

### 5.2 Robustness & Test Corpus
- **Validation Limits:** Enforce 50 MB max PDF (`DEFAULT_MAX_FILE_SIZE_BYTES`), 25 MB image (`validateImageFile`), 500 pages max (`DEFAULT_MAX_PAGE_COUNT`).
- **Error Handling:** Rejects empty files, wrong MIME/extensions, encrypted PDFs (`PasswordException` -> clean message), and invalid magic headers (`InvalidPDFException` -> clean message). Multi-stream `PDFArray` `/Contents` supported safely (`content-stream-parser.ts:100`).
- **Test Corpus Gap:** `tests/fixtures/pdf-fixtures.ts` and unit suites generate synthetic `pdf-lib` PDFs + 10-byte corrupt arrays. There is **no real-world PDF regression corpus** (e.g., Chrome/Skia printouts with `/Differences` + XObjects, LibreOffice/Word ToUnicode subsets, macOS Quartz flipped streams, hybrid cross-reference PDFs, linearized/incremental-update PDFs, AcroForms, or malformed xref recovery fixtures).

### 5.3 Content-Stream Engine Audit
- **Tokenizer & Parser (`content-stream-parser.ts`):** Handles comments (`%`), nested/escaped literal strings (`\( \) \octal \n \r \t`), hex strings (`<...>`), arrays (`[...]`), nested dicts (`<<...>>`), PDF names with `#XX` decoding, inline images (`BI...ID...EI`), graphics stack (`q/Q/cm`), colors (`rg/g/k/sc/scn`), text positioning (`BT/ET/Tm/Td/TD/T*`), spacing (`Tc/Tw/Tz/TL/Ts/Tr`), text show (`Tj/TJ/'/"`), and nested Form XObject `Do` traversal (`depth < 8` cycle-guarded via `_visitedStreams`).
- **Encodings (`encoding.ts`):** WinAnsi, MacRoman, StandardEncoding, `/Differences` (partial Adobe Glyph List subset ~170 glyph names — uncommon Unicode glyph names beyond the lookup map may fall back silently), `/ToUnicode` CMap (`beginbfchar`/`beginbfrange`), 2-byte CID detection, `/FirstChar`/`/LastChar`/`/Widths` subset checking.
- **Confirmed Limitations / Unsupported Cases:**
  1. `Type3` fonts, `Symbol`, `ZapfDingbats`, and `Identity-H/V` fonts lacking `/ToUnicode` -> `delete_move_only` (must substitute font via `TypographyToolbar` to edit text characters).
  2. Vertical writing mode (`wMode = 1` / vertical `CMap`) and RTL/BiDi/ligature glyph shaping.
  3. Inline image heuristic (`ID` -> scan for whitespace + `EI` + delimiter): binary image payloads accidentally containing `\nEI ` bytes without explicit length scanning can truncate the inline token.
  4. Non-axis-aligned / skewed / rotated text matrices: `TextLayer` wraps bounding boxes cleanly in unrotated screen rects (`pdfRectToScreenRect`) rather than rotated polygon hitboxes.
  5. Moving/resizing Form XObject elements expands `/BBox` generously, and repeated identical `Do` templates split cleanly (`_eN`), though `extractStreamTextOps` in `content-stream-parser.ts` does not pass `cropBoxOffset` down automatically unless `locateTextBlockInStream` adjusts by `cropBoxOffset` (correctly handled cleanly in `locateTextBlockInStream`, though rotated/cropped Form coordinates warrant real-world corpus testing).

### 5.4 Test Coverage Breakdown
- **Tested (`26` files, `147` tests passing):**
  - Core PDF libs: `load-pdf.ts`, `page-operations.ts`, `tools.ts`, `export-pdf.ts`, `annotations.ts`, `text-bounds.ts`, `text-extraction.ts`, `font-manager.ts`, `pending-file.ts`, `file-validation.ts`
  - Editing Engine: `content-stream-parser.ts`, `content-stream-writer.ts`, `encoding.ts`, `text-locator.ts`, `editing-capabilities.ts`, `text-mutator.ts`, `image-extractor.ts`, `image-mutator.ts`, `form-xobject-*`, `preview-builder.ts`
  - Components: `Dropzone`, `GlobalDropOverlay`, `Button`, `Badge`, `StatusMessage`, `Dialog`, `EditorToolbar`, `TextLayer`, `TextPropertiesPanel`, `TypographyToolbar`, `ImageLayer`, `ImagePropertiesPanel`, `AnnotationLayer`
- **Untested (`0` dedicated automated tests):**
  - **All App Router Pages:** `app/page.tsx`, `app/editor/page.tsx` (including `handleUndo`/`handleRedo`, unsaved-changes confirmation modal, `handleReplaceImageFileChange` WebP canvas conversion, keyboard shortcuts), `app/tools/merge/page.tsx`, `app/tools/split/page.tsx`, `app/tools/images-to-pdf/page.tsx`, `app/privacy/page.tsx`
  - **Orchestrator & Chrome Components:** `EditorCanvasArea` (`canvas-area.tsx`), `EditorSidebar` (`sidebar.tsx` + drag reorder), `EditorTopBar` (`top-bar.tsx`), `Header`, `Footer`, `ToolCard`
  - **Canvas Render Pipeline & Utils:** `lib/pdf/render-pdf.ts` (`renderPDFPageToCanvas` cancellation / `renderPageThumbnail`), `lib/utils.ts` (`formatBytes`), and non-PNG/JPEG `toEmbeddableDataUrl` browser canvas conversion.

### 5.5 Security & Privacy
- **Strengths:** Zero remote uploads, zero user tracking/analytics scripts, zero document persistence in LocalStorage/IndexedDB, clean `pdfDocProxy.destroy()` on close/unmount (`load-pdf.ts`, `page.tsx`), `isEvalSupported: false` passed to `pdfjsLib.getDocument` (`load-pdf.ts:78`, `canvas-area.tsx:266`) disabling arbitrary JS evaluation inside PDFs.
- **Gaps:**
  - `next.config.ts` configures **no security headers** (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Frame-Options`). Tight CSP (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' blob: data:; connect-src 'self';`) would provide verifiable cryptographic/browser proof against future accidental telemetry or XSS exfiltration.
  - Note: if interactive `/Link` annotations (#41) are added later, untrusted `javascript:`/`data:` schemes must be sanitized strictly.

### 5.6 Next.js 16 Specifics
- `next/font/google` in `app/layout.tsx` avoids runtime Google font requests cleanly.
- `next build` currently prints a security upgrade advisory on Next.js `16.4.3`.
- **Bundle & SSR Observation:** `load-pdf.ts` and `canvas-area.tsx` import `pdfjs-dist/legacy/build/pdf.mjs` statically at top level. Using dynamic `import("pdfjs-dist/legacy/build/pdf.mjs")` and lazy-loading `@pdf-lib/fontkit` / `pdf-lib` inside client actions keeps `/` landing-page JS lean and prevents server prerender workers from importing heavy browser PDF modules unnecessarily.

### 5.7 UX Review
- **Strengths:** Honest empty states, clear capability banners (`Unsupported` / `Subset font` warning with 1-click `Auto-Substitute Font`), floating pill action bars + sticky bottom property panels, Ctrl+Z feedback banners, Global whole-window PDF drag-and-drop.
- **Gaps:** No granular multi-step progress bars for long exports/merges/thumbnail generation (just spinners `"Exporting..."`/`"Rendering page..."`); `app/page.tsx:86` badge still reads `"Phase 1 UI Shell & Architecture"` and `toolbar.tsx:175` still says `"Overlays are added on top; original PDF text is preserved"`, contradicting Phases 7.1–7.4 direct stream editing; unimplemented shortcut tooltips `(V)/(H)/(+)/(-)` in `toolbar.tsx`; `Reset Zoom` mislabeled as Fit-to-Width while hardcoding `1.0`.

---

## 6. Recommended Build Order (Top 10 Features to Build Next)

1. **Performance Worker + Lazy Sidebar + Fit-to-Width Fixes (#1 + #2)**  
   *Why:* Fixes existing broken `fitToWidth`, stops UI stutter on large PDFs and preview re-renders, and provides the Web Worker infrastructure needed by batch/compression/export tools. *Deps:* None.
2. **Keyboard Shortcuts Wiring, Canvas Text Copy, & Accessibility Fixes (#26 + #6)**  
   *Why:* Immediately fulfills already-advertised shortcuts `(V)/(H)/(+)/(-)`, enables native canvas text drag-copy (`Ctrl+C`), fixes `hand` drag-to-pan, and traps `Dialog` focus. *Deps:* None.
3. **Overlay Text & Image Polish + Annotations Suite (#14 + #15 + #13)**  
   *Why:* Closes obvious editor parity gaps (resizing/rotating added image overlays, resizing/wrapping added text boxes, adding shapes, arrows, underline/strike, sticky notes, stamps). *Deps:* #6 helps markup snapping.
4. **PDF Search (`Ctrl+F`) & Outline/Bookmarks Sidebar (#5 + #4)**  
   *Why:* Core reader expectations for navigating real multi-page documents quickly. *Deps:* #6 (`TextLayer`/extraction spans).
5. **Save-As Filename Dialog, Print, & Insert Blank Page (#10 + #11 + #7)**  
   *Why:* Completes everyday Basic editing workflows cleanly without extra dependencies. *Deps:* Export pipeline.
6. **PDF to Images (`PNG/JPG` + DPI) & Split Every N Pages (#20 + #9)**  
   *Why:* Rounds out `/tools/*` utility suite cleanly using `pdfjs-dist` + single shared lightweight dependency (`jszip`). *Deps:* `jszip`.
7. **Visual Signature Modal — Draw / Type / Upload (#18)**  
   *Why:* High-demand PDF workflow requiring zero new packages (canvas pad + PNG dataUrl -> #15 overlay placement). *Deps:* #15 (overlay resize).
8. **Interactive AcroForm Filling & Flattening (#17)**  
   *Why:* Unlocks filling tax/application/contract forms cleanly using built-in `pdf-lib` + `pdfjs-dist` widget bounds. *Deps:* None (prerequisite for #32 Form Creation).
9. **Password Protect / Unlock & Repair via `qpdf-wasm` (#22 + #37 + #39)**  
   *Why:* Solves `pdf-lib`'s biggest core gap (encrypted PDFs, permissions, corrupt xref repair, linearization) with one shared Apache-2.0 WASM module loaded lazily on demand. *Deps:* `qpdf-wasm` (lazy dynamic import).
10. **True Permanent Region Redaction + Metadata Editor/Scrubber (#23 + #30)**  
    *Why:* Evolves existing content-stream deletion into verified privacy-grade redaction (partial span splitting, vector/image pixel blacking, and `/Info`/XMP scrubbing). *Deps:* #23 metadata editing.

---

## 7. Risks & Technical Debt

1. **Main-Thread `PDFDocument.load` Bottleneck in Live Preview:** `EditorCanvasArea` calls `buildSinglePagePreviewPdf(rawBytes, ...)` whenever `textEdits` or `imageEdits` changes, re-parsing the entire PDF binary each time (`canvas-area.tsx:261-265`). On >25 MB PDFs, dragging text/images will lag without caching the parsed source document in a Web Worker or reusing copied page buffers.
2. **UI Copy Drift vs Implemented Capabilities:** `app/page.tsx:86` still displays `"Phase 1 UI Shell & Architecture"`, `components/editor/toolbar.tsx:175` claims `"original PDF text is preserved"`, and `toolbar.tsx` tooltips list unimplemented shortcuts `(V)/(H)/(+)/(-)`.
3. **`fitToWidth` Dead Code & Unwired Tool Mode:** `app/editor/page.tsx` maintains `fitToWidth` state and passes it to `EditorCanvasArea`, which ignores it; `"hand"` tool only sets `cursor-grab` without implementing drag-to-scroll.
4. **Asset Duplication & WOFF Upload Gap:** `app/editor/page.tsx` duplicates canvas-to-PNG conversion (`toEmbeddableDataUrl`) alongside `lib/pdf/tools.ts` (`readImageFileAsBytes`), and `export-pdf.ts` duplicates PNG/JPG embedding alongside `image-mutator.ts` (`embedImageDataUrl`). Meanwhile `typography-toolbar.tsx` allows selecting `.woff` files that `@pdf-lib/fontkit` cannot directly embed if compressed.
5. **Inline Image Heuristic & Shared-Glyph Width Assumptions:** `tokenizeContentStream` (`content-stream-parser.ts:496-519`) scans raw binary inline images for `\sEI[\sdelim]`, which can mis-split rare raw binary payloads containing those byte sequences; `computeTextAdvanceWidth` (`encoding.ts:782`) estimates CID glyph widths heuristically (`0.55 * fontSize`), which can shift dependent sibling `Tj` ops on proportional Type0 fonts when edited inside a shared `BT..ET` block.
6. **App Router Integration Blind Spot in Tests:** All 147 unit/component tests pass, **but zero automated tests exercise `app/editor/page.tsx`**, `EditorCanvasArea`, `EditorSidebar`, `EditorTopBar`, or `lib/pdf/render-pdf.ts` end-to-end (leaving Undo/Redo state edge cases and `fitToWidth` drift unverified by CI).
7. **CSP & Next.js Version Advisory:** `next.config.ts` lacks strict browser Content Security Policy headers, and Next.js `16.4.3` triggers a built-in security advisory during `next build`.
