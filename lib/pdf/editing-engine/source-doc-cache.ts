import { PDFDocument } from "pdf-lib";

let cachedBytesRef: Uint8Array | null = null;
let cachedByteLength = -1;
let cachedDocPromise: Promise<PDFDocument> | null = null;
let cacheMisses = 0;
let cacheHits = 0;

/**
 * Returns a cached parsed `PDFDocument` for `bytes` when the exact `Uint8Array`
 * reference is reused across repeated page analyses and live preview rebuilds.
 * Automatically invalidates when `bytes` changes (keeping only one document cached).
 */
export function getCachedSourcePdfDocument(
  bytes: Uint8Array
): Promise<PDFDocument> {
  if (
    cachedDocPromise &&
    cachedBytesRef === bytes &&
    cachedByteLength === bytes.byteLength
  ) {
    cacheHits += 1;
    return cachedDocPromise;
  }

  cacheMisses += 1;
  cachedBytesRef = bytes;
  cachedByteLength = bytes.byteLength;

  const promise = PDFDocument.load(bytes, { ignoreEncryption: false }).catch(
    (err) => {
      if (cachedBytesRef === bytes && cachedDocPromise === promise) {
        cachedBytesRef = null;
        cachedByteLength = -1;
        cachedDocPromise = null;
      }
      throw err;
    }
  );

  cachedDocPromise = promise;
  return promise;
}

export function clearSourcePdfDocumentCache(): void {
  cachedBytesRef = null;
  cachedByteLength = -1;
  cachedDocPromise = null;
}

export function getSourcePdfCacheStats(): { misses: number; hits: number } {
  return { misses: cacheMisses, hits: cacheHits };
}

export function resetSourcePdfCacheStats(): void {
  cacheMisses = 0;
  cacheHits = 0;
}
