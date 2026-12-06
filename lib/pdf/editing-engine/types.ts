import { PDFImageBounds, PDFImageItem, PDFTextBlock } from "@/types/pdf";

export type Matrix2D = [number, number, number, number, number, number];

export type PdfContentTokenType =
  | "number"
  | "name"
  | "literal_string"
  | "hex_string"
  | "array"
  | "dict"
  | "operator"
  | "boolean"
  | "null"
  | "inline_image";

export interface PdfContentToken {
  type: PdfContentTokenType;
  /** Byte-preserving Latin1 slice from the decoded content stream */
  raw: string;
  startOffset: number;
  endOffset: number;
  /**
   * Decoded value:
   * - number: number
   * - name: string (without leading '/')
   * - literal_string / hex_string: number[] (raw byte values 0..255)
   * - array: PdfContentToken[]
   * - boolean: boolean
   * - null: null
   * - operator / dict / inline_image: string
   */
  value: unknown;
}

export interface ContentStreamOperator {
  index: number;
  operator: string;
  operands: PdfContentToken[];
  /** Byte offset in Latin1 stream starting at first operand (or operator if 0 operands) */
  startOffset: number;
  /** Byte offset immediately after operator token */
  endOffset: number;
}

export interface ParsedContentStream {
  rawText: string;
  operators: ContentStreamOperator[];
  hasInlineImages: boolean;
}

export type PdfFontEncodingKind =
  | "winansi"
  | "macroman"
  | "standard"
  | "differences"
  | "tounicode"
  | "identity"
  | "type3"
  | "unknown";

export interface FontResourceInfo {
  /** Font resource key in page /Resources/Font without leading '/' (e.g. "F1", "Helvetica-1234") */
  fontKey: string;
  baseFont: string;
  subtype: string;
  isSubset: boolean;
  isStandard14: boolean;
  encodingKind: PdfFontEncodingKind;
  hasToUnicode: boolean;
  isTwoByteCID: boolean;
  byteToUnicode: Map<number, string>;
  unicodeToCode: Map<string, number>;
  firstChar?: number;
  lastChar?: number;
  widths?: number[];
}

export interface TextPaint {
  fill: string;
  stroke: string;
  fillSpace?: string;
  strokeSpace?: string;
}

export interface TextGraphicsSnapshot {
  ctm: Matrix2D;
  tm: Matrix2D;
  tlm: Matrix2D;
  fontKey: string | null;
  fontSize: number;
  leading: number;
  charSpacing: number;
  wordSpacing: number;
  horizontalScaling: number;
  textRise: number;
  renderingMode: number;
  paint: TextPaint;
  /** Most recent non-stroking color command string (e.g. "0 0 0 rg") */
  fillColorCommand?: string;
  /** Parsed hex fill color (e.g. "#000000") */
  fillColorHex: string;
}

export interface ExtractedStreamTextOp {
  operatorIndex: number;
  operator: "Tj" | "TJ" | "'" | '"';
  btBlockIndex: number;
  btStartOpIndex: number;
  btEndOpIndex: number;
  decodedText: string;
  fontKey: string | null;
  fontSize: number;
  effectiveFontSize: number;
  effectiveMatrix: Matrix2D;
  baselineX: number;
  baselineY: number;
  stateBefore: TextGraphicsSnapshot;
  /** Estimated advance in text space after rendering this op */
  estimatedTextAdvance: number;
  /** True if this op depended on previous Tj/TJ advance (no Td/Tm/T* in between) */
  dependsOnPrevAdvance: boolean;
  /** Index of preceding positioning operator (Tm / Td / TD) inside same BT..ET, if directly preceding */
  precedingPositionOpIndex: number | null;
  isOnlyTextInBtBlock: boolean;
  /** Unique identifier of the stream containing this operator ("" = top-level page) */
  streamKey?: string;
  /** Ordered Form XObject names from page root to this operator's enclosing stream */
  streamPath?: string[];
  /** Operator indices of each enclosing Do call along streamPath */
  formDoOpIndices?: number[];
  /** Entry transformation matrix active inside this Form XObject (or identity for page) */
  outerCtm?: Matrix2D;
  outerPaint?: TextPaint;
  /** Font resource table active within this operator's enclosing stream */
  resolvedFontInfo?: FontResourceInfo | null;
}

export interface ExtractedStreamImageOp {
  operatorIndex: number;
  startOpIndex: number;
  imageKey: string;
  occurrenceIndex: number;
  isInlineImage: boolean;
  isImageMask: boolean;
  naturalWidth: number;
  naturalHeight: number;
  ctmBefore: Matrix2D;
  bounds: PDFImageBounds;
  rotationDegrees: number;
  streamKey: string;
  streamPath: string[];
  formDoOpIndices: number[];
  outerCtm: Matrix2D;
}

export interface PageContentAnalysis {
  capabilitiesByBlockId: Record<string, EditingCapability>;
  images: PDFImageItem[];
}

export interface StreamExtractionSummary {
  stream: ParsedContentStream;
  textOps: ExtractedStreamTextOp[];
  invokedFormXObjects: string[];
  formXObjectCount: number;
  endOfStreamCtm: Matrix2D;
}

export interface TextEditLocation {
  pageIndex: number;
  blockId: string;
  matchedOps: ExtractedStreamTextOp[];
  fontInfo: FontResourceInfo | null;
  matchConfidence: "exact" | "normalized" | "fallback";
  btBlockSharedWithOtherText: boolean;
}

export interface EditingCapability {
  canEditText: boolean;
  useReplacementFontOnEdit?: boolean;
  canDelete: boolean;
  canMove: boolean;
  canStyle: boolean;
  mode: "direct" | "delete_move_only" | "unsupported";
  detectedColorHex?: string;
  fontWarning?: string;
  reason?: string;
  fontInfo?: FontResourceInfo | null;
  location?: TextEditLocation | null;
}

export interface FontTextValidationResult {
  valid: boolean;
  missingChars: string[];
  reason?: string;
}

export interface StreamPatch {
  startOffset: number;
  endOffset: number;
  replacement: string;
}

export interface TextEditResult {
  success: boolean;
  appliedEditsCount: number;
  warnings: string[];
  errors: string[];
}

export interface BlockCapabilityEntry {
  block: PDFTextBlock;
  capability: EditingCapability;
}

