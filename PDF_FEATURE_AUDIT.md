# PDF Feature Audit & Implementation Roadmap

**Audit scope:** P01–P11, text-box layout and image-overlay changes, and AcroForm filling.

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

### 1.2 Verification

The regression suites cover search, bookmarks, text copying, export, print, page management, PDF-to-images, theme and mobile behavior, and overlay editing. Section 5.4 lists the relevant suites.

### 1.3 Network & Storage Privacy Check

PDF parsing, editing, thumbnails, and export run locally. PDF.js loads its worker from the app, and the editing worker processes PDF data in the browser. Liberation Sans loads from the app's static assets. Theme preferences use local storage.

Vercel Web Analytics measures visits and page views. PDF bytes, text, filenames, and document metadata stay in the browser. Geist and Geist Mono are fetched by Next.js at build time.

### 1.4 Complete Application Map

#### Routes (`app/`)
- `/` ([app/page.tsx](app/page.tsx)) — Landing page, prominent `Dropzone`, `GlobalDropOverlay`, tool directory (`ToolCard`s), privacy pillars
- `/editor` ([app/editor/page.tsx](app/editor/page.tsx)) — Interactive PDF editor workspace (`EditorTopBar`, `EditorToolbar`, `EditorSidebar`, `EditorCanvasArea`, `GlobalDropOverlay`)
- `/tools/merge` ([app/tools/merge/page.tsx](app/tools/merge/page.tsx)) — Multi-PDF upload, queue reordering, and local merge export
- `/tools/split` ([app/tools/split/page.tsx](app/tools/split/page.tsx)) — Ranges, odd/even presets, and splitting into individual pages or fixed-size chunks with ZIP output (`1-3, 5, 8-10`)
- `/tools/images-to-pdf` ([app/tools/images-to-pdf/page.tsx](app/tools/images-to-pdf/page.tsx)) — PNG/JPEG/WebP conversion with A4/Letter/Fit, orientation, margins
- `/tools/pdf-to-images` ([app/tools/pdf-to-images/page.tsx](app/tools/pdf-to-images/page.tsx)) — Selected pages to PNG or JPEG at 72, 150, or 300 DPI, with ZIP output for multiple images
- `/privacy` ([app/privacy/page.tsx](app/privacy/page.tsx)) — Local processing architecture & privacy policy page

#### Major Components (`components/`)
- **Editor:** `EditorTopBar` (`top-bar.tsx`), `EditorToolbar` (`toolbar.tsx`), `EditorSidebar` (`sidebar.tsx`), `EditorCanvasArea` (`canvas-area.tsx`), `ImageLayer` (`image-layer.tsx`), `ImagePropertiesPanel` (`image-properties-panel.tsx`), `TextLayer` (`text-layer.tsx`), `TextPropertiesPanel` (`text-properties-panel.tsx`), `TypographyToolbar` (`typography-toolbar.tsx`), `AnnotationLayer` (`annotation-layer.tsx`)
- **Layout & Navigation:** `Header` (`components/layout/header.tsx`), `Footer` (`components/layout/footer.tsx`), `ToolCard` (`components/tools/tool-card.tsx`)
- **Upload & UI Primitives:** `Dropzone` (`dropzone.tsx`), `GlobalDropOverlay` (`global-drop-overlay.tsx`), `Button`, `Badge`, `Dialog` (+ `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogCloseButton`), `StatusMessage`

#### Editor Tools & Toolbar Actions

- Select supports existing PDF text and images as well as overlays. Hand pans by dragging. Copy Text enables native text selection and clipboard copy.
- Text, Image, Freehand, and Highlight add overlays. Text boxes support wrapping and resizing. Image overlays support resizing and center-based rotation.
- The top bar provides search, print, undo/redo, export, and theme selection. The toolbar provides zoom, fit-width, fit-page, and page rotation.
- The sidebar switches between thumbnails and bookmarks. Its page actions include reorder, rotate, delete, insert blank, duplicate, and extract.

#### Keyboard Shortcuts

