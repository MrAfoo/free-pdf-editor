import {
  PDFDict,
  PDFDocument,
  PDFImage,
  PDFName,
  PDFPage,
  PDFPageLeaf,
  PDFStream,
} from "pdf-lib";
import { ExistingImageEdit } from "@/types/pdf";
import {
  bytesToLatin1,
  getPageCropBoxOffset,
  multiplyMatrices,
  parseContentStream,
} from "./content-stream-parser";
import { applyStreamPatches, formatPdfNumber } from "./content-stream-writer";
import { PageStreamSession, StreamTargetHandle } from "./form-xobject-session";
import {
  decodePdfStreamBytes,
  getXObjectSubtypesFromResources,
  invertAffineMatrix,
  registerResourceInResourcesDict,
  resolveXObjectEntry,
} from "./form-xobject-utils";
import { extractPageImagesFromLeaf } from "./image-extractor";
import {
  ExtractedStreamImageOp,
  Matrix2D,
  StreamPatch,
  TextEditResult,
} from "./types";

/**
 * Embeds a PNG or JPEG data URL into a pdf-lib PDFDocument.
 */
export async function embedImageDataUrl(
  pdfDoc: PDFDocument,
  dataUrl: string
): Promise<PDFImage> {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid replacement image format (expected base64 data URL).");
  }
  const mime = match[1].toLowerCase();
  const base64Data = match[2];
  const binaryStr = atob(base64Data);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  if (mime.includes("png")) {
    return await pdfDoc.embedPng(bytes);
  }
  if (mime.includes("jpeg") || mime.includes("jpg")) {
    return await pdfDoc.embedJpg(bytes);
  }

  throw new Error(
    `Unsupported replacement image type "${mime}". Only PNG and JPEG images can be embedded.`
  );
}

function isImageEditActive(edit: ExistingImageEdit): boolean {
  if (edit.isDeleted || edit.replacementDataUrl) return true;
  const orig = edit.originalImage.bounds;
  const curr = edit.currentBounds;
  return (
    Math.abs(curr.x - orig.x) > 0.05 ||
    Math.abs(curr.y - orig.y) > 0.05 ||
    Math.abs(curr.width - orig.width) > 0.05 ||
    Math.abs(curr.height - orig.height) > 0.05
  );
}

function collectReferencedDoKeysRecursive(
  rawText: string,
  resources: PDFDict | undefined,
  outKeys: Set<string>,
  visited: Set<PDFStream> = new Set()
): void {
  const parsed = parseContentStream(rawText);
  const subtypes = getXObjectSubtypesFromResources(resources);

  for (const op of parsed.operators) {
    if (op.operator !== "Do" || op.operands.length < 1) continue;
    const tok = op.operands[0];
    const key = tok.type === "name" ? String(tok.value) : tok.raw.replace(/^\//, "");
    outKeys.add(key);

    if (subtypes.get(key) === "Form" && resources) {
      const entry = resolveXObjectEntry(resources, key);
      if (entry && entry.subtype === "Form" && !visited.has(entry.stream)) {
        visited.add(entry.stream);
        try {
          const childRes =
            entry.stream.dict.lookupMaybe(PDFName.of("Resources"), PDFDict) ??
            resources;
          const childRaw = bytesToLatin1(decodePdfStreamBytes(entry.stream));
          collectReferencedDoKeysRecursive(childRaw, childRes, outKeys, visited);
        } finally {
          visited.delete(entry.stream);
        }
      }
    }
  }
}

function pruneUnreferencedImageKeys(
  pageLeaf: PDFPageLeaf,
  pageRawText: string,
  candidates: Array<{ resourcesDict: PDFDict; imageKey: string }>
): void {
  if (candidates.length === 0) return;

  // Compute all keys still referenced anywhere on the page (top-level or nested Forms)
  const stillReferenced = new Set<string>();
  collectReferencedDoKeysRecursive(
    pageRawText,
    pageLeaf.Resources(),
    stillReferenced
  );

  for (const { resourcesDict, imageKey } of candidates) {
    if (stillReferenced.has(imageKey)) continue;
    const xObjDict = resourcesDict.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!xObjDict) continue;
    const entry = resolveXObjectEntry(resourcesDict, imageKey);
    if (entry && entry.subtype === "Image") {
      xObjDict.delete(PDFName.of(imageKey));
    }
  }
}

/**
 * Applies existing PDF image deletions, moves, resizes, and image replacements
 * directly onto a PDFPage's content stream (and enclosing Form XObjects).
 */
