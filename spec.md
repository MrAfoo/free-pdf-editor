# PDF Editor — Project Specification

**Document:** `spec.md`  
**Project type:** Browser-based PDF editor and utility suite  
**Framework:** Next.js + TypeScript + Tailwind CSS  
**Primary goal:** Build a polished, reliable PDF web app that processes files locally in the browser wherever practical.

---

## 1. Product Overview

Build a responsive web application that lets users upload PDF files, view and organize pages, annotate documents, and export the result. Add common PDF utilities in later phases.

### Product principles

1. **Privacy first:** PDF files should stay in the user's browser by default. Do not upload document contents to a server unless a future, explicitly enabled feature requires it.
2. **No fake functionality:** Every visible tool must work. If a feature is not implemented, mark it as disabled or omit it.
3. **Non-destructive editing:** Keep the original file intact in memory and apply edits to a working copy or editing model.
4. **Reliable exports:** Exported PDFs must preserve page order, page dimensions, and supported edits.
5. **Accessible and responsive:** Support keyboard navigation, clear focus states, accessible labels, and desktop/mobile layouts.
6. **Honest limits:** Explain that adding text over existing text is an overlay, not true editing of the original text objects.
7. **Free-first:** Prefer maintained, free/open-source libraries. Check each library's current license and any commercial-use requirements before adding it.

## 2. Initial Scope

### MVP features

- Landing page with clear tool entry points.
- PDF upload via file picker and drag-and-drop.
- PDF viewer with page navigation, zoom, fit-to-width, and page thumbnails.
- Rotate pages.
- Reorder pages.
- Delete pages.
- Add text overlays.
- Add image overlays.
- Basic drawing/pen annotation.
- Download/export edited PDF.
- Merge PDFs.
- Extract selected pages / split by page selection.
- Convert images to PDF.
- Clear errors, loading states, empty states, and success feedback.
- Responsive layout.
- Local browser processing for core functionality.

### Explicitly out of scope for initial MVP

Do not attempt these until their own later phase is planned and approved:

- True editing of existing PDF text while preserving the original layout.
- High-fidelity PDF-to-Word conversion.
- OCR for scanned PDFs.
- Cloud document storage or user accounts.
- Payments/subscriptions.
- AI chat or AI document summaries.
- E-signature legal workflows.
- Password removal or bypassing PDF security.
- Server upload of documents by default.

## 3. Tech Stack

Use the latest stable versions compatible with one another at project setup. Do not upgrade dependencies mid-phase without explaining why.

### Core

- **Next.js** — App Router.
- **React** — UI.
- **TypeScript** — strict typing enabled.
- **Tailwind CSS** — styling.
- **shadcn/ui** — accessible UI primitives where useful; components are copied into the project and may be customized.
- **lucide-react** — icons.

### PDF handling

- **PDF.js / `pdfjs-dist`** — render and inspect PDF pages in the browser.
- **`pdf-lib`** — create PDFs, copy/insert/remove pages, rotate pages, embed fonts/images, and draw text or graphics during export.
- **`react-pdf` (optional)** — use as the React viewer layer if it simplifies PDF.js integration. Choose either a clear `react-pdf` integration or a direct PDF.js integration; avoid maintaining two separate viewer implementations.
- **`@dnd-kit` packages (optional)** — drag-and-drop page reordering if needed.

### Forms and validation

- **Zod** — validate application inputs and settings.
- Use native file input validation plus explicit file-size/type checks.

### Testing and quality

- **Vitest** — unit tests for utilities and editing operations.
- **React Testing Library** — component tests.
- **Playwright** — end-to-end browser tests for critical user journeys.
- **ESLint** and the project's configured formatter — maintain consistent code quality.

### Deployment

- **Git + GitHub** — version control.
- **Vercel** — initial deployment, using the applicable free plan limits.
- No database or backend is required for the MVP.
- No paid API is required for the MVP.

### Optional future integrations (not for MVP)

- **Tesseract.js** or another suitable OCR engine for OCR experiments. Measure performance and accuracy before shipping.
- A server-side conversion service only if browser-based processing proves insufficient; document privacy, cost, file retention, and security implications before implementing it.
- An AI API only for a separately scoped AI feature. Never send user documents to an AI provider without clear consent and an explanation of what is sent.

## 4. Architecture and Engineering Rules

### App structure

Use a clear, modular structure similar to:

