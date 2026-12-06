"use client";

import * as React from "react";
import Link from "next/link";
import {
  FileText,
  Download,
  Upload,
  ChevronLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  XCircle,
  Undo2,
  Redo2,
  Loader2,
  Search,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PDFDocumentMetadata } from "@/types/pdf";
import { formatBytes } from "@/lib/utils";

export interface EditorTopBarProps {
  document: PDFDocumentMetadata | null;
  selectedPageIndex: number;
  onOpenFileClick: () => void;
  onCloseDocument?: () => void;
  onExportClick?: () => void;
  isExporting?: boolean;
  onPrintClick?: () => void;
  isPrinting?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  hasUnsavedChanges?: boolean;
  onSearchClick?: () => void;
}

export function EditorTopBar({
  document,
  selectedPageIndex,
  onOpenFileClick,
  onCloseDocument,
  onExportClick,
  isExporting = false,
  onPrintClick,
  isPrinting = false,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  isSidebarOpen,
  onToggleSidebar,
  hasUnsavedChanges = false,
  onSearchClick,
}: EditorTopBarProps) {
  return (
    <header className="h-14 w-full border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 px-3 sm:px-4 flex items-center justify-between shrink-0 select-none z-30">
      {/* Left: Home link, sidebar toggle, document info */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800"
          title="Return to Home"
          aria-label="Return to Home"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Home</span>
        </Link>

        <div className="h-4 w-px bg-neutral-200 dark:border-neutral-800 hidden sm:block" />

        <button
          type="button"
          onClick={onToggleSidebar}
          className="inline-flex items-center justify-center p-1.5 rounded-lg text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-400"
          title={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="w-4 h-4" />
          ) : (
            <PanelLeftOpen className="w-4 h-4" />
          )}
        </button>

        <div className="flex items-center gap-2 min-w-0 max-w-[200px] sm:max-w-xs md:max-w-md">
          <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="truncate">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {document ? document.name : "No document loaded"}
              </span>
              {hasUnsavedChanges && (
                <Badge variant="warning" className="text-[10px] py-0 px-1.5">
                  Unsaved Changes
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-none">
              {document
                ? `Page ${selectedPageIndex + 1} of ${document.pageCount} • ${formatBytes(document.size)}`
                : "Empty workspace"}
            </p>
          </div>
        </div>
      </div>

      {/* Center: Undo & Redo controls */}
      {document && (
        <div className="flex items-center gap-1 bg-neutral-100/70 dark:bg-neutral-900/70 rounded-lg p-0.5 border border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo Page Operation (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5 rounded-md text-neutral-600 hover:bg-white dark:text-neutral-400 dark:hover:bg-neutral-800 hover:shadow-2xs disabled:opacity-30 disabled:cursor-not-allowed transition-all"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo Page Operation (Ctrl+Y)"
            aria-label="Redo"
            className="p-1.5 rounded-md text-neutral-600 hover:bg-white dark:text-neutral-400 dark:hover:bg-neutral-800 hover:shadow-2xs disabled:opacity-30 disabled:cursor-not-allowed transition-all"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Right: Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <ThemeToggle />
        <div className="hidden lg:flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 mr-2">
          <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Local Memory</span>
        </div>

        {document && onSearchClick && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSearchClick}
            title="Find in Document (Ctrl+F)"
            aria-label="Search Document"
            className="text-xs h-8 px-2 text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Find</span>
          </Button>
        )}

        {document && onCloseDocument && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCloseDocument}
            title="Close current document"
            className="text-xs h-8 px-2 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
          >
            <XCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Close</span>
          </Button>
        )}

        {onPrintClick && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onPrintClick}
            disabled={!document || isExporting || isPrinting}
            aria-disabled={!document || isExporting || isPrinting}
            title={
              document ? "Print PDF (Ctrl+P)" : "Load a document first to print"
            }
            aria-label="Print PDF"
            className="text-xs h-8 px-2 text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100 disabled:opacity-40"
          >
            {isPrinting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Printer className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">Print</span>
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenFileClick}
          className="text-xs h-8 px-2.5 sm:px-3"
        >
          <Upload className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Open PDF</span>
        </Button>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onExportClick}
          disabled={!document || isExporting}
          aria-disabled={!document || isExporting}
          title={
            document
              ? "Download modified PDF"
              : "Load a document first to export"
          }
          className="text-xs h-8 px-3 gap-1.5"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Exporting...</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </>
          )}
        </Button>
      </div>
    </header>
  );
}