export async function applyImageEditsToPageAsync(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageImageEdits: ExistingImageEdit[]
): Promise<TextEditResult> {
  const activeEdits = pageImageEdits.filter(isImageEditActive);
  if (activeEdits.length === 0) {
    return {
      success: true,
      appliedEditsCount: 0,
      warnings: [],
      errors: [],
    };
  }

  const pageIndex = activeEdits[0].pageIndex;
  const cropBoxOffset = getPageCropBoxOffset(page.node);

  // Extract all painted image ops BEFORE any patching so occurrence indices remain exact
  const { imageOps } = extractPageImagesFromLeaf(page.node, pageIndex);
  const opsByOccurrence = new Map<number, ExtractedStreamImageOp>();
  for (const op of imageOps) {
    opsByOccurrence.set(op.occurrenceIndex, op);
  }

  const session = new PageStreamSession(pdfDoc, page);
  const patchesByStreamKey = new Map<
    string,
    { handle: StreamTargetHandle; patches: StreamPatch[] }
  >();
  const embeddedCache = new Map<string, PDFImage>();
  const cleanupCandidates: Array<{ resourcesDict: PDFDict; imageKey: string }> =
    [];

  let appliedCount = 0;
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const edit of activeEdits) {
    let targetOp = opsByOccurrence.get(edit.originalImage.occurrenceIndex);
    if (!targetOp) {
      targetOp = imageOps.find(
        (op) =>
          op.imageKey === edit.originalImage.imageKey &&
          Math.abs(op.bounds.x - edit.originalImage.bounds.x) < 2 &&
          Math.abs(op.bounds.y - edit.originalImage.bounds.y) < 2
      );
    }

    if (!targetOp) {
      errors.push(
        `Could not locate embedded image "${edit.originalImage.imageKey}" in page content stream.`
      );
      continue;
    }

    const handle = session.resolveTargetStream(
      targetOp.streamPath,
      targetOp.formDoOpIndices
    );
    if (!handle) {
      errors.push(
        `Could not resolve enclosing Form XObject for image "${edit.originalImage.imageKey}".`
      );
      continue;
    }

    const parsed = parseContentStream(handle.rawText);
    const startAst = parsed.operators[targetOp.startOpIndex];
    const endAst = parsed.operators[targetOp.operatorIndex];
    if (!startAst || !endAst) {
      errors.push(
        `Content stream operator mismatch for image "${edit.originalImage.imageKey}".`
      );
      continue;
    }

    const spanStart = startAst.startOffset;
    const spanEnd = endAst.endOffset;

    let bucket = patchesByStreamKey.get(handle.cacheKey);
    if (!bucket) {
      bucket = { handle, patches: [] };
      patchesByStreamKey.set(handle.cacheKey, bucket);
    }

    if (edit.isDeleted) {
      bucket.patches.push({
        startOffset: spanStart,
        endOffset: spanEnd,
        replacement: "",
      });
      if (!targetOp.isInlineImage) {
        cleanupCandidates.push({
          resourcesDict: handle.resourcesDict,
          imageKey: targetOp.imageKey,
        });
      }
      appliedCount++;
      continue;
    }

    // Move, Resize, and/or Replace Image
    const [a, b, c, d] = targetOp.ctmBefore;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-8) {
      errors.push(
        `Cannot transform image "${edit.originalImage.imageKey}" because its transformation matrix is singular.`
      );
      continue;
    }

    const rawX = edit.currentBounds.x + cropBoxOffset.x;
    const rawY = edit.currentBounds.y + cropBoxOffset.y;
    const targetW = Math.max(2, edit.currentBounds.width);
    const targetH = Math.max(2, edit.currentBounds.height);

    let targetImageKey = targetOp.imageKey;
    let targetPageMatrix: Matrix2D;

    if (edit.replacementDataUrl) {
      try {
        let embedded = embeddedCache.get(edit.replacementDataUrl);
        if (!embedded) {
          embedded = await embedImageDataUrl(pdfDoc, edit.replacementDataUrl);
          embeddedCache.set(edit.replacementDataUrl, embedded);
        }

        targetImageKey = registerResourceInResourcesDict(
          handle.resourcesDict,
          pdfDoc.context,
          "XObject",
          "ImEdit",
          embedded.ref
        );
        // Newly uploaded images render upright directly into [rawX, rawY, targetW, targetH]
        targetPageMatrix = [targetW, 0, 0, targetH, rawX, rawY];

        if (!targetOp.isInlineImage) {
          cleanupCandidates.push({
            resourcesDict: handle.resourcesDict,
            imageKey: targetOp.imageKey,
          });
        }
      } catch (err: unknown) {
        const e = err as { message?: string };
        errors.push(
          e?.message ||
            `Failed to embed replacement image for "${edit.originalImage.imageKey}".`
        );
        continue;
      }
    } else {
      const origRawX = targetOp.bounds.x + cropBoxOffset.x;
      const origRawY = targetOp.bounds.y + cropBoxOffset.y;
      const origW = Math.max(1e-4, targetOp.bounds.width);
      const origH = Math.max(1e-4, targetOp.bounds.height);

      const sx = targetW / origW;
      const sy = targetH / origH;
      const remap: Matrix2D = [
        sx,
        0,
        0,
        sy,
        rawX - origRawX * sx,
        rawY - origRawY * sy,
      ];
      targetPageMatrix = multiplyMatrices(targetOp.ctmBefore, remap);
    }

    const invCtmBefore = invertAffineMatrix(targetOp.ctmBefore);
    const deltaMatrix = multiplyMatrices(targetPageMatrix, invCtmBefore);
    const cmLine = `${deltaMatrix.map(formatPdfNumber).join(" ")} cm`;

    const replacement =
      targetOp.isInlineImage && !edit.replacementDataUrl
        ? `q\n${cmLine}\n${handle.rawText.slice(spanStart, spanEnd)}\nQ`
        : `q\n${cmLine}\n/${targetImageKey} Do\nQ`;

    bucket.patches.push({
      startOffset: spanStart,
      endOffset: spanEnd,
      replacement,
    });

    handle.expandBBoxIfForm(
      { x: rawX, y: rawY, width: targetW, height: targetH },
      targetOp.outerCtm
    );
    appliedCount++;
  }

  for (const { handle, patches } of patchesByStreamKey.values()) {
    if (patches.length > 0) {
      const nextRaw = applyStreamPatches(handle.rawText, patches);
      handle.updateRawText(nextRaw);
    }
  }

  // Commit streams first so recursive XObject reference checks see final Do ops
  session.flush();

  if (appliedCount > 0 && cleanupCandidates.length > 0) {
    pruneUnreferencedImageKeys(
      page.node,
      session.getPageRawText(),
      cleanupCandidates
    );
  }

  return {
    success: errors.length === 0,
    appliedEditsCount: appliedCount,
    warnings,
    errors,
  };
}