- `V`, `H`, `C`, `T`, and `D` select editor tools. `+`/`=` and `-` zoom, `0` resets zoom, and `?` opens the shortcuts reference.
- `Ctrl/Cmd+F` opens search. Enter and Shift+Enter move between matches, and Escape closes it.
- `Ctrl/Cmd+P` prints the open document. Undo and redo use `Ctrl/Cmd+Z`, `Ctrl+Y`, or `Ctrl/Cmd+Shift+Z`.
- Arrows and Page Up/Down navigate pages. Escape clears selections or closes dialogs. Delete and Backspace remove selected objects. Shift toggles the aspect-ratio lock while resizing an image.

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
| 1 | Open PDF (picker, drag-drop), large files without UI freeze | Basic | **PARTIAL** | Picker and global PDF drag-and-drop. PDF.js and the editing worker offload parsing and export, and the sidebar renders thumbnails in batches. The editor caps files at 150 MB and 1,000 pages, with warnings above 50 MB or 300 pages. Large-file performance remains workload-dependent. |
| 2 | Smooth page rendering, zoom, fit-to-width, navigation | Basic | **PARTIAL** | Zoom spans 25%–300%. Fit Width and Fit Page respond to viewport size and page rotation. Page jump and previous/next navigation are available. Continuous multi-page scrolling remains open. |
| 3 | Page thumbnails sidebar | Basic | **PRESENT** | The responsive thumbnail sidebar renders visible cards in batches and evicts distant thumbnails. Rotation badges and drag reordering are supported. |
| 4 | Outline/bookmarks sidebar | Basic | **PRESENT** | Bookmarks tab reads the PDF outline, resolves internal destinations, and filters external URL schemes. Coverage in `p05-outline.test.tsx`. |
| 5 | Text search with highlighted matches & next/previous | Basic | **PRESENT** | Document-wide search supports match highlighting, case and whole-word options, next/previous navigation, and cancellation. Coverage in `p04-search.test.tsx`. |
| 6 | Text selection and copy | Basic | **PRESENT** | Copy Text mode provides drag selection, clipboard copying, and rotation-aware placement. The text properties panel also copies selected lines. Coverage in `p06-text-selection.test.tsx`. |
| 7 | Page management (rotate, delete, reorder, insert blank, extract) | Basic | **PRESENT** | Editor sidebar rotates, reorders, deletes, inserts blank pages, duplicates pages, and extracts selected pages. Coverage in `p09-page-management.test.tsx`. |
| 8 | Merge PDFs | Basic | **PRESENT** | `mergePDFDocuments` (`lib/pdf/tools.ts`) & `MergePdfPage` (`app/tools/merge/page.tsx`) with reordering & validation (`pdf-tools.test.ts`) |
| 9 | Split PDFs (ranges, every N pages) | Basic | **PRESENT** | Supports ranges, odd/even presets, individual pages, fixed-size chunks, and multi-file ZIP export. Coverage in `p10-split-and-images.test.tsx`. |
| 10 | Download/export, save-as with filename | Basic | **PRESENT** | Editor and tools accept custom output filenames. The save helper uses the system picker where available and supports browser downloads. Coverage in `p07-export-dialog.test.tsx` and `p07-tools-pages.test.tsx`. |
| 11 | Print | Basic | **PRESENT** | Print button and Ctrl/Cmd+P print the open PDF with pending edits via an iframe or tab. Coverage in `p08-print.test.tsx`. |
| 12 | Dark mode / responsive/mobile layout | Basic | **PRESENT** | System, light, and dark themes persist across visits. The editor uses a mobile drawer, compact controls, and scroll-aware property panels. Coverage in `p11-theme-and-mobile.test.tsx`. |
| 13 | Annotations (highlight, underline, strike, sticky, freehand, shapes, arrows, stamps) | Intermediate | **PARTIAL** | `AnnotationLayer` + `exportModifiedPDF` implement `draw`, `highlight`, `text`, `image`; **underline, strikethrough, sticky notes, shapes, arrows, stamps** missing (`annotations.test.ts`, `annotations-export.test.ts`) |
| 14 | Add text boxes (font, size, color, position, drag/resize) | Intermediate | **PARTIAL** | Text overlays support insertion, size and color selection, three standard fonts, inline editing, moving, and corner resizing. Preview and export share width wrapping and line baselines. Custom overlay fonts and post-placement typography controls remain open. |
| 15 | Add images (insert, move, resize, rotate) | Intermediate | **PRESENT** | Image overlays support PNG/JPEG/WebP insertion, moving, corner resizing, 90° rotation, and angle entry. The preview and PDF export rotate around the image center. |
| 16 | Edit or replace existing embedded images | Intermediate | **PRESENT** | `extractPageImagesFromLeaf` (`image-extractor.ts`), `applyImageEditsToPageAsync` (`image-mutator.ts`), `ImageLayer`, `ImagePropertiesPanel`, `buildSinglePagePreviewPdf`, `exportModifiedPDF` (`image-and-form-editing.test.ts`, `image-editing-ui.test.tsx`) |
| 17 | Form filling (text, checkbox, radio, dropdown) and flatten | Intermediate | **PRESENT** | The editor lists existing AcroForm fields for the current page and previews filled values. Save As keeps fields editable in the original page order or flattens them on request. Reordering, adding, or removing pages requires flattening. XFA, password fields, and fields with multiple selections remain open. |
| 18 | Visual signature (draw / type / upload image) with placement | Intermediate | **MISSING** | No dedicated signature modal, cursive type generator, reusable signature store, or signature placement tool |
| 19 | Compression/optimization presets (downsampling, object streams) | Intermediate | **MISSING** | Uses default `pdfDoc.save()`; no image downsampling, stream optimization UI, or compression presets |
| 20 | Images to PDF; PDF to images (PNG/JPG, DPI choice) | Intermediate | **PRESENT** | Images convert to PDF. Selected PDF pages export as PNG or JPEG at 72, 150, or 300 DPI, with JPEG quality and multi-image ZIP options. Coverage in `p10-split-and-images.test.tsx`. |
| 21 | Export to Word/Excel/PowerPoint (basic) | Intermediate | **MISSING** | No `.docx` / `.xlsx` / `.pptx` conversion library or exporter |
| 22 | Password protect/unlock and permissions | Intermediate | **MISSING** | `loadPDFDocument` & `tools.ts` catch `"PasswordException"` and show an error (`ignoreEncryption: false`); no password unlock prompt, no decrypt-on-open, no write encryption/permissions (`pdf-lib` lacks native encryption) |
| 23 | Metadata editing | Intermediate | **MISSING** | No PDF `/Info` or XMP inspector/editor (`getTitle`/`setTitle`, author, keywords, etc.) |
| 24 | Undo/redo across ALL edit types | Intermediate | **PRESENT** | Undo and redo cover page operations, overlay edits, and existing text and image edits. History deduplicates image assets. Coverage in `p09-page-management.test.tsx` and `p03-performance.test.tsx`. |
| 25 | Autosave/recovery from crash or accidental tab close | Intermediate | **MISSING** | The editor warns before closing with unsaved edits. Crash recovery and document persistence remain open. |
| 26 | Keyboard shortcuts and accessibility of the UI itself | Intermediate | **PARTIAL** | Editor shortcuts and their dialog are wired. The dialog traps and restores focus. Full keyboard and screen-reader coverage for canvas operations remains open. |
| 27 | True text editing inside existing paragraphs (reflow, matching, Unicode, RTL, ligatures, subset) | Advanced | **PARTIAL** | Single-line `PDFTextBlock` & Form XObject stream edit/delete/move/style, ToUnicode/CID + `@pdf-lib/fontkit` Unicode LiberationSans & custom TTF (`content-stream-parser.test.ts`, `text-mutator.test.ts`, `text-editing-integration.test.ts`, `typography-export.test.tsx`, `image-and-form-editing.test.ts`); Paragraph reflow, RTL/BiDi shaping, and ligature shaping remain open. Editing supported Type 3 lines can use a substitute font. |
| 28 | Font handling: detect missing fonts, user font upload, fallback warnings | Advanced | **PARTIAL** | Font warnings, substitute fonts, and validated TTF/OTF upload are available. A document-wide font inventory and canvas fallback alerts remain open. |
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
| **Basic** | 10 | 2 | 0 | 0 | **12** |
| **Intermediate** | 5 | 3 | 6 | 0 | **14** |
| **Advanced** | 0 | 2 | 15 | 0 | **17** |
| **TOTAL** | 15 | 7 | 21 | 0 | **43** |

