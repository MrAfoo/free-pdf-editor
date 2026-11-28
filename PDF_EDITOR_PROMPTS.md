# PDF Editor: Prompts for Your Coding Agent (one feature at a time)

How to use: paste the GLOBAL RULES block first in a fresh agent session, then paste ONE prompt at a time. Finish it, run the checks, commit, then move to the next. Do not combine prompts.

---

## GLOBAL RULES (paste before every prompt, or once per session)

```
You are working on my browser-local PDF editor (Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, pdfjs-dist, pdf-lib, @pdf-lib/fontkit, Vitest + jsdom). Repo root: f:\vs\Projects\pdf.

Hard rules:
1. 100% client-side. No backend, no uploads, no network calls with document bytes, no analytics. The only allowed fetches are same-origin static assets.
2. No new dependency unless the prompt names it. If you think one is needed, stop and ask.
3. Match existing code style, folder layout, and naming. Reuse existing helpers (screenToPdfCoordinates, pdfRectToScreenRect, font-manager.ts, PageStreamSession, parsePageRanges, etc.) instead of duplicating them.
4. All new edit types must integrate with EditorHistorySnapshot so Undo/Redo works.
5. Every new feature needs Vitest tests. Existing tests must keep passing.
6. Before finishing, run: npx tsc --noEmit && npm run lint && npx vitest run. Fix everything. Do not finish with failures.
7. Do not refactor unrelated code. If you find a bug outside scope, list it at the end instead of fixing it.
8. Work in small steps: plan first (short bullet list), then implement, then test.

When done, reply with: files changed, tests added, results of the 3 checks, anything left undone or risky.
```

---

# PHASE 0: Foundation (do these first)

## P01. Quick fixes that make the app feel finished

```
Fix these known defects. Keep changes minimal.

1. Fit-to-width: app/editor/page.tsx handleFitToWidth hardcodes zoom = 1.0 and EditorCanvasArea ignores the fitToWidth prop. Implement real Fit Width and Fit Page using a ResizeObserver on the canvas container. Account for rotation (90/270 swaps width/height) and padding. Avoid a resize feedback loop with scrollbars (scrollbar-gutter: stable or debounce). Add a "Page [input] of N" jump box (validate 0, > numPages, NaN). Add Fit Width / Fit Page buttons in toolbar.tsx.
2. Shortcuts advertised in tooltips but not implemented: V = Select, H = Pan, T = Text, D = Draw, + / = = Zoom In, - = Zoom Out, 0 = Reset zoom, ? = open a Keyboard Shortcuts dialog. Ignore the keys while typing in input/textarea/select/contentEditable and when Ctrl/Cmd/Alt is held.
3. Hand tool: implement real drag-to-pan (scrollLeft/scrollTop on pointermove). Use touch-action correctly so mobile page scroll is not blocked.
4. Dialog (components/ui/dialog.tsx): add a Tab focus trap and restore focus to the previously focused element on close.
5. Stale copy: app/page.tsx badge "Phase 1 UI Shell & Architecture" and toolbar.tsx text "original PDF text is preserved" are no longer true. Replace with accurate wording.
6. typography-toolbar.tsx accepts .woff but @pdf-lib/fontkit cannot embed it. Restrict accept to .ttf,.otf and validate SFNT magic bytes (0x00010000 / "OTTO" / "true") inside registerCustomFont with a clear error message.

Tests: canvas-area fit calculation (612pt page in 1288px container at 0 and 90 degrees), page-jump validation, shortcut handler ignoring inputs, dialog focus trap and restore, registerCustomFont rejecting WOFF bytes.
Done when: all six behave correctly in the browser and the 3 checks pass.
```

## P02. Test safety net (before adding big features)

