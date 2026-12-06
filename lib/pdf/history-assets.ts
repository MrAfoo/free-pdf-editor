import type {
  Annotation,
  ExistingImageEdit,
  ExistingTextEdit,
  ImageAnnotation,
  PDFPageInfo,
} from "@/types/pdf";
import type { FormEdits } from "@/lib/pdf/form-fields";

export interface ImageAssetStore {
  idToUrl: Map<string, string>;
  urlToId: Map<string, string>;
  nextSeq: number;
}

export interface HydratedEditorHistorySnapshot {
  pages: PDFPageInfo[];
  annotations: Annotation[];
  textEdits: ExistingTextEdit[];
  imageEdits: ExistingImageEdit[];
  formEdits?: FormEdits;
}

export type DehydratedImageAnnotation = Omit<ImageAnnotation, "imageDataUrl"> & {
  imageAssetId?: string;
  imageDataUrl?: string;
};

export type DehydratedExistingImageEdit = Omit<
  ExistingImageEdit,
  "replacementDataUrl"
> & {
  replacementAssetId?: string;
  replacementDataUrl?: string;
};

export interface DehydratedEditorHistorySnapshot {
  pages: PDFPageInfo[];
  annotations: Array<
    Exclude<Annotation, ImageAnnotation> | DehydratedImageAnnotation
  >;
  textEdits: ExistingTextEdit[];
  imageEdits: DehydratedExistingImageEdit[];
  formEdits?: FormEdits;
}

export function createImageAssetStore(): ImageAssetStore {
  return {
    idToUrl: new Map(),
    urlToId: new Map(),
    nextSeq: 0,
  };
}

export function clearImageAssetStore(store: ImageAssetStore): void {
  store.idToUrl.clear();
  store.urlToId.clear();
  store.nextSeq = 0;
}

/**
 * Registers an image data URL in the deduplicated asset table and returns its stable asset ID.
 */
export function registerImageAsset(
  store: ImageAssetStore,
  dataUrl: string
): string {
  const existing = store.urlToId.get(dataUrl);
  if (existing) {
    return existing;
  }
  const id = `img_asset_${++store.nextSeq}`;
  store.urlToId.set(dataUrl, id);
  store.idToUrl.set(id, dataUrl);
  return id;
}

/**
 * Replaces embedded image data URLs in a history snapshot with lightweight asset IDs
 * so repeated Undo/Redo snapshots never duplicate large base64 payloads.
 */
export function dehydrateHistorySnapshot(
  snapshot: HydratedEditorHistorySnapshot,
  store: ImageAssetStore
): DehydratedEditorHistorySnapshot {
  const dehydratedAnnotations = snapshot.annotations.map((annot) => {
    if (annot.type !== "image" || !annot.imageDataUrl) {
      return annot;
    }
    const { imageDataUrl, ...rest } = annot;
    const imageAssetId = registerImageAsset(store, imageDataUrl);
    return {
      ...rest,
      imageAssetId,
    };
  });

  const dehydratedImageEdits = snapshot.imageEdits.map((edit) => {
    if (!edit.replacementDataUrl) {
      return edit;
    }
    const { replacementDataUrl, ...rest } = edit;
    const replacementAssetId = registerImageAsset(store, replacementDataUrl);
    return {
      ...rest,
      replacementAssetId,
    };
  });

  return {
    pages: snapshot.pages,
    annotations: dehydratedAnnotations,
    textEdits: snapshot.textEdits,
    imageEdits: dehydratedImageEdits,
    ...(snapshot.formEdits && { formEdits: snapshot.formEdits }),
  };
}

/**
 * Restores full image data URLs from the asset store when applying an Undo/Redo snapshot.
 */
export function rehydrateHistorySnapshot(
  snapshot: DehydratedEditorHistorySnapshot,
  store: ImageAssetStore
): HydratedEditorHistorySnapshot {
  const rehydratedAnnotations: Annotation[] = snapshot.annotations.map(
    (annot) => {
      if (annot.type !== "image") {
        return annot;
      }
      const imgAnnot = annot as DehydratedImageAnnotation;
      const resolvedUrl = imgAnnot.imageAssetId
        ? store.idToUrl.get(imgAnnot.imageAssetId) ?? imgAnnot.imageDataUrl ?? ""
        : imgAnnot.imageDataUrl ?? "";
      const rest = { ...imgAnnot };
      delete rest.imageAssetId;
      return {
        ...(rest as Omit<ImageAnnotation, "imageDataUrl">),
        imageDataUrl: resolvedUrl,
      };
    }
  );

  const rehydratedImageEdits: ExistingImageEdit[] = snapshot.imageEdits.map(
    (edit) => {
      if (!edit.replacementAssetId) {
        return edit as ExistingImageEdit;
      }
      const resolvedUrl =
        store.idToUrl.get(edit.replacementAssetId) ?? edit.replacementDataUrl;
      const rest = { ...edit };
      delete rest.replacementAssetId;
      return {
        ...(rest as Omit<ExistingImageEdit, "replacementDataUrl">),
        ...(resolvedUrl ? { replacementDataUrl: resolvedUrl } : {}),
      };
    }
  );

  return {
    pages: snapshot.pages,
    annotations: rehydratedAnnotations,
    textEdits: snapshot.textEdits,
    imageEdits: rehydratedImageEdits,
    ...(snapshot.formEdits && { formEdits: snapshot.formEdits }),
  };
}
