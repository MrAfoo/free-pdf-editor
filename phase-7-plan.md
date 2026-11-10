# Phase 7: Full PDF Content Editing — Technical Investigation & Architectural Plan

**Document:** `phase-7-plan.md`  
**Status:** PROPOSED & READY FOR OWNER REVIEW  
**Scope:** Evolution from Visual Overlays into Adobe Acrobat-Style Structural PDF Content Editing  
**Processing Standard:** 100% Client-Side In-Memory (Zero Server Uploads)  

---

## 1. Executive Summary & Problem Formulation

In Phases 1 through 6, our PDF Editor suite established a resilient client-side architecture:
- Page rendering, rotation, thumbnail extraction, and navigation via `pdfjs-dist`.
- Document assembly, page operations (reorder, rotate, delete), utilities (merge, split, images-to-pdf), and visual overlays via `pdf-lib`.
- Comprehensive client-side validation, resource cleanup, and accessibility standards.

### The Problem: Visual Overlays vs. True Content Editing
In Phase 4, text and images were implemented as **visual overlays** rendered onto an interactive canvas layer and appended to the PDF's `/Contents` stream during export.
While overlays satisfy simple annotations, they **do not edit existing PDF content**:
1. Underlying original text remains in the content stream, searchable and visible beneath transparent or moved overlays.
2. Typos in the original PDF cannot be corrected in-place; original letters cannot be erased, replaced, or restyled without covering them up.
3. Existing images embedded in the PDF binary cannot be selected, repositioned, resized, replaced, or deleted.

### The Objective of Phase 7
Transform the editor into a **true PDF content editor** modeled after Adobe Acrobat's editing engine:
- Detect, select, and outline existing text runs and paragraphs directly on the rendered document.
- Edit existing words and characters directly, modifying or replacing the underlying PDF content stream.
- Delete, move, or restyle existing text (font size, color, font family) while maintaining visual layout consistency.
- Inspect, select, move, resize, replace, and delete existing raster images embedded in the PDF XObject dictionaries.
- Maintain our **strict privacy-first guarantee**: all parsing, tokenizing, font embedding, content rewriting, and binary assembly remain 100% inside local browser memory.

---

## 2. Audit of Existing Codebase Architecture

A comprehensive inspection of the actual repository yields the following component architecture:

### 2.1 PDF Loading & Parsing (`lib/pdf/load-pdf.ts`)
- **Engine**: `pdfjs-dist/legacy/build/pdf.mjs` (v5.4.624).
- **Worker**: Initialized from `/pdf.worker.min.mjs` via `pdfjsLib.GlobalWorkerOptions.workerSrc`.
- **Loading Pipeline**: Converts `File | ArrayBuffer | Uint8Array` into `pdfDocProxy` with validation (`validatePdfFile`, `validatePageCount`).
- **Resource Management**: Provides an explicit `destroy()` hook and tracks proxies with React refs for leak-free disposal.
- **Limitation**: Currently only used for visual rendering and page metadata inspection. Does not expose `getTextContent()` or `getOperatorList()` to the editor UI.

### 2.2 Page Rendering Pipeline (`lib/pdf/render-pdf.ts`)
- **Rendering Mechanism**: Paints page viewports to HTML5 `<canvas>` using `pageProxy.render({ canvasContext, viewport })`.
- **High-DPI Support**: Multiplies canvas backing store by `window.devicePixelRatio`.
- **Task Management**: Uses a `WeakMap<HTMLCanvasElement, RenderTask>` to cancel in-flight rendering tasks cleanly when zooming or changing pages.
- **Limitation**: Does not render a `TextLayer` DOM overlay. The canvas is purely graphical pixels; users cannot natively highlight, double-click, or select existing PDF text.