```text
app/
  page.tsx
  editor/
    page.tsx
  tools/
    merge/page.tsx
    split/page.tsx
    images-to-pdf/page.tsx
components/
  layout/
  upload/
  pdf/
  editor/
  tools/
  ui/
lib/
  pdf/
    load-pdf.ts
    render-pdf.ts
    export-pdf.ts
    page-operations.ts
    annotations.ts
  validation/
  utils/
types/
  pdf.ts
tests/
  unit/
  e2e/
public/
```

Adapt the structure if the existing Next.js starter differs, but keep responsibilities separated.

### Implementation rules

- Keep browser-only PDF logic in client components or client-only modules. Avoid importing browser-dependent libraries into Server Components.
- Use TypeScript strict mode. Avoid `any`; explain and isolate any unavoidable exception.
- Keep PDF operations out of large UI components. Put them in reusable functions under `lib/pdf/`.
- Use object URLs safely and revoke them when no longer needed.
- Release PDF.js loading tasks, workers, canvas resources, and references when documents are closed or replaced.
- Validate MIME type, extension, file size, page count, and operation prerequisites. MIME type alone is not a security guarantee.
- Never silently discard changes. Warn before replacing/closing a document with unsaved changes.
- Keep the original upload separate from the editing state.
- Use clear error messages for corrupt, unsupported, encrypted, or too-large PDFs.
- Do not log document contents, extracted text, file names, or other sensitive user document data.
- Avoid external analytics on document content.
- Do not claim that a PDF is fully private merely because processing is local; explain any exceptions if future features send data externally.
- Make the interface usable with keyboard and screen readers.
- Avoid implementing features with placeholder buttons or fake download behavior.

### PDF coordinate handling

The viewer's canvas/screen coordinates and PDF page coordinates are different. Implement and test a consistent coordinate transformation that accounts for page scale, rotation, and page dimensions. Exported text, images, and drawings must appear in the intended location after zooming or rotating.

### Export behavior

- Generate the final PDF from the original PDF bytes plus the supported operations and annotations.
- Preserve the original file until the user chooses to download the export.
- Verify that output can be reopened and that page count/order and rotation are correct.
- Clearly label text placed on top of an existing page as an **overlay**. Do not imply that the underlying original text was modified.
- If a PDF has unsupported features, fail clearly rather than corrupting the file silently.

## 5. Visual and UX Direction

Create a modern, professional productivity tool. Avoid an overly decorative landing page that makes the editor hard to use.

### Design guidelines

- Clean neutral background and restrained accent color.
- Strong visual hierarchy and readable typography.
- Consistent spacing, borders, shadows, and corner radii.
- Desktop editor layout:
  - Top bar: app logo/name, file name, undo/redo if supported, download/export.
  - Left sidebar: page thumbnails and page operations.
  - Main area: current PDF page or continuous page view.
  - Contextual toolbar: select, text, image, draw, highlight, rotate, zoom.
- Mobile layout:
  - Single main page view.
  - Compact toolbar with overflow menu.
  - Thumbnails in a drawer or horizontal strip.
  - Ensure no essential action is inaccessible on small screens.
- Include drag-and-drop guidance, upload progress if relevant, empty states, skeleton/loading indicators, toast/status feedback, and accessible dialogs.
- Keep destructive actions such as deleting pages behind a confirmation or a clear undo path.

## 6. Phased Delivery Plan

Complete each phase in order. Do not begin the next phase until the current phase passes its acceptance criteria and the user/owner has reviewed it.

---

### Phase 1 — Project Foundation and UI Shell

**Objective:** Establish a maintainable app and the main visual layout.

**Tasks**
- Create or inspect the Next.js App Router project.
- Configure TypeScript, Tailwind CSS, linting, and formatting.
- Install only the necessary initial dependencies.
- Set up reusable layout, navigation, buttons, dialogs, menus, and status messages.
- Create the landing page with upload entry point and tool cards.
- Create the editor route with an empty state.
- Establish the folder structure and shared TypeScript types.
- Add basic responsive behavior and accessibility foundations.
- Add a README with setup, development, test, and build commands.

**Acceptance criteria**
- App starts locally without errors.
- Lint, type-check, and production build pass.
- Landing page and editor shell work on desktop and mobile.
- No non-functional buttons are presented as working features.
- No backend, database, or paid API is required.

**Deliverable:** Working UI shell and documented development setup.

