"use client";

import * as React from "react";
import {
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Unlock,
  Trash2,
  RotateCcw,
  X,
  Check,
} from "lucide-react";
import { ExistingImageEdit, PDFImageBounds, PDFImageItem } from "@/types/pdf";

export interface ImagePropertiesPanelProps {
  selectedImage: PDFImageItem | null;
  onDeselect: () => void;
  activeEdit?: ExistingImageEdit | null;
  onMoveOrResize?: (image: PDFImageItem, nextBounds: PDFImageBounds) => void;
  onToggleAspectLock?: (image: PDFImageItem, locked: boolean) => void;
  onRequestReplace?: (image: PDFImageItem) => void;
  onDelete?: (image: PDFImageItem) => void;
  onRevert?: (image: PDFImageItem) => void;
  className?: string;
}

export function ImagePropertiesPanel(props: ImagePropertiesPanelProps) {
  const { selectedImage, activeEdit } = props;
  if (!selectedImage) return null;

  const b = activeEdit ? activeEdit.currentBounds : selectedImage.bounds;
  const resetKey = `${selectedImage.id}-${Math.round(b.x)}-${Math.round(b.y)}-${Math.round(b.width)}-${Math.round(b.height)}`;

  return (
    <ImagePropertiesPanelContent
      key={resetKey}
      {...props}
      selectedImage={selectedImage}
    />
  );
}

interface ImagePropertiesPanelContentProps extends ImagePropertiesPanelProps {
  selectedImage: PDFImageItem;
}