### 2.3 Coordinate Transformations (`lib/pdf/annotations.ts`)
- **System**: Bridges screen CSS pixels (top-left origin, zoom-scaled) with intrinsic PDF point coordinates (72 points/inch, bottom-left origin).
- **Rotation Support**: Fully tested across 0°, 90°, 180°, and 270° clockwise rotations (`screenToPdfCoordinates`, `pdfToScreenCoordinates`, `screenRectToPdfRect`, `pdfRectToScreenRect`).
- **Suitability**: This math is fully compatible with native PDF bounding boxes and can be directly reused for existing content bounding boxes.

### 2.4 Annotation & Overlay System (`components/editor/annotation-layer.tsx`)
- **Architecture**: A pointer-event layer mounted directly over the page canvas.
- **Current Tools**: `select`, `hand`, `text`, `image`, `draw`, `highlight`.
- **Limitation**: Manages a detached `annotations: Annotation[]` array in React state. Does not know about or interact with the underlying PDF elements.

### 2.5 Document Assembly & Export (`lib/pdf/export-pdf.ts`)
- **Engine**: `pdf-lib` (v1.17.1).
- **Export Mechanism**:
  1. Loads original bytes via `PDFDocument.load(originalBytes)`.
  2. Creates `newPdfDoc = await PDFDocument.create()`.
  3. Copies active pages via `newPdfDoc.copyPages(...)`.
  4. Calls `copiedPage.drawText(...)`, `copiedPage.drawImage(...)`, and `copiedPage.drawRectangle(...)`.
- **Limitation**: `copiedPage.drawText()` simply appends new text drawing instructions at the very end of the page's `/Contents` stream. It does not alter or erase existing content streams.

### 2.6 State Management & Workspace (`app/editor/page.tsx`)
- **State Structure**: Manages `document`, `pages`, `selectedPageIndex`, `activeTool`, `zoom`, `undoStack`, `redoStack`, `hasUnsavedChanges`.
- **Undo/Redo**: Deep-snapshots `pages` and `annotations`.
- **Safety**: Unsaved changes confirmation dialogs, `beforeunload` warnings, memory threshold checks.

---

## 3. Deep-Dive: Existing Text Editing Feasibility & Technical Barriers

To build Adobe Acrobat-style text editing, we must address the fundamental nature of PDF text.

### 3.1 How Text is Stored in PDF Files
PDF is not a structured document format like HTML or DOCX; it is a vector display list:
- Text is enclosed in `BT` (Begin Text) and `ET` (End Text) blocks.
- Positions are set via `Tm` (text matrix `[a b c d e f]`) or `Td` (translate).
- Font and size are set via `/FontName size Tf`.
- Text is painted using `Tj` (show string) or `TJ` (show array of strings with glyph positioning numbers):
  ```ps
  BT
  /F1 12 Tf
  72 712 Td
  [(H) -20 (ello) 15 (W) -10 (orld)] TJ
  ET
  ```
- **Word & Line Fragmentation**: PDFs often lack spaces! A space is frequently represented by a large negative kerning number in `TJ` (e.g., `[(Hello) -250 (World)] TJ`), or separate `BT...ET` blocks for each column or word.

### 3.2 Identifying & Selecting Existing Text
1. **Extraction via PDF.js**:
   `pageProxy.getTextContent({ includeMarkedContent: true })` extracts `TextItem` elements:
   - `str`: Text string (e.g., `"Hello World"`).
   - `transform`: Affine matrix `[scaleX, skewY, skewX, scaleY, transX, transY]`.
   - `width`, `height`: Visual dimensions in PDF points.
   - `fontName`: Internal font identifier.
2. **Interactive Selection**:
   By feeding `getTextContent()` into PDF.js's standard `TextLayer` (or our own interactive text node overlay), we can render invisible, perfectly positioned DOM text nodes over the canvas.
   This enables:
   - Native browser cursor selection, double-click word selection, triple-click line selection.
   - Exact bounding-box calculation for every text block.

### 3.3 Modifying Existing Text in the Binary
To truly edit text (and not just cover it up), the original text drawing instructions in the PDF's `/Contents` stream must be modified.

