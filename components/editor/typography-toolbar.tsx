"use client";

import * as React from "react";
import {
  Bold,
  Italic,
  Minus,
  Plus,
  Sparkles,
  Upload,
  Check,
  AlertCircle,
} from "lucide-react";
import { ExistingTextStyleEdit, PDFTextBlock } from "@/types/pdf";
import {
  getAvailableFontCatalog,
  recommendSubstituteFont,
  registerCustomFont,
  validateTextWithFontStyle,
} from "@/lib/pdf/font-manager";
import type { EditingCapability } from "@/lib/pdf/editing-engine";
import { applyTextColorRange } from "@/lib/pdf/text-color-ranges";
import { EDITOR_COLOR_PALETTE } from "./color-palette";

export interface TypographyToolbarProps {
  selectedBlock: PDFTextBlock;
  currentText: string;
  committedText?: string;
  currentStyle?: ExistingTextStyleEdit;
  capability?: EditingCapability | null;
  onApplyStyle: (styleUpdate: ExistingTextStyleEdit) => void;
  onAutoSubstitute?: (recommended: ExistingTextStyleEdit) => void;
}

/**
 * TypographyToolbar renders Phase 7.3 font substitution, font family, bold/italic,
 * font size, text color, and local custom TTF/OTF controls for an existing PDF text block.
 */