```
Add tests for the untested core of the app. Do not change production behavior unless a test exposes a real bug (report it, then fix minimally).

1. app/editor/page.tsx: Undo/Redo across page ops, annotations, textEdits, imageEdits; keyboard shortcuts; unsaved-changes confirmation; export flow (mock exportModifiedPDF).
2. components/editor/canvas-area.tsx, sidebar.tsx (including drag reorder), top-bar.tsx.
3. lib/pdf/render-pdf.ts: render cancellation of superseded renders, renderPageThumbnail canvas cleanup.
4. lib/utils.ts formatBytes.
5. Create tests/corpus/README.md and a corpus runner test (tests/corpus.test.ts) that loops over every PDF in tests/corpus/*.pdf (skip gracefully if the folder is empty) and asserts for each: loads in pdfjs, analyzePageContent does not throw, text extraction does not throw, and a no-op export reopens cleanly. I will add real PDFs (Word, LibreOffice, Chrome print, macOS Quartz, scanned, forms, encrypted, corrupt) myself.

Done when: coverage now includes the files above and the 3 checks pass. List any bugs the new tests uncovered.
```

## P03. Performance: stop re-parsing the whole PDF on every edit

```
Problem: EditorCanvasArea calls buildSinglePagePreviewPdf(rawBytes, ...) on every textEdits/imageEdits change, which re-runs PDFDocument.load on the whole file (canvas-area.tsx ~249-290). Also EditorSidebar renders all thumbnails eagerly, pdf-lib work runs on the main thread, and file-validation.ts hard-rejects above 50 MB / 500 pages.

Do, in this order, committing after each step:
1. Cache the parsed source PDFDocument (or the minimum needed) so previews reuse it instead of reloading. Invalidate only when rawBytes changes.
2. Debounce preview rebuilds while dragging/typing; always use the latest edit state; cancel stale builds.
3. Sidebar thumbnails: IntersectionObserver (rootMargin 200px), render only visible +/- 5, evict far thumbnails above 100 pages.
4. Move pdf-lib heavy work (analyzePageContent, buildSinglePagePreviewPdf, exportModifiedPDF, merge) into a Web Worker with a small RPC client, progress callbacks, and automatic fallback to main thread if the worker fails. Never let a transferred buffer neuter the caller's rawBytes (copy or slice when needed).
5. Validation: soft warning at 50 MB / 300 pages, hard limit at 150 MB / 1000 pages, with a warning banner instead of a block between them.
6. Undo history: store image data URLs in a deduplicated asset table (id -> data URL) so snapshots hold ids, not copies.

Tests: worker client fallback and non-neutering of rawBytes, thumbnail deferral, preview cache invalidation, history dedupe.
Done when: dragging a text block on a large synthetic PDF no longer re-parses the file each tick (add a test or log counter proving PDFDocument.load is not called per edit) and the 3 checks pass.
```

---

# PHASE 1: Basic features

## P04. Text search (Ctrl+F)

```
Add document-wide text search to /editor.

- lib/pdf/search.ts: searchDocumentText(pdfDocProxy, query, textEdits, { caseSensitive, wholeWord, signal }) returning per-page matches with PDF-space rectangles. Reuse extractPageText caching/clustering. Matches must reflect textEdits (deleted/replaced text), and handle matches spanning multiple text items on a line. Process lazily, yield every ~10 pages, abort on query change.
- components/editor/search-bar.tsx: floating bar, Ctrl/Cmd+F opens, input, Case/Whole-word toggles, "Match X of Y", Next/Prev (Enter / Shift+Enter), Esc closes. Next/Prev navigates across pages.
- components/editor/search-highlight-layer.tsx inside EditorCanvasArea: yellow for all matches on the current page, orange for the active match, correct at any zoom and rotation (use pdfRectToScreenRect).
- Add a search icon to EditorTopBar.

Edge cases: empty query, regex special chars (treat as literal), 300-page PDF must not freeze the UI, rotated pages.
Tests: searchDocumentText on multi-page, multi-item lines, and edited text; SearchBar next/prev navigation.
```

## P05. Outline / bookmarks sidebar

```
Add a Bookmarks tab to EditorSidebar.

- lib/pdf/outline.ts: extractPdfOutline(pdfDocProxy) using getOutline(), getDestination(), getPageIndex(). Return a tree with resolved page index. Cap depth at 12 and guard against cycles. Mark external URL bookmarks safely (never auto-navigate; only allow http/https/mailto).
- components/editor/outline-tree.tsx: collapsible recursive tree, keyboard accessible (arrows, Enter).
- sidebar.tsx: two tabs, Thumbnails | Bookmarks, switching must not discard cached thumbnails. Empty state message when no outline.
- Navigation must map the destination to the CURRENT page order (pages may be reordered/deleted): find the entry in the pages array by original page index; if the page was deleted, show the bookmark disabled.

Tests: extractPdfOutline on a pdf-lib generated document with nested outlines; navigation after reorderPages; deleted target page.
```

