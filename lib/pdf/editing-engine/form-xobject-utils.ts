import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from "pdf-lib";
import { Matrix2D } from "./types";

/**
 * Decodes any PDFStream into raw uncompressed bytes.
 */
export function decodePdfStreamBytes(stream: PDFStream): Uint8Array {
  if (stream instanceof PDFRawStream) {
    return decodePDFRawStream(stream).decode();
  }
  if (
    "getUnencodedContents" in stream &&
    typeof (stream as { getUnencodedContents?: () => Uint8Array })
      .getUnencodedContents === "function"
  ) {
    return (
      stream as { getUnencodedContents: () => Uint8Array }
    ).getUnencodedContents();
  }
  return stream.getContents();
}

/**
 * Reads a 6-number 2D affine matrix (defaulting to identity) from a PDFDict key.
 */
export function readMatrixFromDict(
  dict: PDFDict | undefined,
  keyName: string = "Matrix"
): Matrix2D {
  if (!dict) return [1, 0, 0, 1, 0, 0];
  const arr = dict.lookupMaybe(PDFName.of(keyName), PDFArray);
  if (!arr || arr.size() < 6) {
    return [1, 0, 0, 1, 0, 0];
  }
  const nums: number[] = [];
  for (let i = 0; i < 6; i++) {
    const val = arr.lookup(i);
    if (val instanceof PDFNumber) {
      nums.push(val.asNumber());
    } else {
      return [1, 0, 0, 1, 0, 0];
    }
  }
  return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
}

/**
 * Computes the inverse of an affine Matrix2D [a, b, c, d, e, f].
 */
export function invertAffineMatrix(m: Matrix2D): Matrix2D {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-8) {
    return [1, 0, 0, 1, 0, 0];
  }
  const invDet = 1 / det;
  return [
    d * invDet,
    -b * invDet,
    -c * invDet,
    a * invDet,
    (c * f - d * e) * invDet,
    (b * e - a * f) * invDet,
  ];
}

function transformPoint(x: number, y: number, m: Matrix2D): { x: number; y: number } {
  return {
    x: x * m[0] + y * m[2] + m[4],
    y: x * m[1] + y * m[3] + m[5],
  };
}

/**
 * Expands a Form XObject's /BBox in Form-local coordinates so moved or enlarged
 * content in raw page space will not be clipped on render/export.
 */
export function expandFormBBoxForPageRect(
  formDict: PDFDict,
  rawPageRect: { x: number; y: number; width: number; height: number },
  entryCtm: Matrix2D
): void {
  const bboxArr = formDict.lookupMaybe(PDFName.of("BBox"), PDFArray);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  if (bboxArr && bboxArr.size() >= 4) {
    const x0 = bboxArr.lookupMaybe(0, PDFNumber)?.asNumber() ?? 0;
    const y0 = bboxArr.lookupMaybe(1, PDFNumber)?.asNumber() ?? 0;
    const x1 = bboxArr.lookupMaybe(2, PDFNumber)?.asNumber() ?? 0;
    const y1 = bboxArr.lookupMaybe(3, PDFNumber)?.asNumber() ?? 0;
    minX = Math.min(x0, x1);
    minY = Math.min(y0, y1);
    maxX = Math.max(x0, x1);
    maxY = Math.max(y0, y1);
  }

  const invCtm = invertAffineMatrix(entryCtm);
  const corners = [
    transformPoint(rawPageRect.x, rawPageRect.y, invCtm),
    transformPoint(rawPageRect.x + rawPageRect.width, rawPageRect.y, invCtm),
    transformPoint(rawPageRect.x, rawPageRect.y + rawPageRect.height, invCtm),
    transformPoint(
      rawPageRect.x + rawPageRect.width,
      rawPageRect.y + rawPageRect.height,
      invCtm
    ),
  ];

  // Add slight 4pt padding so anti-aliased outlines/descenders never clip
  const pad = 4;
  for (const pt of corners) {
    minX = Math.min(minX, pt.x - pad);
    minY = Math.min(minY, pt.y - pad);
    maxX = Math.max(maxX, pt.x + pad);
    maxY = Math.max(maxY, pt.y + pad);
  }

  if (
    Number.isFinite(minX) &&
    Number.isFinite(minY) &&
    Number.isFinite(maxX) &&
    Number.isFinite(maxY)
  ) {
    const nextBBox = formDict.context.obj([
      Number(minX.toFixed(2)),
      Number(minY.toFixed(2)),
      Number(maxX.toFixed(2)),
      Number(maxY.toFixed(2)),
    ]);
    formDict.set(PDFName.of("BBox"), nextBBox);
  }
}

/**
 * Resolves an /XObject entry from a /Resources dictionary.
 */
export function resolveXObjectEntry(
  resources: PDFDict | undefined,
  keyName: string
): { stream: PDFStream; subtype: string } | null {
  if (!resources) return null;
  const xObjDict = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!xObjDict) return null;
  const stream = xObjDict.lookupMaybe(PDFName.of(keyName), PDFStream);
  if (!stream) return null;
  const subtype =
    stream.dict
      .lookupMaybe(PDFName.of("Subtype"), PDFName)
      ?.decodeText()
      .replace(/^\//, "") ?? "";
  return { stream, subtype };
}