---

### Phase 2 — Upload, PDF Rendering, and Navigation

**Objective:** Users can open a PDF and view it reliably.

**Tasks**
- Add file picker and drag-and-drop upload.
- Accept PDF files and validate extension, MIME type, and a configurable initial file-size limit.
- Handle invalid, corrupt, encrypted, and unsupported documents with understandable messages.
- Load the PDF with PDF.js.
- Render pages with page navigation, zoom in/out, fit-to-width, and thumbnail previews.
- Show current page and total page count.
- Add loading, empty, error, and document-close states.
- Release object URLs and PDF.js resources when replacing or closing a file.
- Keep file processing local to the browser.

**Acceptance criteria**
- A valid PDF can be opened and all pages can be navigated.
- Zoom controls and thumbnails behave correctly.
- Invalid files produce helpful errors without crashing the app.
- Opening a second PDF does not retain the previous document accidentally.
- Large-document rendering does not attempt to render every high-resolution page at once.
- Test at least one single-page, multi-page, rotated-page, and large PDF.

**Deliverable:** Reliable local PDF viewer.

---

### Phase 3 — Page Management and Export

**Objective:** Users can organize pages and download the result.

**Tasks**
- Implement page rotation.
- Implement page deletion.
- Implement page reordering with drag-and-drop and an accessible alternative where practical.
- Implement page selection.
- Add export/download using `pdf-lib`.
- Preserve page dimensions and intended rotation.
- Warn before closing or replacing a document after changes.
- Track unsaved changes.
- Reopen exported files during tests to verify validity.

**Acceptance criteria**
- Rotate, delete, and reorder operations affect the exported PDF correctly.
- Page order and page count match the editing state.
- The original upload is not overwritten.
- Download produces a valid PDF with the expected changes.
- Undo is either implemented for supported operations or not advertised; do not show a fake undo control.

**Deliverable:** PDF viewer with page organization and reliable export.

---

### Phase 4 — Annotation and Overlay Editing

**Objective:** Users can add content on top of existing PDF pages.

**Tasks**
- Implement a tool-selection model for text, image, and pen/drawing tools.
- Add text overlays with font size, color, and basic positioning.
- Add image overlays from user-selected image files.
- Add freehand drawing/pen annotations.
- Add highlight annotations if coordinate and export handling can be tested reliably.
- Allow selecting, moving, and deleting annotations before export.
- Keep annotation state separate from the original PDF.
- Export overlays to the correct PDF page coordinates.
- Handle page rotation and zoom changes consistently.

**Acceptance criteria**
- Text, images, and drawings appear where placed in the editor and in the downloaded PDF.
- Annotations remain aligned after zoom changes.
- Annotation placement is correct on rotated pages.
- The user can remove an annotation before export.
- UI labels explain that overlays do not edit or erase the original PDF text.
- Exported PDFs can be reopened and inspected.

**Deliverable:** Basic annotation editor.

---

### Phase 5 — PDF Utility Tools

**Objective:** Add standalone, practical PDF tools.

**Tasks**
- Merge two or more PDFs.
- Extract selected pages into a new PDF.
- Split a PDF based on selected pages or user-defined ranges.
- Convert supported image formats (at minimum JPEG and PNG) to PDF.
- Add clear upload, selection, preview, processing, and download flows for each tool.
- Reuse PDF utility functions rather than duplicating processing logic.
- Validate page ranges and incompatible inputs.

**Acceptance criteria**
- Merge preserves the chosen input order.
- Extract/split outputs contain the expected pages in the expected order.
- Image-to-PDF output opens correctly and uses sensible page dimensions.
- Invalid page ranges and empty inputs show clear errors.
- Tools work locally without sending documents to a server.

**Deliverable:** MVP PDF utility suite.

---

### Phase 6 — Reliability, Accessibility, and Performance

**Objective:** Make the MVP robust enough for real users.

**Tasks**
- Add unit tests for page operations, validation, annotation data, and export utilities.
- Add component tests for upload, tool selection, and key dialogs.
- Add Playwright end-to-end tests for upload → view → edit pages → export.
- Test keyboard navigation, focus states, accessible names, and dialog behavior.
- Check responsive layouts on narrow mobile screens and desktop.
- Test large PDFs and prevent unnecessary simultaneous rendering.
- Handle resource cleanup and repeated document opening/closing.
- Add safe limits for file size and page count where necessary, with a helpful explanation.
- Audit dependencies and licenses.
- Fix lint, type, build, and browser console errors.
- Add a short privacy note explaining local processing and any exceptions.