There are two viable architectural patterns:

#### Architecture A: Content Stream Parsing & Surgical Rewriting (Recommended)
1. **Decompress**: In `pdf-lib`, page contents are stored in `page.node.Contents()`. We decompress the Flate stream into raw ASCII/binary PDF operators.
2. **Tokenize**: Parse the stream into an AST of operators (`BT`, `ET`, `Tf`, `Tm`, `Td`, `Tj`, `TJ`, `q`, `Q`, `cm`, `Do`).
3. **Map**: Correlate each extracted text block from `getTextContent()` with its exact byte offset/operator index in the content stream.
4. **Mutate**:
   - **Delete**: Remove the target `Tj` or `TJ` operator (or replace with whitespace `( ) Tj` to avoid shifting subsequent layout).
   - **Edit Text**: Replace the operator's string with the new text, re-encoded for the target font.
   - **Move Text**: Adjust the preceding `Tm` or `Td` coordinate values.
   - **Restyle (Font/Color)**: Inject a preceding `rg` (fill color) and update `Tf` (font reference and size).
5. **Recompress & Save**: Repack the content stream with Flate compression into the page's `/Contents`.

#### Architecture B: Vector Redaction Knockout + Synchronized In-Place Replacement (Hybrid Fallback)
For documents where content streams are deeply nested in compressed Form XObjects or complex type3 patterns:
1. Identify the exact bounding box of the text to be replaced.
2. Inject a background-matching vector knockout path directly in the content stream (erasing the visual glyphs permanently from the page rendering).
3. Strip or redact the text from the searchable text index.
4. Draw the replacement text in the content stream at the exact coordinates using the desired font.

### 3.4 The Subset Font Problem & Font Substitution
The greatest technical barrier in PDF text editing is **font subsetting**:
- Most PDFs embed only the glyphs used in the original document (e.g., font `BAAAAA+Calibri` may contain only the letters `A, B, C, D, E`).
- If the user types the letter `"Z"`, the embedded subset font has **no glyph outline and no character code for `"Z"`**. Attempting to render `"Z"` with that font yields a missing glyph box or corrupts the PDF.
- Furthermore, subset fonts frequently use custom `/ToUnicode` CMaps where character code `\x01` represents `"H"`, `\x02` represents `"e"`, etc.

#### Solution Strategy:
1. **Font Matching**: Detect the original font family (e.g. `Calibri`, `Helvetica`, `Times New Roman`, `Arial`).
2. **Fallback Embedding**: When modifying text, our engine will embed a standard, full-coverage replacement font:
   - For standard fonts: `pdf-lib`'s built-in `StandardFonts` (Helvetica, TimesRoman, Courier).
   - For custom typography: Embed full TrueType/OpenType fonts (`.ttf` / `.otf`) using `@pdf-lib/fontkit`.
3. **Typography Controls**: Provide the user with explicit controls to select Font Family, Font Size, Line Height, and Color when editing an existing block.

---

## 4. Deep-Dive: Existing Image Editing Feasibility & Technical Barriers

### 4.1 How Images are Stored in PDF Files
Raster images are stored as **XObjects** of subtype `/Image` inside the page's `/Resources << /XObject << /Im0 12 0 R >> >>` dictionary.
In the page's `/Contents` stream, an image is painted using:
```ps
q                          % Save graphics state
200 0 0 150 100 450 cm     % Set transformation matrix: width=200, height=150, x=100, y=450
/Im0 Do                    % Paint image XObject /Im0
Q                          % Restore graphics state
```

### 4.2 Detecting & Selecting Existing Images
1. **Operator Inspection via PDF.js**:
   Using `pageProxy.getOperatorList()`, we scan for `pdfjsLib.OPS.paintImageXObject` (or `paintInlineImageXObject`).
