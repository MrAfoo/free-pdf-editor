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
  Check,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Copy,
} from "lucide-react";
import {
  ExistingTextEdit,
  ExistingTextStyleEdit,
  PDFTextBlock,
} from "@/types/pdf";
import {
  EditingCapability,
  hasStyleChanges,
  validateReplacementForCapability,
} from "@/lib/pdf/editing-engine";
import { recommendSubstituteFont } from "@/lib/pdf/font-manager";
import { copyTextToClipboard } from "@/lib/pdf/clipboard";
import { normalizeFontFamily } from "@/lib/pdf/text-bounds";
import { TypographyToolbar } from "@/components/editor/typography-toolbar";

export interface TextPropertiesPanelProps {
  selectedBlock: PDFTextBlock | null;
  onDeselect: () => void;
  activeEdit?: ExistingTextEdit | null;
  capability?: EditingCapability | null;
  openEditTrigger?: number;
  openStyleTrigger?: number;
  onEditText?: (block: PDFTextBlock, newText: string, styleUpdate?: ExistingTextStyleEdit) => void;
  onDeleteBlock?: (block: PDFTextBlock) => void;
  onMoveBlock?: (block: PDFTextBlock, deltaX: number, deltaY: number) => void;
  onStyleBlock?: (block: PDFTextBlock, styleUpdate: ExistingTextStyleEdit) => void;
  onRevertBlock?: (block: PDFTextBlock) => void;
  className?: string;
}

/**
 * TextPropertiesPanel displays metadata for the selected existing PDF text block
 * and provides Phase 7.2 & 7.3 editing controls (edit text, delete, move,
 * font substitution, size, color, bold/italic, and revert).
 */
export function TextPropertiesPanel(props: TextPropertiesPanelProps) {
  const { selectedBlock, openEditTrigger = 0, openStyleTrigger = 0 } = props;
  if (!selectedBlock) return null;

  return (
    <TextPropertiesPanelContent
      key={`${selectedBlock.id}-${openEditTrigger}-${openStyleTrigger}`}
      {...props}
      selectedBlock={selectedBlock}
      initialEditing={openEditTrigger > 0}
      initialStyling={openStyleTrigger > 0}
    />
  );
}

interface TextPropertiesPanelContentProps extends TextPropertiesPanelProps {
  selectedBlock: PDFTextBlock;
  initialEditing: boolean;
  initialStyling: boolean;
}

