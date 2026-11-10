"use client";

import * as React from "react";
import {
  Type,
  X,
  Edit3,
  Trash2,
  Move,
  Palette,
  Info,
} from "lucide-react";
import { PDFTextBlock } from "@/types/pdf";

export interface TextPropertiesPanelProps {
  selectedBlock: PDFTextBlock | null;
  onDeselect: () => void;
  className?: string;
}

/**
 * TextPropertiesPanel displays metadata for the selected existing PDF text block
 * (font, size, dimensions, position, and text snippet) and prepares UI slots
 * for Phase 7.2 (editing/deletion/move) and Phase 7.3 (typography controls).
 */
export function TextPropertiesPanel({
  selectedBlock,
  onDeselect,
  className = "",
}: TextPropertiesPanelProps) {
  if (!selectedBlock) return null;

  const { text, bounds, style, pageNumber, items } = selectedBlock;

  return (
    <div
      role="complementary"
      aria-label="Selected Text Properties"
      className={`bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-3 sm:p-4 text-neutral-900 dark:text-neutral-100 animate-in fade-in slide-in-from-bottom-2 duration-150 ${className}`}
    >
      {/* Header with Title and Deselect Button */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-neutral-100 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Type className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-tight">
            Existing PDF Text Block
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-mono">
            Page {pageNumber}
          </span>
        </div>

        <button
          type="button"
          onClick={onDeselect}
          title="Deselect text block (Esc)"
          aria-label="Close text properties"
          className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Selected Text Preview Box */}
      <div className="mb-3">
        <label className="block text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-1">
          Extracted Content ({items.length} {items.length === 1 ? "item" : "items"})
        </label>
        <div
          title={text}
          className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 font-mono text-xs text-neutral-800 dark:text-neutral-200 max-h-20 overflow-y-auto break-words select-text"
        >
          {text || "<empty string>"}
        </div>
      </div>

      {/* Typography & Position Metadata Grid */}
      <div className="grid grid-cols-2 gap-2 mb-3 text-xs">
        {/* Font Family */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Font Family</span>
          <span
            className="font-medium truncate block text-neutral-800 dark:text-neutral-200"
            title={style.fontName}
          >
            {style.fontFamily}
            {style.isBold && " Bold"}
            {style.isItalic && " Italic"}
          </span>
        </div>

        {/* Estimated Font Size */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Font Size</span>
          <span className="font-medium text-neutral-800 dark:text-neutral-200">
            {style.fontSize} pt
          </span>
        </div>

        {/* Coordinates (X, Y) in PDF Points */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Position (PDF pt)</span>
          <span className="font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
            X: {Math.round(bounds.x)} • Y: {Math.round(bounds.y)}
          </span>
        </div>

        {/* Dimensions (W x H) in PDF Points */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Dimensions</span>
          <span className="font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
            {Math.round(bounds.width)} × {Math.round(bounds.height)} pt
          </span>
        </div>
      </div>

      {/* Phase 7.2 & 7.3 Action Hooks (Prepared & Informative) */}
      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled
            title="Edit text in content stream (Coming in Phase 7.2)"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
          >
            <Edit3 className="w-3 h-3" />
            <span>Edit Text</span>
            <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
              7.2
            </span>
          </button>

          <button
            type="button"
            disabled
            title="Delete text from content stream (Coming in Phase 7.2)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
          >
            <Trash2 className="w-3 h-3" />
            <span>Delete</span>
            <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
              7.2
            </span>
          </button>

          <button
            type="button"
            disabled
            title="Move text in content stream (Coming in Phase 7.2)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
          >
            <Move className="w-3 h-3" />
            <span>Move</span>
            <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
              7.2
            </span>
          </button>

          <button
            type="button"
            disabled
            title="Typography & font substitution (Coming in Phase 7.3)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
          >
            <Palette className="w-3 h-3" />
            <span>Style</span>
            <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
              7.3
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1 text-[10px] text-neutral-400">
          <Info className="w-3 h-3" />
          <span className="hidden sm:inline">Detection active</span>
        </div>
      </div>
    </div>
  );
}

