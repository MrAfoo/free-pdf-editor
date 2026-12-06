/**
 * Types and interfaces for the PDF Editor & Utility Suite
 */

export type PageRotation = 0 | 90 | 180 | 270;
export type PageSourceType = "original" | "blank";

export interface PageDimensions {
  width: number;
  height: number;
  scale?: number;
}

export interface PDFPageInfo {
  uid?: string; // Unique page instance id (allows blank/duplicate pages to key edits independently)
  sourceType?: PageSourceType; // "original" | "blank"
  pageIndex: number; // 0-based original index (-1 for blank pages)
  pageNumber: number; // 1-based display number
  rotation: PageRotation;
  dimensions: PageDimensions;
  thumbnailUrl?: string;
  isDeleted: boolean;
}

export interface PDFDocumentMetadata {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  lastModified?: number;
}

export type EditorTool =
  | "select"
  | "hand"
  | "copy"
  | "text"
  | "image"
  | "draw"
  | "highlight";

export interface Point {
  x: number;
  y: number;
}

export type AnnotationType = "text" | "image" | "draw" | "highlight";

export interface BaseAnnotation {
  id: string;
  type: AnnotationType;
  pageUid?: string; // Target page uid (prevents blank/duplicate pages from sharing annotations)
  pageIndex: number;
  x: number; // In PDF coordinate points
  y: number; // In PDF coordinate points
  width: number;
  height: number;
  rotation?: PageRotation;
  createdAt: number;
}

export interface TextAnnotation extends BaseAnnotation {
  type: "text";
  text: string;
  fontSize: number;
  color: string;
  fontFamily: "Helvetica" | "TimesRoman" | "Courier";
}

export interface ImageAnnotation extends Omit<BaseAnnotation, "rotation"> {
  type: "image";
  imageDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  aspectRatio: number;
  rotation?: number; // Clockwise degrees around the center of the overlay.
}

export interface DrawingAnnotation extends BaseAnnotation {
  type: "draw";
  points: Point[];
  strokeColor: string;
  strokeWidth: number;
}

export interface HighlightAnnotation extends BaseAnnotation {
  type: "highlight";
  color: string;
  opacity: number;
}

export type Annotation =
  | TextAnnotation
  | ImageAnnotation
  | DrawingAnnotation
  | HighlightAnnotation;

export interface ToolSettings {
  textColor: string;
  fontSize: number;
  fontFamily: "Helvetica" | "TimesRoman" | "Courier";
  strokeColor: string;
  strokeWidth: number;
  highlightColor: string;
  highlightOpacity: number;
}

export interface EditorSnapshot {
  pages: PDFPageInfo[];
  annotations: Annotation[];
  textEdits?: ExistingTextEdit[];
  imageEdits?: ExistingImageEdit[];
}

export interface EditorState {
  document: PDFDocumentMetadata | null;
  pages: PDFPageInfo[];
  selectedPageIndex: number;
  activeTool: EditorTool;
  zoom: number; // 1 = 100%
  fitToWidth: boolean;
  annotations: Annotation[];
  hasUnsavedChanges: boolean;
  isProcessing: boolean;
  statusMessage: string | null;
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  warning?: string;
}

export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  iconName: string;
  path: string;
  badge?: string;
  phase: number;
  isAvailable: boolean;
}

/**
 * Phase 7: Existing PDF Text Editing Types
 */
export interface PDFTextBounds {
  x: number; // Bottom-left x in PDF points
  y: number; // Bottom-left y in PDF points
  width: number; // Width in PDF points
  height: number; // Height in PDF points
}

export interface PDFTextStyle {
  fontName: string;
  fontFamily: string;
  fontSize: number;
  color?: string;
  isBold?: boolean;
  isItalic?: boolean;
  ascent?: number;
  descent?: number;
}

export interface PDFTextItem {
  id: string;
  itemIndex: number;
  pageIndex: number;
  pageNumber: number;
  text: string;
  fontName: string;
  transform: number[];
  width: number;
  height: number;
  dir: string;
  hasEOL: boolean;
  bounds: PDFTextBounds;
  style: PDFTextStyle;
}

export interface PDFTextBlock {
  id: string;
  pageIndex: number;
  pageNumber: number;
  text: string;
  bounds: PDFTextBounds;
  style: PDFTextStyle;
  items: PDFTextItem[];
}

export interface PDFTextSelection {
  blockId: string;
  pageIndex: number;
  block: PDFTextBlock;
}

/**
 * Phase 7.2 & 7.3: Pending mutation for an existing PDF text block.
 * Applied non-destructively in memory for live preview and during export.
 */
export interface TextColorRange {
  start: number;
  end: number;
  color: string;
}

export interface ExistingTextStyleEdit {
  fontFamily?: string; // "Helvetica" | "TimesRoman" | "Courier" | "LiberationSans" | customId
  fontSize?: number; // Target visual font size in PDF points
  color?: string; // Hex color "#rrggbb"
  colorRanges?: TextColorRange[]; // UTF-16 offsets into currentText
  isBold?: boolean;
  isItalic?: boolean;
  customFontId?: string;
  customFontName?: string;
}

export interface ExistingTextEdit {
  id: string;
  blockId: string;
  pageUid?: string;
  pageIndex: number;
  originalBlock: PDFTextBlock;
  currentText: string;
  currentBounds: PDFTextBounds;
  deltaX: number; // Offset in PDF points relative to originalBlock.bounds.x
  deltaY: number; // Offset in PDF points relative to originalBlock.bounds.y
  isDeleted: boolean;
  style?: ExistingTextStyleEdit;
  updatedAt: number;
}

/**
 * Existing Embedded PDF Image Editing Types
 */
export interface PDFImageBounds {
  x: number; // Bottom-left x in PDF points (CropBox-adjusted)
  y: number; // Bottom-left y in PDF points (CropBox-adjusted)
  width: number; // Bounding box width in PDF points
  height: number; // Bounding box height in PDF points
}

export interface PDFImageItem {
  id: string;
  pageIndex: number;
  pageNumber: number;
  imageKey: string;
  occurrenceIndex: number;
  isInlineImage: boolean;
  isImageMask: boolean;
  naturalWidth: number;
  naturalHeight: number;
  aspectRatio: number;
  bounds: PDFImageBounds;
  ctm: [number, number, number, number, number, number];
  streamPath: string[];
  rotationDegrees?: number;
}

export interface ExistingImageEdit {
  id: string;
  imageId: string;
  pageUid?: string;
  pageIndex: number;
  originalImage: PDFImageItem;
  currentBounds: PDFImageBounds;
  isDeleted: boolean;
  replacementDataUrl?: string;
  replacementNaturalWidth?: number;
  replacementNaturalHeight?: number;
  lockAspectRatio?: boolean;
  updatedAt: number;
}