export function TypographyToolbar({
  selectedBlock,
  currentText,
  committedText = currentText,
  currentStyle,
  capability,
  onApplyStyle,
  onAutoSubstitute,
}: TypographyToolbarProps) {
  const fontInputRef = React.useRef<HTMLInputElement>(null);
  const [catalogVersion, setCatalogVersion] = React.useState(0);
  const [fontUploadError, setFontUploadError] = React.useState<string | null>(null);
  const [selection, setSelection] = React.useState<{
    text: string;
    start: number;
    end: number;
  } | null>(null);
  const colorTextRef = React.useRef<HTMLTextAreaElement>(null);
  const colorTextId = React.useId();

  const catalog = React.useMemo(() => {
    void catalogVersion;
    return getAvailableFontCatalog();
  }, [catalogVersion]);

  const effectiveFamily =
    currentStyle?.customFontId ||
    currentStyle?.fontFamily ||
    "__original__";

  const effectiveBold =
    currentStyle?.isBold ?? Boolean(selectedBlock.style.isBold);
  const effectiveItalic =
    currentStyle?.isItalic ?? Boolean(selectedBlock.style.isItalic);
  const effectiveSize =
    currentStyle?.fontSize ?? selectedBlock.style.fontSize;
  const lineColor =
    currentStyle?.color ??
    capability?.detectedColorHex ??
    selectedBlock.style.color ??
    "#000000";
  const selectedRange = selection?.text === committedText ? selection : null;
  const colorRanges = currentStyle?.colorRanges ?? [];
  const rangeColor = selectedRange
    ? colorRanges.find((range) => range.start <= selectedRange.start && range.end >= selectedRange.end)?.color
    : undefined;
  const effectiveColor = rangeColor ?? lineColor;

  const [sizeDraftState, setSizeDraftState] = React.useState<{
    base: number;
    text: string;
  } | null>(null);

  const sizeDraft =
    sizeDraftState && sizeDraftState.base === effectiveSize
      ? sizeDraftState.text
      : String(Math.round(effectiveSize * 10) / 10);

  const showSubstitutionBanner =
    !currentStyle?.fontFamily &&
    !currentStyle?.customFontId &&
    (Boolean(capability?.fontInfo?.isSubset) ||
      Boolean(capability?.fontInfo?.isTwoByteCID) ||
      !capability?.canEditText);

  const fontEncodingCheck = React.useMemo<{
    valid: boolean;
    message?: string;
  }>(() => {
    if (effectiveFamily === "__original__") return { valid: true };
    return validateTextWithFontStyle(
      {
        fontFamily: currentStyle?.fontFamily || effectiveFamily,
        isBold: effectiveBold,
        isItalic: effectiveItalic,
        customFontId: currentStyle?.customFontId,
      },
      currentText
    );
  }, [
    effectiveFamily,
    currentStyle?.fontFamily,
    currentStyle?.customFontId,
    effectiveBold,
    effectiveItalic,
    currentText,
  ]);

  const ensureSubstitutionFamily = (): string => {
    if (effectiveFamily !== "__original__") {
      return currentStyle?.fontFamily || effectiveFamily;
    }
    const rec = recommendSubstituteFont(
      selectedBlock.style.fontName || selectedBlock.style.fontFamily,
      currentText,
      effectiveBold,
      effectiveItalic
    );
    return rec.fontFamily;
  };

  const handleFamilyChange = (newValue: string) => {
    if (newValue === "__original__") {
      onApplyStyle({
        ...currentStyle,
        fontFamily: undefined,
        customFontId: undefined,
        customFontName: undefined,
        isBold: undefined,
        isItalic: undefined,
      });
      return;
    }

    const customMatch = catalog.find((item) => item.id === newValue && item.isCustom);
    if (customMatch) {
      onApplyStyle({
        ...currentStyle,
        fontFamily: customMatch.id,
        customFontId: customMatch.id,
        customFontName: customMatch.label.replace(/\s*\(Custom TTF\)$/, ""),
      });
      return;
    }

    onApplyStyle({
      ...currentStyle,
      fontFamily: newValue,
      customFontId: undefined,
      customFontName: undefined,
      isBold: effectiveBold,
      isItalic: effectiveItalic,
    });
  };

  const handleToggleBold = () => {
    const nextBold = !effectiveBold;
    const family = ensureSubstitutionFamily();
    onApplyStyle({
      ...currentStyle,
      fontFamily: family,
      isBold: nextBold,
      isItalic: effectiveItalic,
    });
  };

  const handleToggleItalic = () => {
    const nextItalic = !effectiveItalic;
    const family = ensureSubstitutionFamily();
    onApplyStyle({
      ...currentStyle,
      fontFamily: family,
      isBold: effectiveBold,
      isItalic: nextItalic,
    });
  };

  const applyAppearance = (update: Pick<ExistingTextStyleEdit, "fontSize" | "color" | "colorRanges">) => {
    const substitution = capability?.useReplacementFontOnEdit && effectiveFamily === "__original__"
      ? { fontFamily: ensureSubstitutionFamily(), isBold: effectiveBold, isItalic: effectiveItalic }
      : undefined;
    onApplyStyle({ ...currentStyle, ...substitution, ...update });
  };

  const commitSize = (rawNum: number) => {
    const clamped = Math.max(4, Math.min(144, Number(rawNum.toFixed(1))));
    setSizeDraftState(null);
    if (clamped !== Number(effectiveSize.toFixed(1))) applyAppearance({ fontSize: clamped });
  };

  const handleColorSelect = (hex: string) => {
    if (selectedRange) {
      if (hex === rangeColor) return;
      const substitution = capability?.fontInfo?.subtype === "Type3" &&
        effectiveFamily === "__original__"
        ? { fontFamily: ensureSubstitutionFamily(), isBold: effectiveBold, isItalic: effectiveItalic }
        : undefined;
      onApplyStyle({
        ...currentStyle,
        ...substitution,
        colorRanges: applyTextColorRange(colorRanges, {
          start: selectedRange.start,
          end: selectedRange.end,
          color: hex,
        }),
      });
    } else if (hex !== lineColor || colorRanges.length > 0) {
      applyAppearance({ color: hex, colorRanges: undefined });
    }
  };

  const handleAutoSubstitute = () => {
    const rec = recommendSubstituteFont(
      selectedBlock.style.fontName || selectedBlock.style.fontFamily,
      currentText,
      effectiveBold,
      effectiveItalic
    );
    const update: ExistingTextStyleEdit = {
      ...currentStyle,
      fontFamily: rec.fontFamily,
      isBold: rec.isBold,
      isItalic: rec.isItalic,
      customFontId: undefined,
      customFontName: undefined,
    };
    onApplyStyle(update);
    onAutoSubstitute?.(update);
  };

  const handleCustomFontUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    e.target.value = "";
    setFontUploadError(null);

    try {
      if (file.size > 15 * 1024 * 1024) {
        throw new Error("Font file exceeds 15 MB limit.");
      }
      const buffer = await file.arrayBuffer();
      const entry = registerCustomFont(file.name, new Uint8Array(buffer));
      setCatalogVersion((v) => v + 1);
      onApplyStyle({
        ...currentStyle,
        fontFamily: entry.id,
        customFontId: entry.id,
        customFontName: entry.name,
      });
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message;
      setFontUploadError(
        msg || "Unsupported or corrupt font file. Please select a valid .ttf or .otf file."
      );
    }
  };

  return (
    <div
      role="region"
      aria-label="Text Typography Controls"
      className="mb-3 p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 space-y-2.5"
    >
      {/* Hidden Custom Font Upload Input (100% client-side) */}
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf"
        className="hidden"
        aria-label="Upload custom TrueType or OpenType font"
        onChange={handleCustomFontUpload}
      />

      {/* Subset Font Auto-Substitution Prompt */}
      {showSubstitutionBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-[11px] text-blue-900 dark:text-blue-200">
          <span>
            {capability?.useReplacementFontOnEdit
              ? "Changing this line’s size or color will use a substitute font. You can also choose a font below."
              : "The embedded font may support only some characters. Choose a substitute font for broader character coverage."}
          </span>
          <button
            type="button"
            onClick={handleAutoSubstitute}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 transition-colors"
          >
            <Sparkles className="w-3 h-3" />
            <span>Auto-Substitute Font</span>
          </button>
        </div>
      )}

      {/* Font Family + Bold/Italic + Size Row */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Font Family Select */}
        <div className="flex-1 min-w-[165px]">
          <label
            htmlFor="pdf-font-family-select"
            className="block text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-0.5"
          >
            Font Family
          </label>
          <select
            id="pdf-font-family-select"
            aria-label="Font Family"
            value={effectiveFamily}
            onChange={(e) => handleFamilyChange(e.target.value)}
            className="w-full h-8 px-2 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="__original__">
              Keep Original ({selectedBlock.style.fontFamily})
            </option>
            {catalog.map((fontOpt) => (
              <option key={fontOpt.id} value={fontOpt.id}>
                {fontOpt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Bold / Italic Toggles */}
        <div>
          <span className="block text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-0.5">
            Style
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Toggle Bold"
              aria-pressed={effectiveBold}
              onClick={handleToggleBold}
              className={`h-8 w-8 inline-flex items-center justify-center rounded-md border text-xs font-bold transition-colors ${
                effectiveBold
                  ? "bg-blue-600 border-blue-600 text-white"
                  : "bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              }`}
              title="Bold"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Toggle Italic"
              aria-pressed={effectiveItalic}
              onClick={handleToggleItalic}
              className={`h-8 w-8 inline-flex items-center justify-center rounded-md border text-xs italic transition-colors ${
                effectiveItalic
                  ? "bg-blue-600 border-blue-600 text-white"
                  : "bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              }`}
              title="Italic"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Font Size Stepper */}
        <div>
          <label
            htmlFor="pdf-font-size-input"
            className="block text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-0.5"
          >
            Size (pt)
          </label>
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Decrease font size"
              onClick={() => commitSize(Math.max(4, effectiveSize - 1))}
              className="h-8 w-7 inline-flex items-center justify-center rounded-l-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              id="pdf-font-size-input"
              type="number"
              min={4}
              max={144}
              step={1}
              aria-label="Font size in points"
              value={sizeDraft}
              onChange={(e) =>
                setSizeDraftState({ base: effectiveSize, text: e.target.value })
              }
              onBlur={() => {
                const parsed = parseFloat(sizeDraft);
                if (Number.isFinite(parsed)) commitSize(parsed);
                else setSizeDraftState(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const parsed = parseFloat(sizeDraft);
                  if (Number.isFinite(parsed)) commitSize(parsed);
                }
              }}
              className="h-8 w-14 text-center border-y border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono text-neutral-900 dark:text-neutral-100 focus:outline-none"
            />
            <button
              type="button"
              aria-label="Increase font size"
              onClick={() => commitSize(Math.min(144, effectiveSize + 1))}
              className="h-8 w-7 inline-flex items-center justify-center rounded-r-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {committedText && (
        <div className="space-y-1">
          <label htmlFor={colorTextId} className="block text-xs text-neutral-700 dark:text-neutral-200">
            Highlight the text you want to recolor
          </label>
          <textarea
            ref={colorTextRef}
            id={colorTextId}
            readOnly
            value={committedText}
            rows={committedText.includes("\n") ? 2 : 1}
            onSelect={(event) => {
              const { selectionStart: start, selectionEnd: end } = event.currentTarget;
              setSelection(committedText.slice(start, end).trim()
                ? { text: committedText, start, end }
                : null);
            }}
            className="block w-full resize-y select-text rounded-md border border-neutral-300 bg-white px-2 py-1.5 font-mono text-sm text-neutral-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
          />
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
            <p className="min-w-0 break-words text-neutral-600 dark:text-neutral-300" aria-live="polite">
              {selectedRange
                ? <>Color applies to “{committedText.slice(selectedRange.start, selectedRange.end)}”</>
                : "Color applies to the whole line"}
            </p>
            {selectedRange && (
              <button
                type="button"
                className="min-h-6 text-blue-700 underline dark:text-blue-300"
                onClick={() => {
                  colorTextRef.current?.setSelectionRange(0, 0);
                  setSelection(null);
                }}
              >
                Use whole line
              </button>
            )}
          </div>
        </div>
      )}

      {/* Text Color + Custom Font Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-neutral-200/60 dark:border-neutral-800">
        <div className="flex items-center gap-2 flex-wrap">
          <label
            htmlFor="pdf-text-color-picker"
            className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider"
          >
            Color
          </label>
          <input
            id="pdf-text-color-picker"
            type="color"
            aria-label="Text color"
            value={effectiveColor}
            onChange={(e) => handleColorSelect(e.target.value)}
            className="w-7 h-7 p-0.5 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 cursor-pointer"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {EDITOR_COLOR_PALETTE.map((swatch) => {
              const activeColor = selectedRange ? rangeColor : colorRanges.length ? undefined : lineColor;
              const isActive = activeColor?.toLowerCase() === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`Set color ${swatch.label}`}
                  aria-pressed={Boolean(isActive)}
                  onClick={() => handleColorSelect(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={`w-6 h-6 rounded-full border flex items-center justify-center transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? "border-blue-500 ring-2 ring-blue-400/50 scale-110"
                      : "border-neutral-300 dark:border-neutral-700 hover:scale-105"
                  }`}
                >
                  {isActive && (
                    <Check className="w-3 h-3 rounded-full bg-black/70 text-white" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => fontInputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          title="Load local TTF or OTF font for embedding (stays in browser)"
        >
          <Upload className="w-3 h-3" />
          <span>Load TTF/OTF</span>
        </button>
      </div>

      {/* Encoding / Font Upload Warnings */}
      {!fontEncodingCheck.valid && fontEncodingCheck.message && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{fontEncodingCheck.message}</span>
        </div>
      )}

      {fontUploadError && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-[11px] text-red-600 dark:text-red-400"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{fontUploadError}</span>
        </div>
      )}
    </div>
  );
}