**Acceptance criteria**
- All automated tests pass.
- Production build succeeds.
- Critical workflows pass manually in at least one desktop and one mobile-sized viewport.
- No known data-loss or corrupted-export issue remains unresolved.
- No document content is sent to external services by core features.
- Unsupported files and resource-limit cases fail gracefully.

**Deliverable:** Tested release candidate.

---

### Phase 7 — Deployment and Public Launch

**Objective:** Publish the working MVP.

**Tasks**
- Create a Git repository and sensible `.gitignore`.
- Add environment variable documentation; do not add secrets when none are required.
- Deploy to Vercel or another compatible host.
- Configure the production domain if available.
- Verify production build and PDF worker asset paths.
- Test upload, viewing, editing, and export on the deployed URL.
- Add a privacy page and a concise usage/limitations page.
- Add metadata, title, description, favicon, and basic search-engine-friendly landing-page content.
- Add a feedback/contact route or clearly documented feedback method.
- Document known limitations and how to report bugs.

**Acceptance criteria**
- Public deployment works over HTTPS.
- PDF.js worker loads correctly in production.
- Main user workflows work on the production URL.
- No secrets or document content appear in client logs.
- Setup and deployment instructions are reproducible.

**Deliverable:** Public MVP.

---

### Phase 8 — Optional Advanced Features (Only After MVP Review)

Do not start this phase automatically. Propose a separate design and implementation plan for each feature first.

Possible features:
- OCR for scanned PDFs.
- Search/select/copy text where the PDF contains a usable text layer.
- PDF metadata editing.
- Page numbering, headers, footers, and watermarks.
- Password-protected PDF support where permitted by the relevant library and user-provided credentials.
- PDF compression with clear quality trade-offs.
- Office document conversion.
- True existing-text editing, subject to a feasibility study.
- AI PDF question answering or summarization with explicit user consent before document data leaves the browser.
- Accounts, cloud storage, paid plans, and usage limits.

For each advanced feature, document feasibility, library licensing, privacy, performance, hosting/API costs, and acceptance criteria before coding.

## 7. Definition of Done for Every Phase

Before calling any phase complete, the AI developer must:

1. Implement the phase rather than merely describing or scaffolding it.
2. Run linting, type-checking, relevant tests, and a production build.
3. Fix errors caused by its changes.
4. Manually inspect the affected UI and test the acceptance criteria.
5. Report files changed, features implemented, commands run, test results, known limitations, and anything requiring owner review.
6. Avoid claiming a test passed if it was not actually run.
7. Stop at the phase boundary and wait for owner verification before proceeding.

If a requirement is ambiguous, ask a concise clarification question before making a high-impact architectural decision. For low-impact details, use a reasonable default and document it.

## 8. Instructions for the AI Developer

You are the implementation agent for this project.

- First inspect the existing repository and summarize its current state.
- Read this entire `spec.md` before changing files.
- Identify the current phase and implement **Phase 1 only** unless the owner explicitly instructs you to continue.
- Do not rewrite the whole project or replace working configuration without a reason.
- Before implementation, provide a brief plan of files and changes.
- Implement the phase, run available checks, and report results.
- Do not skip acceptance criteria.
- Do not install unnecessary packages.
- Do not add paid services, accounts, a database, analytics, or external document processing without approval.
- Do not commit, push, deploy, or change production resources unless explicitly authorized.
- After the owner verifies the phase, continue with the next phase when instructed.
- Keep this specification updated only when the owner approves a scope change.

## 9. Owner Verification Checklist

Use this checklist at each phase boundary:

- [ ] The requested features are present.
- [ ] The interface is understandable and responsive.
- [ ] The features work with real test files, not just mock data.
- [ ] Downloaded PDFs open in a separate PDF viewer.
- [ ] No unexpected server upload occurs.
- [ ] Loading, empty, success, and error states are handled.
- [ ] Lint, type-check, tests, and production build results are reported honestly.
- [ ] Known limitations and remaining issues are documented.
- [ ] I approve moving to the next phase.

---

**Initial implementation instruction:** Start with Phase 1 only. Do not implement Phase 2 until the owner verifies Phase 1 and asks to continue.