## P06. Text selection and copy on the canvas

```
Users currently cannot drag-select words or Ctrl+C. TextLayer sets select-none and selects whole lines for editing.

- Add components/editor/selectable-text-overlay.tsx: transparent, absolutely positioned text spans built from pdfjs TextLayer (or aligned spans from extractPageText), aligned via viewport.transform so they stay correct at any zoom and 0/90/180/270 rotation.
- Active in a new "Copy text" mode (or Hand mode). Do NOT interfere with TextLayer editing clicks in Select mode.
- Native window.getSelection + Ctrl+C works, plus a small floating "Copy" button when a selection exists. Fallback to a textarea + execCommand when navigator.clipboard is unavailable.
- Add a "Copy line text" button in TextPropertiesPanel.

Tests: spans render at 150% zoom and 90 degrees; clipboard button with mocked navigator.clipboard.
```

## P07. Export dialog with Save As

```
Replace hardcoded download names with a real Save As flow.

- components/editor/export-dialog.tsx: filename input (sanitize forbidden characters, auto-append .pdf, reject empty), summary (page count, pending edits), and use window.showSaveFilePicker when available with fallback to the existing downloadPdfBytes. User cancelling (AbortError) must not show an error.
- Wire into handleExportPDF in app/editor/page.tsx. Add the same inline filename input to /tools/merge, /tools/split, /tools/images-to-pdf.
- Leave a clearly marked extension point (options object) for later export options (compression preset, linearize, PDF/A, encryption) but do not implement them now.

Tests: filename sanitization, AbortError handling, SSR guard for window.
```

## P08. Print

```
Add printing.

- lib/pdf/print-pdf.ts: printPdfBytes(bytes). Build a Blob URL, load it into a hidden iframe, call contentWindow.print() on load, then clean up and revoke the URL. If iframe printing is unsupported (some mobile browsers), fall back to opening the blob in a new tab.
- Print button (aria-label "Print PDF") in EditorTopBar and Ctrl/Cmd+P handler (preventDefault only when a document is open). Print the CURRENT edited version (use exportModifiedPDF if there are edits, otherwise original bytes). Prevent double triggers while exporting.

Tests: Blob/iframe lifecycle with jsdom spies, Ctrl+P handler.
```

## P09. Insert blank page, duplicate page, extract pages inside the editor

```
Page management gaps: no insert blank page, no duplicate, extraction only via /tools/split.

- Extend PDFPageInfo in types/pdf.ts with sourceType ("original" | "blank") and a unique page uid. Annotations/textEdits/imageEdits must key by uid, not by pageIndex alone, so two blank pages never share edits (check how they are keyed today and migrate carefully, with tests).
- lib/pdf/page-operations.ts: insertBlankPage(pages, afterIndex, dims?) (default size = neighbor page size), duplicatePage(pages, index).
- Rendering (canvas-area, sidebar): blank pages render white without calling pdfDocProxy.getPage out of range.
- exportModifiedPDF: create blank pages with addPage([w, h]); duplicates copy the source page plus its edits.
- Sidebar actions: Insert Blank, Duplicate, Extract (selected pages to a new download).
- All through the history snapshot for undo/redo.

Tests: insert/duplicate unit tests, two blank pages with separate annotations, export and reopen validation, undo/redo.
```

## P10. Split every N pages + PDF to images (introduces jszip)

```
You may add exactly one dependency: jszip.

1. lib/pdf/tools.ts: splitPdfIntoChunks(bytes, chunkSize), getPresetPageIndices(totalPages, "even" | "odd"), exportPdfPagesToImages(bytes, { format: "png" | "jpeg", dpi: 72 | 150 | 300, quality, pageIndices, onProgress }). Clean up each canvas (width = height = 0) and pageProxy.cleanup() per page; clamp scale to browser canvas limits and warn.
2. lib/pdf/export-pdf.ts: downloadFilesAsZip(files, zipName). Append files to the zip incrementally and release buffers to limit memory.
3. /tools/split: modes Custom Ranges | Every N Pages | Individual Pages, plus Odd/Even buttons. Multi-output downloads as a zip.
4. New route /tools/pdf-to-images with format/DPI/quality/page-range controls, single image direct download, multi-page zip. Add cards on app/page.tsx and links in Header/Footer.

Edge cases: chunk size <= 0 or > page count, 400-page splits (sequential + progress bar), huge page at 300 DPI.
Tests: chunking [3,3,3,1], odd/even, image dimensions (612x792 at 144 DPI = 1224x1584), valid zip contents.
```

