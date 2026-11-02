/**
 * Types and interfaces for the PDF Editor & Utility Suite
 */

export type PageRotation = 0 | 90 | 180 | 270;

export interface PageDimensions {
  width: number;
  height: number;
  scale?: number;
}

export interface PDFPageInfo {
  pageIndex: number; // 0-based original index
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

export interface ImageAnnotation extends BaseAnnotation {
  type: "image";
  imageDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  aspectRatio: number;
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