/**
 * Lists all XObject subtypes present in a /Resources dictionary.
 */
export function getXObjectSubtypesFromResources(
  resources: PDFDict | undefined
): Map<string, string> {
  const map = new Map<string, string>();
  if (!resources) return map;
  const xObjDict = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!xObjDict) return map;

  for (const [k, v] of xObjDict.entries()) {
    const keyName = k.decodeText().replace(/^\//, "");
    const xObj = xObjDict.context.lookupMaybe(v, PDFStream);
    if (xObj) {
      const subtype = xObj.dict
        .lookupMaybe(PDFName.of("Subtype"), PDFName)
        ?.decodeText()
        .replace(/^\//, "");
      if (subtype) {
        map.set(keyName, subtype);
      }
    }
  }
  return map;
}

function cloneDictShallow(
  context: PDFContext,
  source: PDFDict | undefined,
  excludeKeys: Set<string> = new Set()
): PDFDict {
  const cloned = PDFDict.withContext(context);
  if (!source) return cloned;
  for (const [k, v] of source.entries()) {
    const cleanKey = k.decodeText().replace(/^\//, "");
    if (!excludeKeys.has(cleanKey)) {
      cloned.set(k, v);
    }
  }
  return cloned;
}

/**
 * Ensures a Form or Page /Resources dictionary has isolated mutable sub-dicts
 * for /Font and /XObject so mutations never leak across shared pages or XObjects.
 */
export function ensureIsolatedResourcesDict(
  context: PDFContext,
  sourceResources: PDFDict | undefined,
  fallbackResources?: PDFDict | undefined
): PDFDict {
  const resClone = cloneDictShallow(context, sourceResources ?? fallbackResources);

  for (const category of ["Font", "XObject"] as const) {
    const localSub = sourceResources?.lookupMaybe(PDFName.of(category), PDFDict);
    const inheritedSub = fallbackResources?.lookupMaybe(
      PDFName.of(category),
      PDFDict
    );
    const merged = cloneDictShallow(context, inheritedSub);
    if (localSub) {
      for (const [k, v] of localSub.entries()) {
        merged.set(k, v);
      }
    }
    if (merged.entries().length > 0) {
      resClone.set(PDFName.of(category), merged);
    }
  }

  return resClone;
}

/**
 * Ensures a /Resources dict contains a direct mutable sub-dict for /Font or /XObject
 * and registers a reference under a unique resource key.
 */
export function registerResourceInResourcesDict(
  resourcesDict: PDFDict,
  context: PDFContext,
  category: "Font" | "XObject",
  preferredPrefix: string,
  ref: PDFRef
): string {
  let subDict = resourcesDict.lookupMaybe(PDFName.of(category), PDFDict);
  if (!subDict) {
    subDict = PDFDict.withContext(context);
    resourcesDict.set(PDFName.of(category), subDict);
  }

  const existingKeys = new Set<string>();
  for (const [k] of subDict.entries()) {
    existingKeys.add(k.decodeText().replace(/^\//, ""));
  }

  const sanitized = preferredPrefix.replace(/[^A-Za-z0-9_-]/g, "") || "Res";
  let key = sanitized;
  let counter = 1;
  while (existingKeys.has(key)) {
    key = `${sanitized}_${counter++}`;
  }

  subDict.set(PDFName.of(key), ref);
  return key;
}

/**
 * Ensures page.node has direct mutable /Resources, /Font, and /XObject dicts,
 * returning the page's /Resources dictionary.
 */
export function ensurePageMutableResources(pageLeaf: PDFPageLeaf): PDFDict {
  const context = pageLeaf.context;
  let resources = pageLeaf.Resources();
  if (!resources) {
    resources = PDFDict.withContext(context);
    pageLeaf.set(PDFName.of("Resources"), resources);
  } else if (
    pageLeaf.get(PDFName.of("Resources")) instanceof PDFRef ||
    resources.get(PDFName.of("XObject")) instanceof PDFRef ||
    resources.get(PDFName.of("Font")) instanceof PDFRef
  ) {
    // Isolate any shared indirect Resources / Font / XObject dicts onto this page leaf
    resources = ensureIsolatedResourcesDict(context, resources);
    pageLeaf.set(PDFName.of("Resources"), resources);
  }
  return resources;
}

/**
 * Creates an updated Flate-encoded PDFRawStream while preserving a Form XObject's
 * cloned dictionary attributes (/Type, /Subtype, /BBox, /Matrix, /Resources, etc.).
 */
export function buildFlateRawStreamWithDict(
  context: PDFContext,
  sourceDict: PDFDict,
  rawText: string
): PDFRawStream {
  const deflated = context.flateStream(rawText);
  const newDict = cloneDictShallow(
    context,
    sourceDict,
    new Set(["Length", "Filter", "DecodeParms"])
  );
  newDict.set(PDFName.of("Type"), PDFName.of("XObject"));
  newDict.set(PDFName.of("Subtype"), PDFName.of("Form"));
  newDict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
  return PDFRawStream.of(newDict, deflated.contents);
}