## P11. Theme toggle and mobile polish

```
- Tailwind 4 class-based dark variant in app/globals.css; components/layout/theme-toggle.tsx (system / light / dark) in Header and EditorTopBar. Store only the theme preference (never document data). Avoid a flash on load (small pre-paint script or suppressHydrationWarning).
- Mobile: make sure the bottom property panels (TextPropertiesPanel, ImagePropertiesPanel) don't cover the canvas on 360px screens (cap height, compact inputs). Overlay drag handles use touch-action: none only while dragging.
Tests: theme toggle persistence and class application.
```

---

# PHASE 2: Intermediate features

## P12. Text box overlays (wrap, fonts, styling)

```
Improve TextAnnotation (corner resize handles already exist in AnnotationLayer).

- types/pdf.ts: add isBold, isItalic, customFontId, align; make fontFamily a string.
- annotation-layer.tsx: add optional horizontal edge resize handles alongside existing corner handles (width controls wrapping), and add floating controls for font family/custom font, size, free color (hex input), bold/italic, alignment.
- export-pdf.ts case "text": embed via embedFontForStyle (font-manager.ts); greedy word wrap inside annot.width using font.widthOfTextAtSize; hard-wrap very long words; auto-switch to LiberationSans when validateTextWithFontStyle says characters aren't WinAnsi.
Tests: word wrapping, Unicode export, resize changes annot.width and wrapped export output.
```

## P13. Image overlays: rotate

```
ImageAnnotation can already move and resize via shared computeResizedScreenRect and corner handles (Shift toggles aspect lock), but cannot rotate.

- AnnotationLayer: add rotate 90° button plus free rotation input and rotated screen preview for ImageAnnotation.
- export-pdf.ts case "image": pass rotate: degrees(...) and compensate x/y because pdf-lib rotates around the bottom-left corner; the visual center must stay fixed. Reuse embedImageDataUrl from image-mutator.ts so PNG/JPG embedding is not duplicated.
Tests: rotation compensation math at 0/90/180/270 and arbitrary angles, image rotate UI test.
```

## P14. Annotation suite

```
Add: underline, strikethrough, sticky note, rectangle, ellipse, line, arrow, stamp (APPROVED / CONFIDENTIAL / DRAFT / custom text).

- types/pdf.ts: extend the annotation union.
- toolbar.tsx: grouped dropdowns (Markup, Shapes, Note, Stamp) with property strips (color, stroke width, fill, stamp preset).
- annotation-layer.tsx: create, select, move, resize, delete each type; sticky note has an editable popup text.
- export-pdf.ts: write exact PDF geometry (drawLine + arrowhead trigonometry, drawRectangle, drawEllipse, stamp as bordered text). Sticky notes: write a real /Annot /Subtype /Text with /Contents.
- Underline/strikethrough/highlight should snap to selected text when P06 is available; otherwise rectangle-drag is fine.
Edge cases: all four page rotations (use screenToPdfCoordinates for each vertex independently), translucent highlights must not hide text.
Tests: geometry across 4 rotations, export every type and reopen via pdfjs getAnnotations / operators.
```

## P15. Form filling and flatten

```
Add AcroForm support.

- lib/pdf/forms.ts: extractFormFields(rawBytes) using pdf-lib getForm() plus widget rects (pdfjs getAnnotations for geometry), and applyFormFieldValues(pdfDoc, values, { flatten }) with setText, check/uncheck, select, updateFieldAppearances.
- components/editor/form-layer.tsx: positioned HTML inputs (text, checkbox, radio, select) over the page via pdfRectToScreenRect, correct on rotated pages.
- State: formValues and flattenForms in editor state and EditorHistorySnapshot.
- exportModifiedPDF fills and optionally flattens. Banner: "Form fields detected" with a Flatten on export toggle.
Edge cases: XFA forms (detect, show read-only notice, never crash), radio groups sharing one field name, checkbox appearance streams.
Tests: synthetic AcroForm with text/checkbox/radio/dropdown; fill, export flattened and unflattened, reload and verify.
```