function ImagePropertiesPanelContent({
  selectedImage,
  onDeselect,
  activeEdit,
  onMoveOrResize,
  onToggleAspectLock,
  onRequestReplace,
  onDelete,
  onRevert,
  className = "",
}: ImagePropertiesPanelContentProps) {
  const bounds = activeEdit ? activeEdit.currentBounds : selectedImage.bounds;
  const lockAspect = activeEdit?.lockAspectRatio ?? true;

  const [draftX, setDraftX] = React.useState(String(Math.round(bounds.x)));
  const [draftY, setDraftY] = React.useState(String(Math.round(bounds.y)));
  const [draftW, setDraftW] = React.useState(String(Math.round(bounds.width)));
  const [draftH, setDraftH] = React.useState(String(Math.round(bounds.height)));

  const isReplaced = Boolean(activeEdit?.replacementDataUrl);
  const isModified = Boolean(
    activeEdit &&
      !activeEdit.isDeleted &&
      (isReplaced ||
        Math.abs(activeEdit.currentBounds.x - selectedImage.bounds.x) > 0.1 ||
        Math.abs(activeEdit.currentBounds.y - selectedImage.bounds.y) > 0.1 ||
        Math.abs(activeEdit.currentBounds.width - selectedImage.bounds.width) > 0.1 ||
        Math.abs(activeEdit.currentBounds.height - selectedImage.bounds.height) > 0.1)
  );

  const aspect =
    bounds.height > 0 ? bounds.width / bounds.height : selectedImage.aspectRatio;

  const handleWidthDraftChange = (val: string) => {
    setDraftW(val);
    const numW = parseFloat(val);
    if (lockAspect && Number.isFinite(numW) && numW > 0 && aspect > 0) {
      setDraftH(String(Math.max(8, Math.round(numW / aspect))));
    }
  };

  const handleHeightDraftChange = (val: string) => {
    setDraftH(val);
    const numH = parseFloat(val);
    if (lockAspect && Number.isFinite(numH) && numH > 0 && aspect > 0) {
      setDraftW(String(Math.max(8, Math.round(numH * aspect))));
    }
  };

  const handleApplyBounds = () => {
    if (!onMoveOrResize) return;
    const x = parseFloat(draftX);
    const y = parseFloat(draftY);
    const width = parseFloat(draftW);
    const height = parseFloat(draftH);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height)
    ) {
      return;
    }
    onMoveOrResize(selectedImage, {
      x,
      y,
      width: Math.max(8, width),
      height: Math.max(8, height),
    });
  };

  const natW =
    activeEdit?.replacementNaturalWidth ?? selectedImage.naturalWidth;
  const natH =
    activeEdit?.replacementNaturalHeight ?? selectedImage.naturalHeight;

  return (
    <div
      role="region"
      aria-label="Selected PDF Image Properties"
      className={`@container bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-2.5 sm:p-3.5 text-xs ${className}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-neutral-100 dark:border-neutral-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 shrink-0">
            <ImageIcon className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <h3 className="font-semibold text-neutral-900 dark:text-neutral-100 text-xs">
              Existing PDF Image
            </h3>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
              Page {selectedImage.pageNumber}
            </span>
            {selectedImage.isInlineImage && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                Inline
              </span>
            )}
            {selectedImage.streamPath.length > 0 && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                Form: /{selectedImage.streamPath.join("/")}
              </span>
            )}
            {isModified && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                {isReplaced ? "Replaced" : "Edited"}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onDeselect}
          title="Deselect image (Esc)"
          aria-label="Close image properties"
          className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Metadata Summary */}
      <div className="grid grid-cols-2 @sm:grid-cols-3 gap-1.5 sm:gap-2 mb-2.5 sm:mb-3 text-[11px]">
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-100 dark:border-neutral-800">
          <span className="block text-[10px] text-neutral-400 mb-0.5">
            XObject Key
          </span>
          <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200 truncate block">
            {selectedImage.isInlineImage ? "(inline)" : `/${selectedImage.imageKey}`}
          </span>
        </div>
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-100 dark:border-neutral-800">
          <span className="block text-[10px] text-neutral-400 mb-0.5">
            Pixels
          </span>
          <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
            {natW} × {natH}px
          </span>
        </div>
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-100 dark:border-neutral-800">
          <span className="block text-[10px] text-neutral-400 mb-0.5">
            PDF Size
          </span>
          <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
            {Math.round(bounds.width)} × {Math.round(bounds.height)}pt
          </span>
        </div>
      </div>

      {/* Numeric Position & Dimensions */}
      {onMoveOrResize && (
        <div className="grid grid-cols-2 @lg:grid-cols-5 gap-1.5 items-end mb-2.5 sm:mb-3 p-2 rounded-lg bg-violet-50/50 dark:bg-violet-950/20 border border-violet-200/70 dark:border-violet-900">
          <div>
            <label
              htmlFor="pdf-img-x"
              className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
            >
              X (pt)
            </label>
            <input
              id="pdf-img-x"
              type="number"
              value={draftX}
              onChange={(e) => setDraftX(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleApplyBounds()}
              className="w-full px-1.5 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>
          <div>
            <label
              htmlFor="pdf-img-y"
              className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
            >
              Y (pt)
            </label>
            <input
              id="pdf-img-y"
              type="number"
              value={draftY}
              onChange={(e) => setDraftY(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleApplyBounds()}
              className="w-full px-1.5 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>
          <div>
            <label
              htmlFor="pdf-img-w"
              className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
            >
              Width (pt)
            </label>
            <input
              id="pdf-img-w"
              type="number"
              min={8}
              value={draftW}
              onChange={(e) => handleWidthDraftChange(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleApplyBounds()}
              className="w-full px-1.5 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>
          <div>
            <label
              htmlFor="pdf-img-h"
              className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
            >
              Height (pt)
            </label>
            <input
              id="pdf-img-h"
              type="number"
              min={8}
              value={draftH}
              onChange={(e) => handleHeightDraftChange(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleApplyBounds()}
              className="w-full px-1.5 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={handleApplyBounds}
            className="px-2.5 py-1.5 rounded-md bg-violet-600 text-white text-[11px] font-medium hover:bg-violet-700 flex items-center justify-center gap-1 transition-colors"
          >
            <Check className="w-3 h-3" />
            <span>Apply</span>
          </button>
        </div>
      )}

      {/* Primary Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {onRequestReplace && (
            <button
              type="button"
              onClick={() => onRequestReplace(selectedImage)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 text-white hover:bg-violet-700 shadow-xs transition-colors"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Replace Image</span>
            </button>
          )}

          {onToggleAspectLock && (
            <button
              type="button"
              onClick={() => onToggleAspectLock(selectedImage, !lockAspect)}
              aria-pressed={lockAspect}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                lockAspect
                  ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 ring-1 ring-neutral-300 dark:ring-neutral-700"
                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 hover:bg-neutral-100"
              }`}
            >
              {lockAspect ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
              <span>{lockAspect ? "Ratio Locked" : "Free Resize"}</span>
            </button>
          )}

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(selectedImage)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}

          {isModified && onRevert && (
            <button
              type="button"
              onClick={() => onRevert(selectedImage)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revert</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