---

## 4. Detailed Implementation Plans (All `PARTIAL` & `MISSING` Features)

### BASIC TIER

#### #1 Large-file performance — `PARTIAL`

Measure open time, memory, and responsiveness at and near the file limits. Thumbnail virtualization, debounced previews, source-document caching, and an editing worker already provide the baseline.

#### #2 Continuous multi-page viewing — `PARTIAL`

Add a virtualized continuous view that reuses the zoom, fit, rotation, and navigation controls.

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

#### #14 Text-box typography — `PARTIAL`

Add post-placement font, size, color, and alignment controls. Extend the shared preview/export layout when adding embedded overlay fonts and Unicode coverage.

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

#### #26 Canvas accessibility — `PARTIAL`

Audit keyboard interaction and screen-reader announcements across canvas selection, movement, and resizing. Reuse the existing keyboard shortcuts and dialog focus management.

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

#### #28 Font inventory and fallback warnings — PARTIAL

Add a document-wide font inventory covering embedded, subset, and missing fonts. Surface canvas fallback warnings and add management for uploaded fonts. The current upload flow validates TTF and OTF files.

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

#### #30 Permanent redaction — MISSING

Treat permanent redaction as a dedicated project. An export must remove the marked content from the underlying text, vector, and image data. Its design also needs to account for shared objects, hidden layers, attachments, metadata, and previous revisions that could retain the same data.