## P16. Visual signature (draw, type, upload)

```
- components/editor/signature-modal.tsx (Dialog, 3 tabs): Draw (smooth pointer canvas, devicePixelRatio aware), Type (several script/serif styles rendered to a transparent PNG; bundle one open-license script font in public/fonts if needed and tell me which), Upload (optional white-background removal with a luminance threshold).
- Session-only saved signatures in editor state (do NOT persist to storage).
- "Sign" toolbar button: choose a saved signature, click the page to place, then resize using the P13 overlay behavior.
- Output is an ImageAnnotation with transparent PNG.
Tests: each tab produces a valid transparent data URL; placement then export.
```

## P17. Metadata editor

```
- lib/pdf/metadata.ts: readPdfMetadata(bytes), applyPdfMetadata(pdfDoc, meta) using pdf-lib getters/setters (title, author, subject, keywords, creator, producer, dates).
- documentInfo state + history snapshot; applied in exportModifiedPDF.
- components/editor/document-properties-dialog.tsx opened from EditorTopBar, with a "Strip identifying metadata" button that also removes the catalog /Metadata XMP stream so Info and XMP cannot disagree.
Tests: edit, export, reload with pdf-lib and pdfjs getMetadata; strip removes XMP.
```

## P18. Compression and optimization

```
- lib/pdf/compress-pdf.ts: compressPdfBytes(bytes, preset, onProgress). Presets: Low (300 DPI / q90), Balanced (150 / q75), Max (96 / q60). Find /Subtype /Image XObjects, compute effective DPI, downsample via canvas and re-embed as JPEG only when that makes it smaller. Save with useObjectStreams: true. Never keep a result larger than the input.
- Skip or preserve images with /SMask (transparency) and bilevel/CCITT scans; report how many images were skipped and why.
- New /tools/compress route with preset selector, before/after size, and plug the preset into the ExportDialog extension point from P07. Card on landing page and links in Header/Footer.
- Use the Worker infrastructure from P03.
Tests: a PDF with a 2000x2000 image shrinks and still opens in pdfjs; SMask image keeps transparency.
```

## P19. Password: unlock on open, protect on export (introduces qpdf-wasm)

```
You may add qpdf-wasm (Apache-2.0). Load it ONLY through dynamic import() when needed, and serve the .wasm from public/. Tell me the final bundle cost.

- lib/pdf/security.ts: decryptPdfWithPassword(bytes, password), encryptPdfWithPassword(bytes, { userPassword, ownerPassword, permissions }) (AES-256, permission flags: print, copy, modify, annotate).
- load-pdf.ts / editor page: catch PasswordException, show a Password dialog, retry on IncorrectPassword, decrypt to plain bytes so pdf-lib can edit. Same flow in merge/split tools.
- Protect: add to ExportDialog (and /tools/protect): set passwords and permissions.
- The decrypted bytes live only in memory.
Edge cases: wrong-password retry loop, WASM load failure (clear error), memory use on mobile.
Tests: encrypted fixture with correct and wrong password; re-encrypt and verify it requires a password.
```

## P20. Repair and linearize (reuses qpdf-wasm from P19)

```
- lib/pdf/optimize-wasm.ts: repairPdfBytes(bytes) and linearizePdfBytes(bytes) using the existing lazy qpdf-wasm loader.
- On InvalidPDFException in the editor, merge, and split, show an "Attempt automatic repair" button (only when the first 1024 bytes contain %PDF- or the file contains obj/endobj tokens). Add /tools/repair.
- "Optimize for fast web view" checkbox in ExportDialog and /tools/compress.
Tests: corrupt xref offsets in a valid PDF then repair then load; linearized output has /Linearized within the first 512 bytes and reopens in pdfjs.
```

## P21. Opt-in draft recovery