2. **Coordinate & Bounds Recovery**:
   By tracking the graphics state stack (`save`, `restore`, `transform`), we extract the current transformation matrix `cm` active when `/Im0 Do` was called.
   - `x = cm[4]`, `y = cm[5]`.
   - `width = Math.hypot(cm[0], cm[1])`.
   - `height = Math.hypot(cm[2], cm[3])`.
   - `rotation = Math.atan2(cm[1], cm[0])`.
3. **Data Extraction**:
   Extract image bytes/dimensions via `pageProxy.objs.get(imgName)` or by querying the `/XObject` dictionary in `pdf-lib`.
4. **Interactive Bounding Box**:
   Render a selectable, draggable, resizable bounding frame over the image with resize handles.

### 4.3 Image Operations in the Binary
1. **Move & Resize**:
   - Locate the `cm` operator immediately preceding the target `/ImX Do` in the content stream.
   - Update the matrix values `[newWidth, 0, 0, newHeight, newX, newY]`.
   - **Zero quality loss**: Does not re-encode or compress the original raster pixels.
2. **Replace Image**:
   - User uploads a new JPG/PNG.
   - Embed the new image into `newPdfDoc` via `embedJpg` or `embedPng`.
   - In the page's `/Resources /XObject` dictionary, point the `/ImX` key to the newly embedded image object, or update the content stream to invoke the new XObject name.
3. **Delete Image**:
   - Remove the `/ImX Do` invocation (and its surrounding `q ... cm ... Q`) from the content stream.
   - Optionally purge the unreferenced XObject from `/Resources` to reduce file size.

---

## 5. Library Evaluation & Compatibility Matrix

| Library | Status | Capability | Limitations | Bundle Impact | License | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`pdfjs-dist` (v5.4.624)** | Installed | Text extraction (`getTextContent`), operator list (`getOperatorList`), canvas rendering, TextLayer generation. | Read-only; cannot modify or write PDF binaries. | Already bundled | Apache-2.0 | **Retain as Core Reader/Inspector** |
| **`pdf-lib` (v1.17.1)** | Installed | Low-level PDF object graph, `/Contents` stream access, page management, XObject manipulation, font embedding. | No built-in content stream operator tokenizer; lacks font subset modification. | Already bundled | MIT | **Retain as Core Writer/Mutator** |
| **`@pdf-lib/fontkit`** | Not installed | Enables `pdf-lib` to embed custom TrueType (`.ttf`), OpenType (`.otf`), and WOFF fonts for full character sets. | ~450 KB gzipped. Node buffer polyfills required in browser. | Moderate (~450 KB) | Apache-2.0 | **Recommended for Subphase 7.3** |
| **Custom In-House Stream Tokenizer** | Proposed | Lightweight (~350 lines), zero-dependency parser to tokenize and rewrite PDF content streams (`BT..ET`, `cm`, `Do`). | Custom maintenance. | Minimal (< 15 KB) | MIT (Internal) | **Recommended over external bloated parsers** |
| **`MuPDF.js` (WASM)** | Rejected | Full Acrobat-level C-based PDF editing engine. | **AGPL-3.0** (or costly commercial license); huge binary size (>15 MB WASM download). | Unacceptable (>15 MB) | AGPL-3.0 | **REJECTED (License & size)** |
| **`Tesseract.js` (v5)** | Candidate | In-browser OCR to convert scanned image-only PDFs into selectable/editable text. | ~2.5 MB worker + 15–20 MB language traineddata download; CPU-intensive. | Heavy (must be lazy-loaded) | Apache-2.0 | **Defer to Optional Subphase 7.5** |

---

## 6. PDF Editing Modes & Behavioral Matrix

To ensure stability and honest expectations, the editor will classify documents into distinct operational modes:

