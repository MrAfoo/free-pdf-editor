"use client";

import * as React from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogCloseButton,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  sanitizePdfFilename,
  type PdfExportOptions,
} from "@/lib/pdf/save-file";

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFilename: string;
  pageCount: number;
  pendingEditsCount: number;
  formMode?: "editable" | "flattened";
  isExporting?: boolean;
  onConfirmExport: (filename: string, options: PdfExportOptions) => Promise<void> | void;
}

export function ExportDialog({
  open,
  onOpenChange,
  defaultFilename,
  pageCount,
  pendingEditsCount,
  formMode,
  isExporting = false,
  onConfirmExport,
}: ExportDialogProps) {
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [filenameDraft, setFilenameDraft] = React.useState(defaultFilename);
  const [flattenForms, setFlattenForms] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setFilenameDraft(defaultFilename);
      setFlattenForms(false);
    }
  }

  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        const dotIdx = inputRef.current.value.toLowerCase().lastIndexOf(".pdf");
        inputRef.current.setSelectionRange(
          0,
          dotIdx > 0 ? dotIdx : inputRef.current.value.length
        );
      }
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const sanitized = React.useMemo(
    () => sanitizePdfFilename(filenameDraft),
    [filenameDraft]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sanitized.valid || isExporting) return;
    await onConfirmExport(sanitized.filename, formMode === "flattened" || (formMode === "editable" && flattenForms)
      ? { flattenForms: true } : {});
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isExporting && onOpenChange(next)}>
      <DialogCloseButton
        onClose={() => !isExporting && onOpenChange(false)}
      />

      <DialogHeader>
        <DialogTitle>Save As PDF</DialogTitle>
        <DialogDescription>
          Choose an output filename. Export runs locally in browser memory.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Document Summary */}
        <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-neutral-700 dark:text-neutral-200 font-medium">
            <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>
              {pageCount} {pageCount === 1 ? "page" : "pages"}
            </span>
          </div>
          <span className="text-neutral-500 dark:text-neutral-400">
            {pendingEditsCount === 0
              ? "No pending edits"
              : `${pendingEditsCount} pending ${
                  pendingEditsCount === 1 ? "edit" : "edits"
                }`}
          </span>
        </div>

        {/* Filename Input */}
        <div className="space-y-1.5">
          <label
            htmlFor="export-filename-input"
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            File name
          </label>
          <input
            ref={inputRef}
            id="export-filename-input"
            type="text"
            value={filenameDraft}
            disabled={isExporting}
            onChange={(e) => setFilenameDraft(e.target.value)}
            placeholder="document-edited.pdf"
            className={`w-full px-3 py-2 rounded-lg border text-sm bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 ${
              !sanitized.valid
                ? "border-red-500 focus:ring-red-500/30"
                : "border-neutral-300 dark:border-neutral-700 focus:ring-blue-500/30"
            }`}
          />

          {!sanitized.valid ? (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {sanitized.error}
            </p>
          ) : (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Will save as{" "}
              <span className="font-mono text-neutral-700 dark:text-neutral-200">
                {sanitized.filename}
              </span>
            </p>
          )}
        </div>

        {formMode === "editable" && (
          <label className="flex items-start gap-2 text-sm">
            <input className="mt-1" type="checkbox" checked={flattenForms}
              onChange={(event) => setFlattenForms(event.currentTarget.checked)} disabled={isExporting}
            />
            <span>Flatten form fields <span className="block text-xs text-neutral-600 dark:text-neutral-400">
              Save the field values as fixed page content.
            </span></span>
          </label>
        )}
        {formMode === "flattened" && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Reordered, added, or removed pages require form fields to be saved as fixed page content.
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isExporting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!sanitized.valid || isExporting}
            className="gap-1.5"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Save PDF</span>
              </>
            )}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