```
Privacy is a selling point, so this must be OFF by default.

- lib/storage/draft-recovery.ts using raw IndexedDB (no new dependency): store fileName, rawBytes, pages, annotations, textEdits, imageEdits, savedAt. Keep only one draft. Handle QuotaExceededError and private-mode unavailability silently.
- Toggle in EditorTopBar: "Local draft recovery: Off/On". When on, autosave (debounced). On /editor mount, if a draft exists, show a banner with Restore or Discard and wipe.
- Wipe on Close Document and Discard.
- Update app/privacy/page.tsx wording to describe this opt-in feature honestly.
Tests: mocked IndexedDB save/restore fidelity, quota error, deletion on close.
```

## P22. (Optional) Export to Word, text and images only

```
Scope this narrowly and say so in the UI: "Best-effort layout reconstruction".

You may add the docx package. Only DOCX, no Excel/PowerPoint.
- lib/pdf/export-office.ts: exportPdfToDocx(bytes): group extractPageText blocks into paragraphs by vertical spacing and reading order, embed images from extractImagesFromPdfBytes, one section per page.
- Detect scanned PDFs (zero text blocks) and tell the user to OCR first instead of producing a blank document.
- Entry point in ExportDialog or /tools/pdf-to-word.
Tests: multi-line + image PDF produces a zip with word/document.xml containing the text and a media file.
```

---

# PHASE 3: Advanced features

## P23. Document font audit

```
- encoding.ts: auditDocumentFonts(rawBytes) aggregating unique fonts across ALL pages: embedded vs not, subset vs full, Type3, missing ToUnicode.
- "Document Fonts" popover from EditorTopBar listing them with warnings, plus a manager for uploaded custom fonts (rename, remove; add removeCustomFont in font-manager.ts).
- Preload LiberationSans metadata on editor mount so validateTextWithFontStyle never passes falsely before the async load.
- Variable fonts (fvar): reject cleanly in registerCustomFont.
Tests: audit on mixed embedded/subset/Type3 fixtures; invalid font rejection.
```

## P24. Real redaction (security critical)

```
A redaction that leaves text in the file is worse than no redaction. Be paranoid.

- lib/pdf/redaction.ts, driven by a list of PDF-space rects:
  1. Text: find glyphs inside the rect, split Tj/TJ strings, rewrite the untouched prefix and suffix (reposition the suffix using computeTextAdvanceWidth), leaving ZERO redacted characters in the stream.
  2. Images: decode the intersecting image to canvas, paint black over the mapped pixels, re-encode, replace the XObject.
  3. Vector paths in the rect: remove or clip them; clearly warn about shadings/patterns you cannot handle.
  4. Scrub: /Info, catalog /Metadata, /PieceInfo, annotations and form values inside the rect, invisible (3 Tr) text in the rect.
  5. Draw visible black boxes.
- Form XObjects shared by other pages: use PageStreamSession cloning so only the intended page changes (or redact globally for search-and-redact).
- UI: Redact tool with red dashed "marked" boxes, a search-and-redact option, then an "Apply permanently" confirmation dialog explaining it is irreversible.
- After applying, undo must not restore the original bytes into the exported file.
Tests (adversarial): redact the middle of "Secret SSN 123-45-6789 is confidential" and assert the string and its hex/Latin-1 encodings do not appear in the decompressed streams of the output, metadata is cleared, a shared Form XObject on another page is untouched.
```

## P25. Watermark, headers/footers, page numbers, Bates

```
- lib/pdf/stamping.ts: applyWatermark (text or image, rotation, opacity, size, position, page range) and applyHeadersFootersAndBates with tokens {page}, {total}, {date}, {bates:PREFIX:6:start}.
- Respect page rotation and CropBox origin so "top" and "bottom" are the VISUAL top/bottom.
- Dialog in /editor with live miniature preview, page range via parsePageRanges. Apply through the export pipeline and undoable state.
- Use embedFontForStyle for Unicode.
Tests: rotated diagonal watermark plus {page}/{total} plus 6-digit Bates on mixed 0/90 degree pages; reopen and extract the strings.
```

## P26. Hyperlinks

