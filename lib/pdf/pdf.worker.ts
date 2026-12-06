/// <reference lib="webworker" />

import {
  analyzePageContent,
  buildSinglePagePreviewPdf,
} from "@/lib/pdf/editing-engine";
import { exportModifiedPDF } from "@/lib/pdf/export-pdf";
import {
  getRegisteredCustomFontById,
  registerCustomFont,
} from "@/lib/pdf/font-manager";
import { mergePDFDocuments } from "@/lib/pdf/tools";
import type {
  CustomFontTransferItem,
  PdfWorkerRequest,
  PdfWorkerResponse,
} from "@/lib/pdf/pdf-worker.types";

function postMsg(message: PdfWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

function hydrateCustomFonts(items: CustomFontTransferItem[] | undefined): void {
  if (!items || items.length === 0) return;
  for (const item of items) {
    if (!getRegisteredCustomFontById(item.id)) {
      registerCustomFont(item.name, item.bytes, item.id);
    }
  }
}

self.onmessage = async (event: MessageEvent<PdfWorkerRequest>) => {
  const req = event.data;
  if (!req || !req.id) return;

  const report = (progress: number, stage?: string) => {
    postMsg({ type: "progress", id: req.id, progress, stage });
  };

  try {
    let result: unknown;

    switch (req.action) {
      case "analyzePageContent": {
        report(0.2, "Analyzing PDF page streams");
        result = await analyzePageContent(
          req.payload.rawBytes,
          req.payload.pageIndex,
          req.payload.blocks
        );
        report(1, "Analysis complete");
        break;
      }

      case "buildSinglePagePreviewPdf": {
        report(0.15, "Loading fonts & preparing preview");
        hydrateCustomFonts(req.payload.customFonts);
        report(0.45, "Rebuilding preview page");
        result = await buildSinglePagePreviewPdf(
          req.payload.originalBytes,
          req.payload.pageIndex,
          req.payload.pageTextEdits,
          req.payload.rotation,
          req.payload.pageImageEdits
        );
        report(1, "Preview ready");
        break;
      }

      case "exportModifiedPDF": {
        report(0.15, "Preparing fonts & source document");
        hydrateCustomFonts(req.payload.customFonts);
        report(0.5, "Applying edits & writing PDF");
        result = await exportModifiedPDF(req.payload.options);
        report(1, "Export complete");
        break;
      }

      case "mergePDFDocuments": {
        report(0.2, "Merging PDF documents");
        result = await mergePDFDocuments(req.payload.items);
        report(1, "Merge complete");
        break;
      }
    }

    const transfer: Transferable[] =
      result instanceof Uint8Array ? [result.buffer] : [];
    postMsg({ type: "success", id: req.id, result }, transfer);
  } catch (err: unknown) {
    const e = err as { message?: string };
    postMsg({
      type: "error",
      id: req.id,
      error: e?.message || "PDF worker operation failed.",
    });
  }
};