Before release, test synthetic sensitive markers in each supported content type. Inspect the reopened file through rendering, text extraction, and decoded object inspection. Include shared objects and partial overlaps. Reject unsupported cases before saving and verify that the intended neighboring content is preserved.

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

- PDF.js uses a local worker and cancels superseded page renders. Thumbnail rendering follows viewport intersection and evicts distant thumbnails.
- The editing worker handles page analysis, preview generation, merge, and export with a main-thread fallback. The preview is debounced and source documents are cached.
- History stores shared image assets by reference. Large-file memory still includes both the editor's source bytes and PDF.js's copy.

### 5.2 Robustness & Test Corpus

- PDF validation allows up to 150 MB and 1,000 pages, with warnings above 50 MB or 300 pages. Individual image uploads are capped at 25 MB.
- The corpus covers scanned pages, form fields, encryption, corrupt files, RTL text, multicolumn layouts, and long bookmarked PDFs. The test suite exercises load, content analysis, and no-op export.

### 5.3 Content-Stream Engine Audit
- **Tokenizer & Parser (`content-stream-parser.ts`):** Handles comments (`%`), nested/escaped literal strings (`\( \) \octal \n \r \t`), hex strings (`<...>`), arrays (`[...]`), nested dicts (`<<...>>`), PDF names with `#XX` decoding, inline images (`BI...ID...EI`), graphics stack (`q/Q/cm`), colors (`rg/g/k/sc/scn`), text positioning (`BT/ET/Tm/Td/TD/T*`), spacing (`Tc/Tw/Tz/TL/Ts/Tr`), text show (`Tj/TJ/'/"`), and nested Form XObject `Do` traversal (`depth < 8` cycle-guarded via `_visitedStreams`).
- **Encodings (`encoding.ts`):** WinAnsi, MacRoman, StandardEncoding, `/Differences` (partial Adobe Glyph List subset ~170 glyph names — uncommon Unicode glyph names beyond the lookup map may fall back silently), `/ToUnicode` CMap (`beginbfchar`/`beginbfrange`), 2-byte CID detection, `/FirstChar`/`/LastChar`/`/Widths` subset checking.
- **Confirmed Limitations / Unsupported Cases:**
  1. `Type3` fonts, `Symbol`, `ZapfDingbats`, and `Identity-H/V` fonts lacking `/ToUnicode` -> `delete_move_only` (must substitute font via `TypographyToolbar` to edit text characters).
  2. Vertical writing mode (`wMode = 1` / vertical `CMap`) and RTL/BiDi/ligature glyph shaping.
  3. Inline image heuristic (`ID` -> scan for whitespace + `EI` + delimiter): binary image payloads accidentally containing `\nEI ` bytes without explicit length scanning can truncate the inline token.
  4. Non-axis-aligned / skewed / rotated text matrices: `TextLayer` wraps bounding boxes cleanly in unrotated screen rects (`pdfRectToScreenRect`) rather than rotated polygon hitboxes.
  5. Moving/resizing Form XObject elements expands `/BBox` generously, and repeated identical `Do` templates split cleanly (`_eN`), though `extractStreamTextOps` in `content-stream-parser.ts` does not pass `cropBoxOffset` down automatically unless `locateTextBlockInStream` adjusts by `cropBoxOffset` (correctly handled cleanly in `locateTextBlockInStream`, though rotated/cropped Form coordinates warrant real-world corpus testing).