```mermaid
flowchart TD
    A["Load PDF Document"] --> B{"Contains Vector Text?"}
    B -- Yes --> C{"Embedded Fonts Subsetted?"}
    C -- "Standard / Full Font" --> D["Mode 1: Direct Content Editing"]
    C -- "Subsetted Font (Missing Glyphs)" --> E["Mode 2: Font Substitution Editing"]
    B -- No (Raster Scanned) --> F["Mode 3: Scanned PDF (OCR Layer)"]
    D --> G["Surgical Content Stream Rewrite"]
    E --> H["Matched Font Embedding + Content Rewrite"]
    F --> I["OCR Extraction & Searchable Overlay"]
    A --> J{"Complex XObjects / Flattened"}
    J -- "Unsupported Construct" --> K["Mode 4: Safe Vector Redaction & In-Place Replacement"]
```

### Mode 1: Direct Content Editing (Selectable Text, Standard Fonts)
- **Applicability**: Documents created with standard fonts (Helvetica, Arial, Times, Courier) or uncompressed text streams.
- **Behavior**: Clicking existing text opens an inline typography editor. Characters are updated directly in the content stream.

### Mode 2: Font Substitution Editing (Subsetted Embedded Fonts)
- **Applicability**: Documents with subsetted fonts (e.g. `ABCDE+Calibri`).
- **Behavior**: The editor detects missing glyphs, alerts the user, and matches the typography with an embedded high-fidelity system font (Helvetica, Roboto, or user-selected TTF).

### Mode 3: Scanned PDF / Image-Only Documents
- **Applicability**: Scanned documents with no text layer.
- **Behavior**: The editor displays a "Scanned Document Detected" badge and offers an explicit "Run Client-Side OCR" button. OCR generates a searchable, selectable text layer.

### Mode 4: Complex Content / Flattened Fallback
- **Applicability**: Complex clipping paths, Type3 bitmap fonts, or deeply nested transparency groups.
- **Behavior**: Falls back cleanly to vector knockout redaction and in-place overlay replacement, ensuring the user can always edit visual content without corrupting binary structures.

---

## 7. Phase 7 Subphase Implementation Roadmap

To maintain stability and enable rigorous verification, Phase 7 is divided into five incremental subphases:

```mermaid
flowchart LR
    P71["Phase 7.1: Text Detection & Interactive Text Layer"] --> P72["Phase 7.2: Content Stream Parsing & Text Editing"]
    P72 --> P73["Phase 7.3: Font Substitution & Typography Controls"]
    P73 --> P74["Phase 7.4: Existing Image Selection & Manipulation"]
    P74 --> P75["Phase 7.5: Scanned PDF Detection & Client-Side OCR"]
```

---

### Subphase 7.1: Text Detection & Interactive Text Layer

#### Objective
Enable the user to hover over, click, and select any existing piece of text on any PDF page with exact visual alignment.

#### Features
1. PDF.js text content extraction (`getTextContent`) integrated into the rendering pipeline.
2. High-precision `TextLayer` DOM overlay positioned over the canvas, synchronized with zoom and rotation.
3. Bounding-box hover highlight indicating editable text blocks.
4. Click-to-select text block with visual selection border and dimensions readout.

#### Files Created / Modified
- `lib/pdf/text-extraction.ts` (New): Utility to extract text items, calculate bounding boxes, and cluster glyphs into lines and paragraphs.
- `components/editor/text-layer.tsx` (New): Interactive HTML DOM text layer synchronized with canvas coordinates.
- `components/editor/canvas-area.tsx` (Modified): Mount the interactive `TextLayer` over the canvas.
- `types/pdf.ts` (Modified): Define `PDFTextBlock`, `PDFTextItem`, and text selection types.

#### Acceptance Criteria
- Hovering over existing text highlights the text block with an outline.
- Clicking existing text selects the block and displays its font name, estimated font size, and bounding box.
- Selection works across all zoom levels (50% to 300%) and rotations (0°, 90°, 180°, 270°).

#### Automated Tests
- Unit test verifying text extraction and coordinate clustering on single-line and multi-line fixtures.
- Coordinate transformation test verifying DOM text overlays match canvas pixel boundaries.

---