```
- lib/pdf/links.ts: extractPageLinks(pageProxy) and writeLinksToPage(pdfDoc, page, links). sanitizeLinkUrl allows ONLY http:, https:, mailto:; reject javascript:, data:, vbscript:, file:.
- components/editor/link-layer.tsx: existing links are clickable in read mode (external opens with noopener,noreferrer); a Link tool creates/edits/deletes rectangles with External URL or Internal Page choice.
- Internal links must map to the CURRENT page order on export.
- linkEdits in the history snapshot and exportModifiedPDF.
Tests: sanitizeLinkUrl cases, create URI and internal links, export, verify with pdfjs getAnnotations, internal link after reorder.
```

## P27. Attachments

```
- lib/pdf/attachments.ts: extractEmbeddedAttachments(bytes) (walk the /EmbeddedFiles name tree RECURSIVELY including /Kids, plus FileAttachment annotations; reuse decodePdfStreamBytes) and applyAttachmentEdits(pdfDoc, additions, deletions) using pdfDoc.attach.
- Attachments tab in EditorSidebar: list name/size/type, download, add, delete. Sanitize filenames and show a warning before downloading executable-type extensions.
- attachmentEdits in history and export.
Tests: attach then extract round trip, nested name tree, delete and verify on reopen.
```

## P28. Crop, resize, N-up, booklet

```
- lib/pdf/layout-tools.ts: applyPageCrop, resizePagesWithScale (e.g. Letter to A4), imposeNUpPdf (2/4/6/9 per sheet), imposeBookletPdf (pad with blanks to a multiple of 4, correct saddle-stitch order).
- Crop tool in the editor: drag a rectangle, numeric margin inputs, apply to current or all pages. Convert coordinates with screenRectToPdfRect and handle rotation. After cropping, TextLayer/ImageLayer must use the new CropBox offset.
- /tools/impose for resize, N-up and booklet.
Tests: CropBox applied and reopened dimensions, 4-page N-up gives 1 page, 5-page booklet order.
```

## P29. Form creation (builds on P15)

```
- FormFieldDraft state and form-builder-layer.tsx: place and resize text field, checkbox, radio group, dropdown.
- form-field-properties-panel.tsx: name (block duplicate names unless intentionally grouped), tooltip, required, read-only, multiline, font size, options.
- Export through pdfDoc.getForm().create* in export-pdf.ts. Do NOT add or execute JavaScript actions.
Tests: author fields, export, reload and assert names, options and rects.
```

## P30. Compare two PDFs

```
- lib/pdf/compare-pdfs.ts: text diff (word-level LCS, write it yourself, no dependency) and visual diff (render both pages at the same DPI, compare ImageData, produce a highlighted overlay and bounding boxes).
- /tools/compare: two uploads, side-by-side synchronized scroll, Text | Visual tabs, next/previous change. Compute lazily page by page.
- Handle different page counts and sizes (scale to match).
Tests: one changed word and one moved image are detected.
```

## P31. Batch processing

```
(Needs jszip from P10 and the operations from P17/P18/P20/P25 that exist by now.)
- lib/pdf/batch-runner.ts: runBatchPipeline(files, operationFn, { onFileProgress, signal }). Strictly sequential (concurrency 1), release buffers after each file, one failure never aborts the rest.
- /tools/batch: queue table with per-file status (Pending/Running/Done/Error), operation selector limited to features that actually exist, Cancel, Download All as zip.
Tests: 3 valid + 1 corrupt file gives 3 successes, 1 recorded error, zip contains 3 valid PDFs.
```

## P32. OCR (introduces tesseract.js)

```
You may add tesseract.js. Keep it local-first: bundle the worker, core and the English traineddata under public/ so no network request is needed. For any other language, ask the user for consent before downloading, and say so in the UI.

- lib/pdf/ocr.ts: isPageLikelyScanned (under 10 characters and an image covering at least 60% of the page), runOcrOnPage(pageProxy, lang, onProgress): render at 200-300 DPI grayscale, run Tesseract, map word boxes to PDF coordinates, write invisible text (3 Tr) over the image using LiberationSans.
- components/editor/ocr-dialog.tsx and a banner on scanned pages: "Scanned page detected. Run local OCR".
- One page at a time, cancel terminates the worker, deskew using Tesseract orientation info.
Tests: with mocked Tesseract output, the exported page contains 3 Tr text at the right coordinates and extractPageText finds it.
```

## P33. Paragraph reflow editing

