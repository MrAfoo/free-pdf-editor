import {
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFPage,
  PDFRef,
} from "pdf-lib";
import {
  bytesToLatin1,
  extractPageContentStreamBytes,
  parseContentStream,
} from "./content-stream-parser";
import { applyStreamPatches, writePageContentStream } from "./content-stream-writer";
import {
  buildFlateRawStreamWithDict,
  decodePdfStreamBytes,
  ensureIsolatedResourcesDict,
  ensurePageMutableResources,
  expandFormBBoxForPageRect,
  registerResourceInResourcesDict,
  resolveXObjectEntry,
} from "./form-xobject-utils";
import { Matrix2D } from "./types";

export interface StreamTargetHandle {
  isPageStream: boolean;
  cacheKey: string;
  rawText: string;
  resourcesDict: PDFDict;
  formDict?: PDFDict;
  updateRawText: (nextRawText: string) => void;
  expandBBoxIfForm: (
    rawPageRect: { x: number; y: number; width: number; height: number },
    entryCtm: Matrix2D
  ) => void;
}

interface InternalFormHandle {
  ref: PDFRef;
  formDict: PDFDict;
  resourcesDict: PDFDict;
  rawText: string;
  dirty: boolean;
}

/**
 * Manages safe, non-overlapping isolation and mutation of a page's top-level
 * content stream and any nested Form XObject (`Subtype /Form`) streams during
 * a single preview or export pass.
 */
export class PageStreamSession {
  readonly pdfDoc: PDFDocument;
  readonly context: PDFContext;
  readonly page: PDFPage;

  private pageRawText: string;
  private pageDirty = false;
  private pageResources: PDFDict | null = null;
  private readonly formHandles = new Map<string, InternalFormHandle>();
  private readonly keyRemapByCacheKey = new Map<string, string>();

  constructor(pdfDoc: PDFDocument, page: PDFPage) {
    this.pdfDoc = pdfDoc;
    this.context = pdfDoc.context;
    this.page = page;
    this.pageRawText = bytesToLatin1(extractPageContentStreamBytes(page.node));
  }

  getPageRawText(): string {
    return this.pageRawText;
  }

  getPageResources(): PDFDict {
    if (!this.pageResources) {
      this.pageResources = ensurePageMutableResources(this.page.node);
    }
    return this.pageResources;
  }

  getPageStreamHandle(): StreamTargetHandle {
    const resourcesDict = this.getPageResources();
    return {
      isPageStream: true,
      cacheKey: "",
      rawText: this.pageRawText,
      resourcesDict,
      updateRawText: (nextRawText: string) => {
        this.pageRawText = nextRawText;
        this.pageDirty = true;
      },
      expandBBoxIfForm: () => {
        // Page streams do not carry Form XObject /BBox clipping dictionaries.
      },
    };
  }

