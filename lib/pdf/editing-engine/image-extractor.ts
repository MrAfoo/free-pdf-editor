import {
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFPageLeaf,
  PDFStream,
} from "pdf-lib";
import { PDFImageBounds, PDFImageItem } from "@/types/pdf";
import {
  bytesToLatin1,
  extractPageContentStreamBytes,
  getPageCropBoxOffset,
  multiplyMatrices,
  parseContentStream,
} from "./content-stream-parser";
import {
  decodePdfStreamBytes,
  getXObjectSubtypesFromResources,
  readMatrixFromDict,
  resolveXObjectEntry,
} from "./form-xobject-utils";
import {
  ContentStreamOperator,
  ExtractedStreamImageOp,
  Matrix2D,
  ParsedContentStream,
  PdfContentToken,
} from "./types";

interface ExtractImageWalkOptions {
  initialCtm?: Matrix2D;
  streamKey?: string;
  streamPath?: string[];
  formDoOpIndices?: number[];
  cropBoxOffset: { x: number; y: number };
  pageIndex: number;
  _resources?: PDFDict;
  _visitedStreams?: Set<PDFStream>;
  _depth?: number;
  _nextOccurrenceRef: { count: number };
}

function getNumOp(op: ContentStreamOperator, idx: number, fallback: number): number {
  const tok = op.operands[idx];
  return tok && tok.type === "number" ? (tok.value as number) : fallback;
}

/**
 * Computes axis-aligned bounds in CropBox-adjusted PDF points by transforming
 * the PDF unit image square [0,0..1,1] through the active CTM.
 */
export function computeImageBoundsFromCtm(
  ctm: Matrix2D,
  cropBoxOffset: { x: number; y: number }
): { bounds: PDFImageBounds; rotationDegrees: number } {
  const [a, b, c, d, e, f] = ctm;
  const xs = [e, a + e, c + e, a + c + e];
  const ys = [f, b + f, d + f, b + d + f];

  const minX = Math.min(...xs) - cropBoxOffset.x;
  const maxX = Math.max(...xs) - cropBoxOffset.x;
  const minY = Math.min(...ys) - cropBoxOffset.y;
  const maxY = Math.max(...ys) - cropBoxOffset.y;

  const angleRad = Math.atan2(b, a);
  const rotationDegrees = Math.round(((angleRad * 180) / Math.PI + 360) % 360);

  return {
    bounds: {
      x: minX,
      y: minY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    },
    rotationDegrees,
  };
}

function parseInlineImageMetadata(idOperands: PdfContentToken[]): {
  width: number;
  height: number;
  isMask: boolean;
} {
  let width = 1;
  let height = 1;
  let isMask = false;

  for (let i = 0; i + 1 < idOperands.length; i += 2) {
    const keyTok = idOperands[i];
    const valTok = idOperands[i + 1];
    if (keyTok.type !== "name") continue;
    const key = String(keyTok.value);

    if ((key === "W" || key === "Width") && valTok.type === "number") {
      width = Math.max(1, valTok.value as number);
    } else if ((key === "H" || key === "Height") && valTok.type === "number") {
      height = Math.max(1, valTok.value as number);
    } else if ((key === "IM" || key === "ImageMask") && valTok.type === "boolean") {
      isMask = Boolean(valTok.value);
    }
  }

  return { width, height, isMask };
}