function TextPropertiesPanelContent({
  selectedBlock,
  onDeselect,
  activeEdit,
  capability,
  onEditText,
  onDeleteBlock,
  onMoveBlock,
  onStyleBlock,
  onRevertBlock,
  initialEditing,
  initialStyling,
  className = "",
}: TextPropertiesPanelContentProps) {
  const { text, bounds, style, pageNumber, items } = selectedBlock;

  const currentText = activeEdit ? activeEdit.currentText : text;
  const currentX = activeEdit ? bounds.x + activeEdit.deltaX : bounds.x;
  const currentY = activeEdit ? bounds.y + activeEdit.deltaY : bounds.y;
  const activeStyle = activeEdit?.style;

  const hasFontSubstitution = Boolean(
    activeStyle?.fontFamily || activeStyle?.customFontId
  );
  const needsReplacementFont =
    capability?.useReplacementFontOnEdit && !hasFontSubstitution;
  const canEdit = Boolean(
    onEditText &&
      (!capability || capability.canEditText || needsReplacementFont ||
        (hasFontSubstitution && capability.canStyle))
  );
  const canDelete = Boolean(
    onDeleteBlock && (!capability || capability.canDelete)
  );
  const canMove = Boolean(
    onMoveBlock && (!capability || capability.canMove)
  );
  const canStyle = Boolean(
    onStyleBlock && (!capability || capability.canStyle)
  );

  const [isEditingText, setIsEditingText] = React.useState<boolean>(
    initialEditing && canEdit
  );
  const [draftText, setDraftText] = React.useState<string>(currentText);
  const [isMoveOpen, setIsMoveOpen] = React.useState<boolean>(false);
  const [isStyleOpen, setIsStyleOpen] = React.useState<boolean>(
    initialStyling || (initialEditing && !canEdit && canStyle)
  );
  const [draftX, setDraftX] = React.useState<string>(String(Math.round(currentX)));
  const [draftY, setDraftY] = React.useState<string>(String(Math.round(currentY)));
  const [copiedLine, setCopiedLine] = React.useState<boolean>(false);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyLineText = async () => {
    const ok = await copyTextToClipboard(currentText);
    if (ok) {
      setCopiedLine(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedLine(false);
      }, 1500);
    }
  };

  const isModified = Boolean(
    activeEdit &&
      !activeEdit.isDeleted &&
      (activeEdit.currentText !== text ||
        Math.abs(activeEdit.deltaX) > 0.1 ||
        Math.abs(activeEdit.deltaY) > 0.1 ||
        hasStyleChanges(activeEdit.style, style.fontSize))
  );

  const resolvedOriginalFont = React.useMemo(() => {
    if (
      capability?.fontInfo?.baseFont &&
      (/^g_d\d+_f\d+$/i.test(style.fontFamily) ||
        style.fontFamily === "sans-serif")
    ) {
      return normalizeFontFamily(capability.fontInfo.baseFont);
    }
    return {
      family: style.fontFamily,
      isBold: Boolean(style.isBold),
      isItalic: Boolean(style.isItalic),
    };
  }, [capability, style.fontFamily, style.isBold, style.isItalic]);

  const effectiveFontDisplay =
    activeStyle?.customFontName ||
    activeStyle?.fontFamily ||
    resolvedOriginalFont.family;
  const effectiveBold = activeStyle?.isBold ?? resolvedOriginalFont.isBold;
  const effectiveItalic = activeStyle?.isItalic ?? resolvedOriginalFont.isItalic;
  const effectiveFontSize = activeStyle?.fontSize ?? style.fontSize;
  const effectiveColorHex =
    activeStyle?.color ?? capability?.detectedColorHex ?? style.color ?? "#000000";

  const replacementStyle = isEditingText && needsReplacementFont
    ? recommendSubstituteFont(resolvedOriginalFont.family, draftText, effectiveBold, effectiveItalic)
    : undefined;
  const validation = isEditingText
    ? validateReplacementForCapability(
        draftText,
        capability ?? undefined,
        replacementStyle ? { ...activeStyle, ...replacementStyle } : activeStyle
      )
    : { valid: true };

  const hasLengthOverflowWarning =
    isEditingText &&
    text.length > 0 &&
    draftText.length > Math.max(text.length + 12, text.length * 1.4);

  const handleOpenEdit = () => {
    if (!canEdit) return;
    setDraftText(currentText);
    setIsEditingText(true);
    setIsMoveOpen(false);
  };

  const handleApplyText = () => {
    if (!onEditText || !validation.valid) return;
    if (draftText !== currentText) {
      if (replacementStyle) {
        onEditText(selectedBlock, draftText, replacementStyle);
      } else {
        onEditText(selectedBlock, draftText);
      }
    }
    setIsEditingText(false);
  };

  const handleToggleMove = () => {
    if (!canMove) return;
    setDraftX(String(Math.round(currentX)));
    setDraftY(String(Math.round(currentY)));
    setIsMoveOpen((prev) => !prev);
    setIsStyleOpen(false);
    setIsEditingText(false);
  };

  const handleToggleStyle = () => {
    if (!canStyle) return;
    setIsStyleOpen((prev) => !prev);
    setIsMoveOpen(false);
  };

  const handleInlineSubstituteFont = () => {
    if (!onStyleBlock) return;
    const rec = recommendSubstituteFont(
      style.fontName || style.fontFamily,
      draftText,
      effectiveBold,
      effectiveItalic
    );
    onStyleBlock(selectedBlock, {
      ...activeStyle,
      fontFamily: rec.fontFamily,
      isBold: rec.isBold,
      isItalic: rec.isItalic,
    });
  };

  const handleApplyMoveCoords = () => {
    if (!onMoveBlock) return;
    const parsedX = parseFloat(draftX);
    const parsedY = parseFloat(draftY);
    if (!Number.isFinite(parsedX) || !Number.isFinite(parsedY)) return;

    const stepDx = parsedX - currentX;
    const stepDy = parsedY - currentY;
    if (Math.abs(stepDx) > 0.01 || Math.abs(stepDy) > 0.01) {
      onMoveBlock(selectedBlock, stepDx, stepDy);
    }
    setIsMoveOpen(false);
  };

  const handleNudge = (dx: number, dy: number) => {
    if (!onMoveBlock) return;
    onMoveBlock(selectedBlock, dx, dy);
    setDraftX(String(Math.round(currentX + dx)));
    setDraftY(String(Math.round(currentY + dy)));
  };

  return (
    <div
      role="complementary"
      aria-label="Selected Text Properties"
      className={`bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-2.5 sm:p-4 text-neutral-900 dark:text-neutral-100 animate-in fade-in slide-in-from-bottom-2 duration-150 ${className}`}
    >
      {/* Header with Title and Deselect Button */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-neutral-100 dark:border-neutral-800">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-6 h-6 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Type className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold tracking-tight">
            Existing PDF Text Block
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-mono">
            Page {pageNumber}
          </span>
          {isModified && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-medium">
              Modified
            </span>
          )}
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

      {/* Capability Notice / Unsupported or Subset Warning */}
      {capability?.mode === "unsupported" && capability.reason && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-200"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{capability.reason}</span>
        </div>
      )}

      {capability?.mode !== "unsupported" && capability?.fontWarning && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2 p-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{capability.fontWarning}</span>
        </div>
      )}

      {/* Selected Text Preview or Inline Text Editor */}
      <div className="mb-3">
        <label
          htmlFor={isEditingText ? "pdf-inline-text-editor" : undefined}
          className="block text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-1"
        >
          {isEditingText
            ? "Edit Line Content (change any word or letter below)"
            : `Extracted Content (${items.length} ${items.length === 1 ? "item" : "items"})`}
        </label>

        {isEditingText ? (
          <div className="space-y-2">
            <textarea
              id="pdf-inline-text-editor"
              aria-label="Edit PDF text content"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleApplyText();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setIsEditingText(false);
                }
              }}
              rows={Math.min(4, Math.max(2, draftText.split("\n").length))}
              autoFocus
              className="w-full p-2 rounded-lg bg-white dark:bg-neutral-950 border border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 font-mono text-xs text-neutral-900 dark:text-neutral-100 resize-y"
            />

            {replacementStyle && (
              <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                Saving this edit will use {replacementStyle.fontFamily === "LiberationSans"
                  ? "Liberation Sans"
                  : replacementStyle.fontFamily === "TimesRoman"
                    ? "Times Roman"
                    : replacementStyle.fontFamily}.
              </p>
            )}

            {!validation.valid && validation.message && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-600 dark:text-red-400 font-medium"
              >
                <span>{validation.message}</span>
                {onStyleBlock && (
                  <button
                    type="button"
                    onClick={handleInlineSubstituteFont}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium hover:bg-blue-700"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>Substitute Font</span>
                  </button>
                )}
              </div>
            )}

            {validation.valid && hasLengthOverflowWarning && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Note: Replacement text is significantly longer than the original line and may overlap adjacent content.
              </p>
            )}

            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setIsEditingText(false)}
                className="px-2.5 py-1 rounded-md text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!validation.valid}
                onClick={handleApplyText}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply Text</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            title={currentText}
            className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 font-mono text-xs text-neutral-800 dark:text-neutral-200 max-h-20 overflow-y-auto break-words select-text"
          >
            {currentText || "<empty string>"}
          </div>
        )}
      </div>

      {/* Move Coordinates Editor */}
      {isMoveOpen && canMove && (
        <div className="mb-3 p-2.5 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-blue-900 dark:text-blue-200">
            <span>Position in PDF Points (or drag directly on canvas)</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleNudge(-5, 0)}
                aria-label="Nudge left 5pt"
                className="px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[10px] hover:bg-neutral-50"
              >
                ← 5
              </button>
              <button
                type="button"
                onClick={() => handleNudge(5, 0)}
                aria-label="Nudge right 5pt"
                className="px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[10px] hover:bg-neutral-50"
              >
                5 →
              </button>
              <button
                type="button"
                onClick={() => handleNudge(0, 5)}
                aria-label="Nudge up 5pt"
                className="px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[10px] hover:bg-neutral-50"
              >
                ↑ 5
              </button>
              <button
                type="button"
                onClick={() => handleNudge(0, -5)}
                aria-label="Nudge down 5pt"
                className="px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[10px] hover:bg-neutral-50"
              >
                ↓ 5
              </button>
            </div>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label
                htmlFor="pdf-move-x"
                className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
              >
                X (pt)
              </label>
              <input
                id="pdf-move-x"
                type="number"
                value={draftX}
                onChange={(e) => setDraftX(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApplyMoveCoords();
                }}
                className="w-full px-2 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
              />
            </div>

            <div className="flex-1">
              <label
                htmlFor="pdf-move-y"
                className="block text-[10px] text-neutral-600 dark:text-neutral-400 mb-0.5"
              >
                Y (pt)
              </label>
              <input
                id="pdf-move-y"
                type="number"
                value={draftY}
                onChange={(e) => setDraftY(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApplyMoveCoords();
                }}
                className="w-full px-2 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
              />
            </div>

            <button
              type="button"
              onClick={handleApplyMoveCoords}
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              Set Position
            </button>
          </div>
        </div>
      )}

      {/* Phase 7.3 Typography Controls */}
      {isStyleOpen && canStyle && onStyleBlock && (
        <TypographyToolbar
          selectedBlock={selectedBlock}
          currentText={isEditingText ? draftText : currentText}
          currentStyle={activeStyle}
          capability={capability}
          onApplyStyle={(styleUpdate) => onStyleBlock(selectedBlock, styleUpdate)}
        />
      )}

      {/* Typography & Position Metadata Grid */}
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2 mb-2.5 sm:mb-3 text-xs">
        {/* Font Family + Detected Color Swatch */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Font Family</span>
          <div className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full border border-neutral-300 dark:border-neutral-600 shrink-0"
              style={{ backgroundColor: effectiveColorHex }}
              title={`Color: ${effectiveColorHex}`}
            />
            <span
              className="font-medium truncate block text-neutral-800 dark:text-neutral-200"
              title={style.fontName}
            >
              {effectiveFontDisplay}
              {effectiveBold && " Bold"}
              {effectiveItalic && " Italic"}
            </span>
          </div>
        </div>

        {/* Estimated Font Size */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Font Size</span>
          <span className="font-medium text-neutral-800 dark:text-neutral-200">
            {effectiveFontSize} pt
          </span>
        </div>

        {/* Coordinates (X, Y) in PDF Points */}
        <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/60 dark:border-neutral-800">
          <span className="text-[10px] text-neutral-500 block">Position (PDF pt)</span>
          <span className="font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
            X: {Math.round(currentX)} • Y: {Math.round(currentY)}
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

      {/* Phase 7.2 Active Actions & Phase 7.3 Upcoming */}
      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={!canEdit}
            onClick={handleOpenEdit}
            title={
              canEdit
                ? "Edit text in content stream"
                : capability?.fontWarning ||
                  capability?.reason ||
                  "Edit text in content stream (Phase 7.2)"
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              canEdit
                ? isEditingText
                  ? "bg-blue-600 text-white"
                  : "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>Edit Text</span>
            {!onEditText && (
              <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
                7.2
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!canDelete}
            onClick={() => onDeleteBlock?.(selectedBlock)}
            title={
              canDelete
                ? "Delete text from content stream (Del)"
                : capability?.reason || "Delete text from content stream (Phase 7.2)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
              canDelete
                ? "bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
            }`}
          >
            <Trash2 className="w-3 h-3" />
            <span>Delete</span>
            {!onDeleteBlock && (
              <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
                7.2
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!canMove}
            onClick={handleToggleMove}
            title={
              canMove
                ? "Move text coordinates in content stream"
                : capability?.reason || "Move text in content stream (Phase 7.2)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
              canMove
                ? isMoveOpen
                  ? "bg-blue-600 text-white"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
            }`}
          >
            <Move className="w-3 h-3" />
            <span>Move</span>
            {!onMoveBlock && (
              <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
                7.2
              </span>
            )}
          </button>

          {isModified && onRevertBlock && (
            <button
              type="button"
              onClick={() => onRevertBlock(selectedBlock)}
              title="Revert changes to this text block"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Revert</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canStyle}
            onClick={handleToggleStyle}
            title={
              canStyle
                ? "Font substitution, size, color, and bold/italic"
                : capability?.reason || "Typography & font substitution (Phase 7.3)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
              canStyle
                ? isStyleOpen
                  ? "bg-blue-600 text-white"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed opacity-75"
            }`}
          >
            <Palette className="w-3 h-3" />
            <span>Style</span>
            {!onStyleBlock && (
              <span className="text-[9px] px-1 py-0.2 bg-neutral-200 dark:bg-neutral-700 rounded-sm">
                7.3
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!currentText}
            onClick={handleCopyLineText}
            title="Copy line text to clipboard"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {copiedLine ? (
              <>
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy line text</span>
              </>
            )}
          </button>
        </div>

        <div
          className="flex items-center gap-1 text-[10px] text-neutral-400"
          title="Modifies page content stream operators cleanly; not certified as cryptographic redaction."
        >
          <Info className="w-3 h-3" />
          <span className="hidden sm:inline">
            {capability?.mode === "unsupported"
              ? "Read-only block"
              : "Stream edit (not redaction)"}
          </span>
        </div>
      </div>
    </div>
  );
}
