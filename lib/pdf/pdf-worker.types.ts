import type {
  ExistingImageEdit,
  ExistingTextEdit,
  PDFTextBlock,
} from "@/types/pdf";
import type { ExportPdfOptions } from "@/lib/pdf/export-pdf";
import type { MergeInputItem } from "@/lib/pdf/tools";

export interface CustomFontTransferItem {
  id: string;
  name: string;
  bytes: Uint8Array;
}

export type PdfWorkerRequest =
  | {
      id: string;
      action: "analyzePageContent";
      payload: {
        rawBytes: Uint8Array;
        pageIndex: number;
        blocks: PDFTextBlock[];
      };
    }
  | {
      id: string;
      action: "buildSinglePagePreviewPdf";
      payload: {
        originalBytes: Uint8Array;
        pageIndex: number;
        pageTextEdits: ExistingTextEdit[];
        rotation: number;
        pageImageEdits: ExistingImageEdit[];
        customFonts: CustomFontTransferItem[];
      };
    }
  | {
      id: string;
      action: "exportModifiedPDF";
      payload: {
        options: ExportPdfOptions;
        customFonts: CustomFontTransferItem[];
      };
    }
  | {
      id: string;
      action: "mergePDFDocuments";
      payload: {
        items: MergeInputItem[];
      };
    };

export type PdfWorkerProgressCallback = (
  progress: number,
  stage?: string
) => void;

export type PdfWorkerResponse =
  | {
      type: "progress";
      id: string;
      progress: number;
      stage?: string;
    }
  | {
      type: "success";
      id: string;
      result: unknown;
    }
  | {
      type: "error";
      id: string;
      error: string;
    };