### 5.4 Test Coverage

- Search, bookmarks, copy, Save As, print, page management, PDF-to-images, theme, and mobile behavior have dedicated P04–P11 suites.
- The editor shell, canvas, sidebar, tools, PDF editing engine, and PDF round trips have component or integration coverage.
- Form tests reopen editable and flattened AcroForms, check field types and dropdown export values, and verify flattening after reordering.
- `overlay-and-text-ux.test.tsx` compares text-box line breaks and baselines with a reopened export, and checks preview and exported image rotation.

### 5.5 Security & Privacy

PDF content processing and export run in the browser, PDF.js disables evaluation, and document disposal releases the PDF.js proxy. Site analytics measures visits and page views. An explicit Content Security Policy with allowances for the app's fonts, workers, and analytics remains open.

### 5.6 Next.js 16 Specifics
- `next/font/google` in `app/layout.tsx` avoids runtime Google font requests cleanly.
- `next build` currently prints a security upgrade advisory on Next.js `16.4.3`.
- **Bundle & SSR Observation:** `load-pdf.ts` and `canvas-area.tsx` import `pdfjs-dist/legacy/build/pdf.mjs` statically at top level. Using dynamic `import("pdfjs-dist/legacy/build/pdf.mjs")` and lazy-loading `@pdf-lib/fontkit` / `pdf-lib` inside client actions keeps `/` landing-page JS lean and prevents server prerender workers from importing heavy browser PDF modules unnecessarily.

### 5.7 UX Review

Search, bookmarks, Copy Text, fit controls, print, persistent themes, and page management expose the shipped reader and editor workflows. The remaining UX work includes continuous reading, typography controls for placed text boxes, and keyboard access to canvas movement and resizing.

---

## 6. Recommended Build Order

1. Extend overlay typography and add underline, strikethrough, notes, shapes, and arrows (#13, #14).
2. Add visual signatures and extend form support where needed (#18).
3. Add metadata editing (#23). Develop permanent redaction as a separate project with its own acceptance tests (#30).
4. Evaluate password protection, malformed-file recovery, and linearization (#22, #37, #39).
5. Add a continuous reader and test performance at the file limits (#1, #2).

---

## 7. Risks & Technical Debt

- Representative large-file timing and memory measurements remain open. Browser worker failures can fall back to the main thread.
- Inline-image termination and estimated CID glyph advances can affect content-stream editing in unusual PDFs.
- Added text boxes use standard PDF fonts. Their placement and wrapping match export for supported glyphs. Custom fonts, alignment, and post-placement typography remain open.
- The Canvas and App Router suites cover editor actions through rendered components. Additional browser coverage can exercise real clipboard, print, save-picker, and touch behavior.
- The current Next.js build reports a security advisory. Browser security headers remain open.