function walkStreamForImages(
  parsed: ParsedContentStream,
  pageLeaf: PDFPageLeaf,
  options: ExtractImageWalkOptions,
  outOps: ExtractedStreamImageOp[]
): void {
  const outerCtm: Matrix2D = options.initialCtm
    ? ([...options.initialCtm] as Matrix2D)
    : [1, 0, 0, 1, 0, 0];
  const streamKey = options.streamKey ?? "";
  const streamPath = options.streamPath ? [...options.streamPath] : [];
  const formDoOpIndices = options.formDoOpIndices
    ? [...options.formDoOpIndices]
    : [];
  const activeResources = options._resources ?? pageLeaf.Resources();
  const xObjectSubtypes = getXObjectSubtypesFromResources(activeResources);

  let ctm: Matrix2D = [...outerCtm] as Matrix2D;
  const ctmStack: Matrix2D[] = [];
  let activeBiOpIndex: number | null = null;
  let activeInlineMeta = { width: 1, height: 1, isMask: false };

  for (let i = 0; i < parsed.operators.length; i++) {
    const op = parsed.operators[i];

    switch (op.operator) {
      case "q": {
        ctmStack.push([...ctm] as Matrix2D);
        break;
      }

      case "Q": {
        const prev = ctmStack.pop();
        if (prev) {
          ctm = prev;
        }
        break;
      }

      case "cm": {
        if (op.operands.length >= 6) {
          const m: Matrix2D = [
            getNumOp(op, 0, 1),
            getNumOp(op, 1, 0),
            getNumOp(op, 2, 0),
            getNumOp(op, 3, 1),
            getNumOp(op, 4, 0),
            getNumOp(op, 5, 0),
          ];
          ctm = multiplyMatrices(m, ctm);
        }
        break;
      }

      case "BI": {
        activeBiOpIndex = op.index;
        activeInlineMeta = { width: 1, height: 1, isMask: false };
        break;
      }

      case "ID": {
        if (activeBiOpIndex !== null) {
          activeInlineMeta = parseInlineImageMetadata(op.operands);
        }
        break;
      }

      case "EI": {
        if (activeBiOpIndex !== null) {
          const { bounds, rotationDegrees } = computeImageBoundsFromCtm(
            ctm,
            options.cropBoxOffset
          );
          if (bounds.width >= 2 && bounds.height >= 2) {
            outOps.push({
              operatorIndex: op.index,
              startOpIndex: activeBiOpIndex,
              imageKey: "(inline)",
              occurrenceIndex: options._nextOccurrenceRef.count++,
              isInlineImage: true,
              isImageMask: activeInlineMeta.isMask,
              naturalWidth: activeInlineMeta.width,
              naturalHeight: activeInlineMeta.height,
              ctmBefore: [...ctm] as Matrix2D,
              bounds,
              rotationDegrees,
              streamKey,
              streamPath,
              formDoOpIndices,
              outerCtm,
            });
          }
          activeBiOpIndex = null;
        }
        break;
      }

      case "Do": {
        if (op.operands.length < 1) break;
        const nameTok = op.operands[0];
        const xName =
          nameTok.type === "name"
            ? String(nameTok.value)
            : nameTok.raw.replace(/^\//, "");
        const subtype = xObjectSubtypes.get(xName);

        if (subtype === "Image" && activeResources) {
          const imgEntry = resolveXObjectEntry(activeResources, xName);
          if (imgEntry) {
            const natW =
              imgEntry.stream.dict
                .lookupMaybe(PDFName.of("Width"), PDFNumber)
                ?.asNumber() ?? 1;
            const natH =
              imgEntry.stream.dict
                .lookupMaybe(PDFName.of("Height"), PDFNumber)
                ?.asNumber() ?? 1;
            const imFlag = imgEntry.stream.dict.lookupMaybe(
              PDFName.of("ImageMask"),
              PDFBool
            );
            const isMask = Boolean(imFlag && imFlag.asBoolean());

            const { bounds, rotationDegrees } = computeImageBoundsFromCtm(
              ctm,
              options.cropBoxOffset
            );
            if (bounds.width >= 2 && bounds.height >= 2) {
              outOps.push({
                operatorIndex: op.index,
                startOpIndex: op.index,
                imageKey: xName,
                occurrenceIndex: options._nextOccurrenceRef.count++,
                isInlineImage: false,
                isImageMask: isMask,
                naturalWidth: Math.max(1, natW),
                naturalHeight: Math.max(1, natH),
                ctmBefore: [...ctm] as Matrix2D,
                bounds,
                rotationDegrees,
                streamKey,
                streamPath,
                formDoOpIndices,
                outerCtm,
              });
            }
          }
        } else if (subtype === "Form" && activeResources) {
          const depth = options._depth ?? 0;
          const visited = options._visitedStreams ?? new Set<PDFStream>();
          const formEntry = resolveXObjectEntry(activeResources, xName);
          if (
            depth < 8 &&
            formEntry &&
            formEntry.subtype === "Form" &&
            !visited.has(formEntry.stream)
          ) {
            visited.add(formEntry.stream);
            try {
              const formMatrix = readMatrixFromDict(
                formEntry.stream.dict,
                "Matrix"
              );
              const childInitialCtm = multiplyMatrices(formMatrix, ctm);
              const formRes =
                formEntry.stream.dict.lookupMaybe(
                  PDFName.of("Resources"),
                  PDFDict
                ) ?? activeResources;
              const childRaw = bytesToLatin1(
                decodePdfStreamBytes(formEntry.stream)
              );
              const childParsed = parseContentStream(childRaw);

              walkStreamForImages(
                childParsed,
                pageLeaf,
                {
                  initialCtm: childInitialCtm,
                  streamKey: `${streamKey}/${xName}#${op.index}`,
                  streamPath: [...streamPath, xName],
                  formDoOpIndices: [...formDoOpIndices, op.index],
                  cropBoxOffset: options.cropBoxOffset,
                  pageIndex: options.pageIndex,
                  _resources: formRes,
                  _visitedStreams: visited,
                  _depth: depth + 1,
                  _nextOccurrenceRef: options._nextOccurrenceRef,
                },
                outOps
              );
            } finally {
              visited.delete(formEntry.stream);
            }
          }
        }
        break;
      }

      default:
        break;
    }
  }
}

/**
 * Extracts all painted embedded images (`Subtype /Image` XObjects and inline images `BI..EI`,
 * including images inside Form XObjects) on a single PDFPageLeaf.
 */
export function extractPageImagesFromLeaf(
  pageLeaf: PDFPageLeaf,
  pageIndex: number
): { imageOps: ExtractedStreamImageOp[]; imageItems: PDFImageItem[] } {
  const cropBoxOffset = getPageCropBoxOffset(pageLeaf);
  const rawStreamText = bytesToLatin1(extractPageContentStreamBytes(pageLeaf));
  const parsed = parseContentStream(rawStreamText);
  const imageOps: ExtractedStreamImageOp[] = [];

  walkStreamForImages(
    parsed,
    pageLeaf,
    {
      cropBoxOffset,
      pageIndex,
      _nextOccurrenceRef: { count: 0 },
    },
    imageOps
  );

  const imageItems: PDFImageItem[] = imageOps.map((op) => ({
    id: `p${pageIndex}-img${op.occurrenceIndex}`,
    pageIndex,
    pageNumber: pageIndex + 1,
    imageKey: op.imageKey,
    occurrenceIndex: op.occurrenceIndex,
    isInlineImage: op.isInlineImage,
    isImageMask: op.isImageMask,
    naturalWidth: op.naturalWidth,
    naturalHeight: op.naturalHeight,
    aspectRatio:
      op.bounds.height > 0
        ? op.bounds.width / op.bounds.height
        : op.naturalWidth / Math.max(1, op.naturalHeight),
    bounds: { ...op.bounds },
    ctm: [...op.ctmBefore] as Matrix2D,
    streamPath: [...op.streamPath],
    rotationDegrees: op.rotationDegrees,
  }));

  return { imageOps, imageItems };
}

/**
 * Convenience async extractor that loads `rawBytes` and returns UI-ready `PDFImageItem[]`
 * for the requested page index.
 */
export async function extractImagesFromPdfBytes(
  rawBytes: Uint8Array,
  pageIndex: number
): Promise<PDFImageItem[]> {
  if (!rawBytes || rawBytes.byteLength === 0) {
    return [];
  }
  const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: false });
  const pages = pdfDoc.getPages();
  if (pageIndex < 0 || pageIndex >= pages.length) {
    return [];
  }
  return extractPageImagesFromLeaf(pages[pageIndex].node, pageIndex).imageItems;
}