### Subphase 7.2: Content Stream Parsing & In-Place Text Editing

#### Objective
Enable editing, deleting, and moving existing text by parsing and rewriting page `/Contents` streams.

#### Features
1. Lightweight in-house PDF content stream tokenizer and operator AST builder.
2. Content stream locator that matches a selected `PDFTextBlock` to its operator index in the content stream.
3. In-place text editor modal/popover allowing users to edit text string, delete the block, or adjust position `(x, y)`.
4. Content stream re-serializer that replaces original `Tj`/`TJ` operators with updated strings and re-packs the stream into the PDF.

#### Files Created / Modified
- `lib/pdf/content-stream.ts` (New): PDF content stream tokenizer, operator parser, and AST re-serializer.
- `lib/pdf/text-mutator.ts` (New): Logic to locate and rewrite text operators within page content streams using `pdf-lib`.
- `components/editor/inline-text-editor.tsx` (New): Inline floating editor for modifying text strings.
- `app/editor/page.tsx` (Modified): Integrate text mutation with Undo/Redo history snapshots.

#### Acceptance Criteria
- Editing a word in an existing PDF document replaces the word in the exported PDF.
- The old text is completely removed from the PDF binary (not visible underneath and not present in exported text search).
- Deleting an existing text block removes its rendering operators from the exported PDF.
- Moving an existing text block shifts its position in the exported PDF.
- Full Undo/Redo support restores the original text and content stream.

#### Automated Tests
- Parser unit test tokenizing complex PDF content streams with mixed operators (`BT`, `ET`, `q`, `Q`, `cm`, `Tj`, `TJ`).
- End-to-end export test verifying that editing text modifies the binary stream and that the old string does not exist in the output.

---

### Subphase 7.3: Font Substitution & Typography Controls

#### Objective
Support rich font styling (size, color, family) and resolve subset font limitations through font substitution and `@pdf-lib/fontkit`.

#### Features
1. Install and integrate `@pdf-lib/fontkit` for custom TTF/OTF font embedding.
2. Embedded font manager providing Standard 14 fonts + bundled open-source TrueType fonts (Roboto, Open Sans).
3. Font styling controls in toolbar/popover: Font Family dropdown, Font Size spinner, Color Picker, Bold/Italic toggles.
4. Subset font detection warning badge informing user when an embedded font lacks new glyphs and offering automatic font matching.

#### Files Created / Modified
- `lib/pdf/font-manager.ts` (New): Font embedding cache, standard font mapping, and TTF loader.
- `components/editor/typography-toolbar.tsx` (New): Floating formatting bar for text blocks.
- `lib/pdf/text-mutator.ts` (Modified): Inject color (`rg`) and font (`Tf`) operator modifications.
- `package.json` (Modified): Add `@pdf-lib/fontkit`.

#### Acceptance Criteria
- Changing the color of an existing text block renders the text in the new color in both the editor and the exported PDF.
- Changing font size adjusts text metrics and updates the content stream `Tf` operator.
- Editing text with characters not in the original subset font substitutes a full-coverage font without corruption.

#### Automated Tests
- Font manager tests verifying custom TTF embedding via fontkit.
- Export test verifying font size and color operator serialization.

---

### Subphase 7.4: Existing Image Selection & Manipulation

#### Objective
Enable inspecting, moving, resizing, replacing, and deleting existing raster images embedded in the PDF.

#### Features
1. PDF image operator inspector scanning `getOperatorList` for `paintImageXObject`.
2. Interactive image bounding frame with 8 resize handles and drag-to-move capabilities.
3. Content stream transformation matrix (`cm`) updater to move and resize images in the binary without re-encoding pixels.
4. Image replacement utility allowing user to swap an existing image with a newly uploaded JPEG/PNG while preserving or adjusting layout.
5. Image deletion utility removing the `/Do` invocation from the content stream.