  /**
   * Resolves (and clones if not yet isolated) the Form XObject chain identified by
   * `streamPath` and `formDoOpIndices`. Returns null if the Form XObject cannot be resolved.
   */
  resolveTargetStream(
    streamPath: string[] = [],
    formDoOpIndices: number[] = []
  ): StreamTargetHandle | null {
    if (streamPath.length === 0) {
      return this.getPageStreamHandle();
    }

    let parentResources = this.getPageResources();
    let parentRawText = this.pageRawText;
    let commitParentRaw = (nextRaw: string) => {
      this.pageRawText = nextRaw;
      this.pageDirty = true;
    };
    let prevCacheKey = "";
    let currentHandle: InternalFormHandle | null = null;

    for (let depth = 0; depth < streamPath.length; depth++) {
      const requestedKey = streamPath[depth];
      const doOpIndex = formDoOpIndices[depth] ?? -1;
      const singleCacheKey = `${prevCacheKey}/${requestedKey}`;
      const indexedCacheKey = `${prevCacheKey}/${requestedKey}#${doOpIndex}`;

      // Check already-isolated handle cache (exact occurrence first, then shared key)
      const cachedExact = this.formHandles.get(indexedCacheKey);
      const cachedSingle = this.formHandles.get(singleCacheKey);
      const cached = cachedExact ?? cachedSingle;

      if (cached) {
        currentHandle = cached;
        prevCacheKey = cachedExact ? indexedCacheKey : singleCacheKey;
        parentResources = cached.resourcesDict;
        parentRawText = cached.rawText;
        commitParentRaw = (nextRaw: string) => {
          cached.rawText = nextRaw;
          cached.dirty = true;
        };
        continue;
      }

      // Inspect parent stream to see if this key is invoked multiple times
      const parsedParent = parseContentStream(parentRawText);
      const matchingDoOps = parsedParent.operators.filter((op) => {
        if (op.operator !== "Do" || op.operands.length < 1) return false;
        const tok = op.operands[0];
        const opKey =
          tok.type === "name" ? String(tok.value) : tok.raw.replace(/^\//, "");
        return opKey === requestedKey;
      });

      const targetDoOp =
        (doOpIndex >= 0 &&
        parsedParent.operators[doOpIndex]?.operator === "Do"
          ? parsedParent.operators[doOpIndex]
          : undefined) ?? matchingDoOps[0];

      const effectiveKey = this.keyRemapByCacheKey.get(indexedCacheKey) ?? requestedKey;
      const entry = resolveXObjectEntry(parentResources, effectiveKey);
      if (!entry || entry.subtype !== "Form") {
        return null;
      }

      // Clone Form XObject dictionary, stream bytes, and resources so edits never
      // bleed into other pages or duplicate Do stamps.
      const formRaw = bytesToLatin1(decodePdfStreamBytes(entry.stream));
      const origFormRes = entry.stream.dict.lookupMaybe(
        PDFName.of("Resources"),
        PDFDict
      );
      const clonedResources = ensureIsolatedResourcesDict(
        this.context,
        origFormRes,
        parentResources
      );
      const clonedFormStream = buildFlateRawStreamWithDict(
        this.context,
        entry.stream.dict,
        formRaw
      );
      clonedFormStream.dict.set(PDFName.of("Resources"), clonedResources);
      const clonedRef = this.context.register(clonedFormStream);

      let parentXObjDict = parentResources.lookupMaybe(
        PDFName.of("XObject"),
        PDFDict
      );
      if (!parentXObjDict) {
        parentXObjDict = PDFDict.withContext(this.context);
        parentResources.set(PDFName.of("XObject"), parentXObjDict);
      }

      const isMultiInvocation = matchingDoOps.length > 1 && targetDoOp && targetDoOp.operands.length >= 1;
      let cacheKeyToStore = singleCacheKey;

      if (isMultiInvocation && targetDoOp) {
        const nameTok = targetDoOp.operands[0];
        const uniqueKey = registerResourceInResourcesDict(
          parentResources,
          this.context,
          "XObject",
          `${requestedKey}_e${targetDoOp.index}`,
          clonedRef
        );
        const patchedParent = applyStreamPatches(parentRawText, [
          {
            startOffset: nameTok.startOffset,
            endOffset: nameTok.endOffset,
            replacement: `/${uniqueKey}`,
          },
        ]);
        commitParentRaw(patchedParent);
        cacheKeyToStore = indexedCacheKey;
        this.keyRemapByCacheKey.set(indexedCacheKey, uniqueKey);
      } else {
        parentXObjDict.set(PDFName.of(effectiveKey), clonedRef);
      }

      const handle: InternalFormHandle = {
        ref: clonedRef,
        formDict: clonedFormStream.dict,
        resourcesDict: clonedResources,
        rawText: formRaw,
        dirty: true,
      };
      this.formHandles.set(cacheKeyToStore, handle);
      const remappedKey = this.keyRemapByCacheKey.get(indexedCacheKey);
      if (remappedKey) {
        this.formHandles.set(`${prevCacheKey}/${remappedKey}`, handle);
      }

      currentHandle = handle;
      prevCacheKey = cacheKeyToStore;
      parentResources = clonedResources;
      parentRawText = handle.rawText;
      commitParentRaw = (nextRaw: string) => {
        handle.rawText = nextRaw;
        handle.dirty = true;
      };
    }

    if (!currentHandle) return null;
    const finalHandle = currentHandle;

    return {
      isPageStream: false,
      cacheKey: prevCacheKey,
      rawText: finalHandle.rawText,
      resourcesDict: finalHandle.resourcesDict,
      formDict: finalHandle.formDict,
      updateRawText: (nextRawText: string) => {
        finalHandle.rawText = nextRawText;
        finalHandle.dirty = true;
      },
      expandBBoxIfForm: (
        rawPageRect: { x: number; y: number; width: number; height: number },
        entryCtm: Matrix2D
      ) => {
        expandFormBBoxForPageRect(finalHandle.formDict, rawPageRect, entryCtm);
        finalHandle.dirty = true;
      },
    };
  }

  /**
   * Synchronizes any dirty isolated Form XObject streams back to PDFContext so
   * subsequent stream extraction sees up-to-date operators and dictionaries.
   */
  syncFormsToContext(): void {
    for (const handle of this.formHandles.values()) {
      if (handle.dirty) {
        const updatedStream = buildFlateRawStreamWithDict(
          this.context,
          handle.formDict,
          handle.rawText
        );
        this.context.assign(handle.ref, updatedStream);
        handle.dirty = false;
      }
    }
  }

  /**
   * Commits all modified Form XObject streams and page content streams back to pdfDoc.
   */
  flush(): void {
    this.syncFormsToContext();

    if (this.pageDirty) {
      writePageContentStream(this.pdfDoc, this.page, this.pageRawText);
      this.pageDirty = false;
    }
  }
}
