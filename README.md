# PDF Editor & Utility Suite

A modern, privacy-first, browser-based PDF editor and utility suite built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS**.

Documents are processed client-side in the browser. No file contents, extracted text, or document data are sent to any remote server.

---

## Features (Phase 1 UI Shell & Architecture)

- **Landing Page (`/`)**: Feature highlights, privacy principles, quick drag-and-drop upload dropzone, and tool navigation cards.
- **Editor Route (`/editor`)**:
  - **Top Bar**: App navigation, document title & metadata status, sidebar toggle, file upload trigger, and export action.
  - **Left Sidebar**: Page thumbnails drawer and page organization controls (rotate, move up/down, delete) with responsive mobile drawer support.
  - **Contextual Toolbar**: Tools (Select, Pan Hand, Text Overlay, Image Overlay, Pen Drawing, Highlight), zoom in/out, fit-to-width, and page rotation.
  - **Main Canvas Area**: Interactive empty state with drag-and-drop upload, privacy badge, and feature previews.
  - **Unsaved Changes Protection**: Modal confirmation before discarding changes or replacing open files.
- **Utility Tool Shells (`/tools/*`)**:
  - `/tools/merge`: Combine multiple PDFs (Planned Phase 5).
  - `/tools/split`: Split & extract page ranges (Planned Phase 5).
  - `/tools/images-to-pdf`: Convert JPG, PNG, WebP to PDF (Planned Phase 5).
  - Honestly labeled with roadmap phases and disabled actions to eliminate fake functionality.
- **Strict Architecture**:
  - `lib/pdf/`: Pure modular functions for loading, rendering, page operations, annotations, and export.
  - `lib/validation/`: File size, extension, and MIME type validation.
  - `types/pdf.ts`: Complete TypeScript definitions for document metadata, pages, annotations, coordinates, and editor state.

---

## Tech Stack

- **Framework**: [Next.js](https://nextjs.org) (App Router, Turbopack)
- **UI Library**: React 19 + TypeScript (Strict Mode)
- **Styling**: Tailwind CSS v4
- **Icons**: Lucide React
- **Unit Testing**: Vitest + React Testing Library + JSDOM
- **Linting & Code Quality**: ESLint 9 + TypeScript Compiler (`tsc --noEmit`)

---

## Getting Started

### Prerequisites

- Node.js `^20.18.0` or higher
- npm `10.x` or higher

### Installation

Clone the repository and install dependencies:

```bash
npm install
```

### Development Server

Start the local development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Verification & Commands

### 1. Run Unit & Component Tests

```bash
npm test
```

Runs the Vitest test suite covering file validation, page operations (rotate, reorder, delete), coordinate transformations, and accessible UI components.

### 2. Run TypeScript Type-Check

```bash
npm run type-check
```

Runs `tsc --noEmit` with strict typing across the entire codebase.

### 3. Run Linting

```bash
npm run lint
```

Runs ESLint to ensure code style and deprecation rules are maintained.

### 4. Build for Production

```bash
npm run build
```

Creates an optimized production build using Turbopack and prerenders all static routes.

### 5. Start Production Server

```bash
npm run start
```

Runs the production server on port 3000.

---

## Project Structure

```text
app/
  page.tsx                # Landing page with upload dropzone & tool cards
  layout.tsx              # Root HTML shell & metadata
  globals.css             # Tailwind v4 styles & theme variables
  editor/
    page.tsx              # Editor workspace with top bar, sidebar, toolbar, & canvas
  tools/
    merge/page.tsx        # Merge tool shell (Phase 5)
    split/page.tsx        # Split & extract tool shell (Phase 5)
    images-to-pdf/page.tsx # Images to PDF tool shell (Phase 5)
components/
  layout/
    header.tsx            # Sticky header with responsive navigation
    footer.tsx            # Privacy principles & route links
  upload/
    dropzone.tsx          # Accessible drag-and-drop file upload component
  editor/
    top-bar.tsx           # Editor header with document status & export action
    sidebar.tsx           # Page thumbnails & reordering/rotation actions
    toolbar.tsx           # Contextual editing tools & zoom controls
    canvas-area.tsx       # Main document viewer & empty state
  tools/
    tool-card.tsx         # Roadmap-aware tool cards
  ui/
    button.tsx            # Accessible button primitive
    badge.tsx             # Status badges
    dialog.tsx            # Accessible modal dialog with focus trap & Esc handler
    status-message.tsx    # Accessible status/alert notifications
lib/
  pdf/
    load-pdf.ts           # PDF.js document loading, inspection, & resource disposal
    render-pdf.ts         # High-DPI canvas page rendering & lightweight thumbnail generation
    page-operations.ts    # Pure rotation, reordering, and deletion functions
    annotations.ts        # Coordinate transformation & annotation utilities
    export-pdf.ts         # Binary export contract (Phase 3 & 4)
  validation/
    file-validation.ts    # File size, MIME, and extension validation
  utils.ts                # Tailwind merge and byte formatting helper
types/
  pdf.ts                  # Shared data models and interfaces
tests/
  fixtures/
    pdf-fixtures.ts       # Programmatic PDF generation fixtures (single, multi, rotated, large)
  unit/
    validation.test.ts    # File validation test suite
    page-operations.test.ts # Page rotation, reorder, delete tests
    coordinate-transform.test.ts # Screen to PDF coordinate math tests
    ui-components.test.tsx # UI component interaction tests
    load-pdf.test.ts      # PDF.js parsing, corrupt file handling, and multi-page tests
    export-pdf.test.ts    # PDF export, page reorder, rotation, deletion, and reopening tests
```

---

## Roadmap

- **Phase 1 (Completed)**: Project Foundation and UI Shell
- **Phase 2 (Completed)**: Upload, PDF.js Rendering, Page Navigation & Thumbnails
- **Phase 3 (Completed)**: Page Management (Rotate, Delete, Reorder) and `pdf-lib` Export
- **Phase 4 (Next)**: Annotation and Overlay Editing (Text, Image, Pen/Draw, Highlight)
- **Phase 5**: PDF Utility Tools (Merge, Split, Images to PDF)
- **Phase 6**: Reliability, Performance, Accessibility & Playwright E2E Tests
- **Phase 7**: Production Deployment & Launch