#### Files Created / Modified
- `lib/pdf/image-extractor.ts` (New): Inspects operator list and retrieves image XObject positions and dimensions.
- `lib/pdf/image-mutator.ts` (New): Updates `cm` matrices, swaps XObject stream data, and strips image invocations.
- `components/editor/image-transform-box.tsx` (New): Interactive 8-point resize and drag container for existing images.
- `app/editor/page.tsx` (Modified): Wire image selection and transformation into editor state and undo/redo stacks.

#### Acceptance Criteria
- Clicking an existing PDF image outlines it with resize handles.
- Dragging the image moves it; exported PDF reflects the new position via updated `cm` operators.
- Resizing the image scales it cleanly without raster distortion.
- Replacing the image swaps the graphic while maintaining position.
- Deleting the image removes it completely from the page in the exported PDF.

#### Automated Tests
- Unit test verifying extraction of image positions from PDF operator lists.
- Content stream test verifying `cm` matrix recalculation on move and resize.
- Export test verifying image replacement and deletion in output PDF bytes.

---

### Subphase 7.5: Scanned PDF Detection & Client-Side OCR (Optional Extension)

#### Objective
Detect image-only/scanned PDFs and provide optional client-side OCR to generate an editable, searchable text layer.

#### Features
1. Heuristic scanner checking if a PDF page has zero text items but contains a full-page raster image.
2. "Scanned Document Detected" notification banner with an "Enable Text Editing via OCR" action.
3. Lazy-loaded `Tesseract.js` worker executing 100% in browser memory.
4. Generates standard PDF invisible text layer or converts page into editable text blocks.

#### Files Created / Modified
- `lib/pdf/ocr-scanner.ts` (New): Scanned page detection and lazy Tesseract.js pipeline.
- `components/editor/ocr-banner.tsx` (New): Non-intrusive status banner with OCR progress indicator.
- `package.json` (Modified): Add `tesseract.js` (lazy-loaded dynamic import only).

#### Acceptance Criteria
- Opening a scanned PDF triggers the OCR detection banner.
- Running OCR extracts text with bounding boxes and mounts an editable text layer.
- Documents processed with OCR can have their text edited and exported as searchable PDFs.

#### Automated Tests
- Heuristic test differentiating vector text PDFs from scanned image PDFs.
- Mock OCR test verifying text layer positioning from OCR bounding-box output.

---

## 8. Technical Risks, Trade-offs & Known Limits

1. **Text Reflow & Justification**:
   - *Reality*: Unlike Microsoft Word or Google Docs, PDFs have no concept of flowing paragraphs or automatic word wrap. Text is placed at fixed `(x, y)` coordinates.
   - *Mitigation*: Our editor will support **block-level editing** (replacing or editing words within a line or bounding box). If replacement text is significantly longer than the original, the editor will dynamically scale font size or expand the block width, with an on-screen warning if it overflows adjacent elements.
2. **Complex Embedded Fonts**:
   - *Reality*: Some PDFs use heavily obfuscated Type3 fonts or proprietary glyph encoders with no `/ToUnicode` mapping.
   - *Mitigation*: When text encoding cannot be resolved into Unicode, the editor will cleanly alert the user and offer Mode 4 (knockout redaction + clean replacement text) to avoid rendering corrupted characters.
3. **Memory Consumption**:
   - *Reality*: Decompressing content streams and holding high-resolution image replacements in memory could stress low-end mobile devices.
   - *Mitigation*: Maintain our strict 50 MB document limit and 500-page threshold, and ensure streams are processed page-by-page and garbage collected promptly.

---

## 9. Deliverables & Definition of Done for Phase 7

For Phase 7 to be certified complete, each subphase will deliver:
1. Full implementation with zero mocked functionality.
2. Unit and integration tests covering parser, mutator, and export binaries.
3. Passing linting, type-checking (`tsc --noEmit`), and production Turbopack builds.
4. Strict compliance with our **privacy-first rule**: zero server uploads.
5. Owner review and verification checkpoint before proceeding to subsequent subphases.