```
Hardest feature. Work incrementally and keep the existing single-line editing intact as the default.

- lib/pdf/paragraph-grouping.ts: group vertically adjacent PDFTextBlock lines with the same font size, consistent line height (about 1.05x to 1.5x), and the same alignment/margins. NEVER merge across columns (require strong X-overlap).
- lib/pdf/reflow-engine.ts: reflowParagraphLines(text, maxWidth, measureFn) with greedy wrapping using real font metrics.
- text-mutator.ts: write the multi-line replacement as Td/Tm lines; warn when the reflowed paragraph would collide with content below.
- TextPropertiesPanel: "Edit line" vs "Edit paragraph (reflow)". Add LiberationSerif and LiberationMono (OFL) to public/fonts and the font catalog for better fallback.
- RTL/ligatures: out of scope for this prompt, list them as follow-ups.
Tests: two-column page is not merged, 3-line reflow rewrites the stream correctly, no overlap with sibling blocks.
```

## P34. Security headers and PWA/offline

```
1. next.config.ts headers: Content-Security-Policy (default-src 'self'; script-src 'self' 'wasm-unsafe-eval' plus whatever Next.js needs, verify the app still works; worker-src 'self' blob:; img-src 'self' blob: data:; connect-src 'self'), X-Content-Type-Options: nosniff, Referrer-Policy: no-referrer, Permissions-Policy, frame-ancestors 'none'. Test in dev and production build and fix anything the CSP breaks.
2. PWA: app/manifest.ts (standalone, icons, file_handlers for application/pdf), a small service worker (public/sw.js, production only, versioned cache) that precaches routes, /pdf.worker.min.mjs, fonts, qpdf/tesseract assets if present, and NEVER caches user documents. Handle window.launchQueue on /editor. Offline badge.
3. Also lazy-load pdfjs-dist and pdf-lib with dynamic import() so the landing page stays light.
Tests: manifest shape, launchQueue handler.
```

## P35. Cryptographic signatures (large, do late)

```
You may add pkijs and asn1js. No network: RFC 3161 timestamping must be an explicit opt-in with a user-supplied TSA URL, off by default.

- lib/pdf/digital-signatures.ts: verify existing signatures (/ByteRange, /Contents CMS, SHA-256 over the byte ranges via crypto.subtle, certificate parsing; report valid / tampered / unknown issuer) and sign with a .p12/.pfx (reserve /Contents and /ByteRange, save, compute offsets, splice the CMS hex).
- IMPORTANT: signing must use an incremental update so earlier signatures stay valid.
- Verify banner on open, "Sign with certificate" tab in the signature modal.
Tests: generate a self-signed cert in the test, sign, verify valid, flip one byte, verify it reports tampered.
```

## P36. PDF/A and accessibility tagging (large, do late)

```
Scope: PDF/A-2b best effort, and basic tagging. Be honest in the UI that full ISO validation is not guaranteed.

- lib/pdf/pdfa.ts: embed a minimal sRGB ICC /OutputIntents, XMP with pdfaid part=2 conformance=B, replace ALL Standard 14 font use with embedded fonts (LiberationSans) on export, reject/encrypt-conflict.
- lib/pdf/tagging.ts: /MarkInfo, /Lang, /StructTreeRoot with H1/P/Figure using reading order from extractPageText; Alt-text field in ImagePropertiesPanel.
- Export option in ExportDialog.
Tests: output contains OutputIntents, XMP tags, MarkInfo, StructTreeRoot, and zero non-embedded fonts.
```

## P37. Local AI assistant (optional, last)

```
Only fully local, opt-in. No cloud APIs.

- Gate behind an explicit "Local AI (Beta)" panel: check navigator.gpu, show the model download size and require a click to download. Use @mlc-ai/web-llm or @huggingface/transformers (tell me which you choose and why).
- Run inference in a Web Worker. Feed text from extractPageText in chunks (map-reduce summarization). Actions: Summarize, Ask a question (cite page numbers), Translate page.
- Treat PDF text as untrusted: render output as plain text/markdown, never execute anything.
- Disable gracefully without WebGPU. Cancel terminates the worker.
Tests: mocked worker, chunking, citations, cancellation.
```

---

## Suggested order

P01, P02, P03, then P04 through P11, then P12 through P22, then P23 onward. Skip P22, P35, P36, P37 unless users ask for them.
