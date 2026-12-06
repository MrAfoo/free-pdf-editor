"use client";

import * as React from "react";
import {
  MousePointer,
  Hand,
  Copy,
  Type,
  Image as ImageIcon,
  PenTool,
  Highlighter,
  ZoomIn,
  ZoomOut,
  Maximize2,
  MoveHorizontal,
  RotateCcw,
  RotateCw,
  MoreHorizontal,
  Info,
  Keyboard,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EditorTool, ToolSettings } from "@/types/pdf";
import { EDITOR_COLOR_PALETTE } from "./color-palette";

export type FitViewMode = "none" | "width" | "page";

export interface EditorToolbarProps {
  activeTool: EditorTool;
  onSelectTool: (tool: EditorTool) => void;
  toolSettings?: ToolSettings;
  onUpdateToolSettings?: (settings: Partial<ToolSettings>) => void;
  onImageUploadClick?: () => void;
  zoom: number;
  fitMode?: FitViewMode;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitToWidth: () => void;
  onFitToPage?: () => void;
  onResetZoom?: () => void;
  onRotateCurrentPage?: () => void;
  onOpenShortcuts?: () => void;
  isDocumentLoaded: boolean;
  className?: string;
}

export const defaultToolSettings: ToolSettings = {
  textColor: "#000000",
  fontSize: 16,
  fontFamily: "Helvetica",
  strokeColor: "#000000",
  strokeWidth: 3,
  highlightColor: "#fbbf24",
  highlightOpacity: 0.35,
};

export function EditorToolbar({
  activeTool,
  onSelectTool,
  toolSettings = defaultToolSettings,
  onUpdateToolSettings,
  onImageUploadClick,
  zoom,
  fitMode = "none",
  onZoomIn,
  onZoomOut,
  onFitToWidth,
  onFitToPage,
  onResetZoom,
  onRotateCurrentPage,
  onOpenShortcuts,
  isDocumentLoaded,
  className,
}: EditorToolbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const tools: Array<{
    id: EditorTool;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    description: string;
  }> = [
    {
      id: "select",
      label: "Select",
      icon: MousePointer,
      description: "Select & edit PDF text, embedded images, or overlays (V)",
    },
    {
      id: "hand",
      label: "Pan Hand",
      icon: Hand,
      description: "Drag to pan the document (H)",
    },
    {
      id: "copy",
      label: "Copy Text",
      icon: Copy,
      description: "Drag-select words to copy (C)",
    },
    {
      id: "text",
      label: "Text Overlay",
      icon: Type,
      description: "Click to add text overlay on top of page (T)",
    },
    {
      id: "image",
      label: "Image Overlay",
      icon: ImageIcon,
      description: "Add an image overlay onto page",
    },
    {
      id: "draw",
      label: "Freehand Pen",
      icon: PenTool,
      description: "Draw freehand annotations (D)",
    },
    {
      id: "highlight",
      label: "Highlight",
      icon: Highlighter,
      description: "Draw translucent highlight boxes",
    },
  ];

  const highlightPalette = [
    { label: "Yellow", hex: "#fbbf24" },
    { label: "Green", hex: "#4ade80" },
    { label: "Cyan", hex: "#38bdf8" },
    { label: "Pink", hex: "#f472b6" },
  ];

  const handleToolClick = (toolId: EditorTool) => {
    onSelectTool(toolId);
    if (toolId === "image" && onImageUploadClick) {
      onImageUploadClick();
    }
  };

  return (
    <div className="flex flex-col border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 shrink-0 select-none z-20">
      {/* Primary Editing Tools Toolbar */}
      <div
        role="toolbar"
        aria-label="Editor Tools Toolbar"
        className={cn(
          "h-12 px-3 flex items-center justify-between shrink-0",
          className
        )}
      >
        {/* Tool selector buttons */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none py-1">
          {tools.map((t) => {
            const Icon = t.icon;
            const isSelected = isDocumentLoaded && activeTool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={!isDocumentLoaded}
                onClick={() => handleToolClick(t.id)}
                title={
                  !isDocumentLoaded
                    ? "Load document to activate tools"
                    : `${t.label} - ${t.description}`
                }
                aria-label={t.label}
                aria-pressed={isSelected}
                className={cn(
                  "p-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0",
                  isSelected
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800",
                  !isDocumentLoaded &&
                    "opacity-40 cursor-not-allowed hover:bg-transparent"
                )}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden lg:inline">{t.id === "copy" ? t.label : t.label.split(" ")[0]}</span>
              </button>
            );
          })}
        </div>

        {/* Notice badge on large screens */}
        <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-neutral-500 bg-neutral-100 dark:bg-neutral-800/80 px-2.5 py-1 rounded-full">
          <Info className="w-3 h-3 text-neutral-400 shrink-0" />
          <span>Select edits PDF text &amp; images; other tools add overlays</span>
        </div>

        {/* Zoom and View Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1 border-l border-neutral-200 dark:border-neutral-800 pl-2">
            <button
              type="button"
              disabled={!isDocumentLoaded || zoom <= 0.25}
              onClick={onZoomOut}
              title="Zoom Out (-)"
              aria-label="Zoom Out"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <span className="text-xs font-mono font-medium text-neutral-600 dark:text-neutral-400 min-w-[48px] text-center">
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              disabled={!isDocumentLoaded || zoom >= 3.0}
              onClick={onZoomIn}
              title="Zoom In (+)"
              aria-label="Zoom In"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ZoomIn className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!isDocumentLoaded}
              onClick={onFitToWidth}
              title="Fit Width"
              aria-label="Fit Width"
              aria-pressed={isDocumentLoaded && fitMode === "width"}
              className={cn(
                "px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ml-1 transition-colors",
                isDocumentLoaded && fitMode === "width"
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
              )}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Fit Width</span>
            </button>

            {onFitToPage && (
              <button
                type="button"
                disabled={!isDocumentLoaded}
                onClick={onFitToPage}
                title="Fit Page"
                aria-label="Fit Page"
                aria-pressed={isDocumentLoaded && fitMode === "page"}
                className={cn(
                  "px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition-colors",
                  isDocumentLoaded && fitMode === "page"
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                )}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Fit Page</span>
              </button>
            )}

            <button
              type="button"
              disabled={!isDocumentLoaded}
              onClick={onResetZoom ?? onFitToWidth}
              title="Reset Zoom to 100% (0)"
              aria-label="Reset Zoom"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {onRotateCurrentPage && (
            <button
              type="button"
              disabled={!isDocumentLoaded}
              onClick={onRotateCurrentPage}
              title="Rotate Current Page (90° Clockwise)"
              aria-label="Rotate Page"
              className="hidden sm:inline-flex p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          )}

          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              title="Keyboard Shortcuts (?)"
              aria-label="Keyboard Shortcuts"
              className="hidden sm:inline-flex p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          )}

          {/* Mobile Overflow Menu */}
          <div className="relative sm:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="More view options"
              className="p-1.5 rounded-md text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {mobileMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-48 rounded-xl border border-neutral-200 bg-white p-2 shadow-lg dark:border-neutral-800 dark:bg-neutral-900 z-50">
                <div className="flex items-center justify-between px-2 py-1.5 text-xs text-neutral-500">
                  <span>Zoom</span>
                  <span className="font-mono font-medium">
                    {Math.round(zoom * 100)}%
                  </span>
                </div>
                <div className="flex items-center justify-around py-1 border-y border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    disabled={!isDocumentLoaded || zoom <= 0.25}
                    onClick={onZoomOut}
                    className="p-1.5 text-neutral-700 disabled:opacity-40"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!isDocumentLoaded || zoom >= 3.0}
                    onClick={onZoomIn}
                    className="p-1.5 text-neutral-700 disabled:opacity-40"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!isDocumentLoaded}
                    onClick={onResetZoom ?? onFitToWidth}
                    className="p-1.5 text-neutral-700 disabled:opacity-40"
                    aria-label="Reset zoom"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={!isDocumentLoaded}
                  onClick={() => {
                    onFitToWidth();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md disabled:opacity-40 mt-1"
                >
                  <MoveHorizontal className="w-3.5 h-3.5" />
                  <span>Fit Width</span>
                </button>
                {onFitToPage && (
                  <button
                    type="button"
                    disabled={!isDocumentLoaded}
                    onClick={() => {
                      onFitToPage();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md disabled:opacity-40"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Fit Page</span>
                  </button>
                )}
                {onRotateCurrentPage && (
                  <button
                    type="button"
                    disabled={!isDocumentLoaded}
                    onClick={() => {
                      onRotateCurrentPage();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md disabled:opacity-40"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Rotate Current Page</span>
                  </button>
                )}
                {onOpenShortcuts && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenShortcuts();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>Keyboard Shortcuts</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Secondary Contextual Tool Property Strip */}
      {isDocumentLoaded &&
        (activeTool === "text" ||
          activeTool === "draw" ||
          activeTool === "highlight") && (
          <div className="h-9 px-4 bg-neutral-50 dark:bg-neutral-900/60 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-4 text-xs overflow-x-auto scrollbar-none animate-in fade-in duration-150">
            {/* TEXT TOOL SETTINGS */}
            {activeTool === "text" && (
              <>
                <span className="font-medium text-neutral-600 dark:text-neutral-400 shrink-0">
                  Text Properties:
                </span>

                {/* Font Size */}
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-neutral-500">Size:</span>
                  <select
                    value={toolSettings.fontSize}
                    onChange={(e) =>
                      onUpdateToolSettings?.({
                        fontSize: Number(e.target.value),
                      })
                    }
                    className="text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-md px-1.5 py-0.5 text-neutral-800 dark:text-neutral-200"
                  >
                    {[12, 14, 16, 18, 20, 24, 32].map((size) => (
                      <option key={size} value={size}>
                        {size} pt
                      </option>
                    ))}
                  </select>
                </div>

                {/* Font Family */}
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-neutral-500">Font:</span>
                  <select
                    value={toolSettings.fontFamily}
                    onChange={(e) =>
                      onUpdateToolSettings?.({
                        fontFamily: e.target.value as "Helvetica" | "TimesRoman" | "Courier",
                      })
                    }
                    className="text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-md px-1.5 py-0.5 text-neutral-800 dark:text-neutral-200"
                  >
                    <option value="Helvetica">Helvetica (Sans)</option>
                    <option value="TimesRoman">Times (Serif)</option>
                    <option value="Courier">Courier (Mono)</option>
                  </select>
                </div>

                {/* Color Palette */}
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-neutral-500">Color:</span>
                  {EDITOR_COLOR_PALETTE.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => onUpdateToolSettings?.({ textColor: c.hex })}
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={toolSettings.textColor === c.hex}
                      className={cn(
                        "w-6 h-6 rounded-full border transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600",
                        toolSettings.textColor === c.hex
                          ? "ring-2 ring-blue-500 scale-110 border-white"
                          : "border-neutral-300 dark:border-neutral-600 hover:scale-105"
                      )}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </>
            )}

            {/* DRAW PEN SETTINGS */}
            {activeTool === "draw" && (
              <>
                <span className="font-medium text-neutral-600 dark:text-neutral-400 shrink-0">
                  Pen Properties:
                </span>

                {/* Stroke Width */}
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-neutral-500">Thickness:</span>
                  <select
                    value={toolSettings.strokeWidth}
                    onChange={(e) =>
                      onUpdateToolSettings?.({
                        strokeWidth: Number(e.target.value),
                      })
                    }
                    className="text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-md px-1.5 py-0.5 text-neutral-800 dark:text-neutral-200"
                  >
                    {[2, 3, 4, 6, 8].map((w) => (
                      <option key={w} value={w}>
                        {w} px
                      </option>
                    ))}
                  </select>
                </div>

                {/* Pen Color */}
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-neutral-500">Color:</span>
                  {EDITOR_COLOR_PALETTE.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => onUpdateToolSettings?.({ strokeColor: c.hex })}
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={toolSettings.strokeColor === c.hex}
                      className={cn(
                        "w-6 h-6 rounded-full border transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600",
                        toolSettings.strokeColor === c.hex
                          ? "ring-2 ring-blue-500 scale-110 border-white"
                          : "border-neutral-300 dark:border-neutral-600 hover:scale-105"
                      )}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </>
            )}

            {/* HIGHLIGHT SETTINGS */}
            {activeTool === "highlight" && (
              <>
                <span className="font-medium text-neutral-600 dark:text-neutral-400 shrink-0">
                  Highlight Properties:
                </span>

                {/* Highlight Color */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] text-neutral-500">Color:</span>
                  {highlightPalette.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() =>
                        onUpdateToolSettings?.({ highlightColor: c.hex })
                      }
                      title={c.label}
                      className={cn(
                        "w-4 h-4 rounded-full border transition-all",
                        toolSettings.highlightColor === c.hex
                          ? "ring-2 ring-blue-500 scale-110 border-white"
                          : "border-neutral-300 dark:border-neutral-600 hover:scale-105"
                      )}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>

                {/* Highlight Opacity */}
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-neutral-500">Opacity:</span>
                  <select
                    value={toolSettings.highlightOpacity}
                    onChange={(e) =>
                      onUpdateToolSettings?.({
                        highlightOpacity: Number(e.target.value),
                      })
                    }
                    className="text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-md px-1.5 py-0.5 text-neutral-800 dark:text-neutral-200"
                  >
                    <option value={0.2}>20% (Light)</option>
                    <option value={0.35}>35% (Normal)</option>
                    <option value={0.5}>50% (Strong)</option>
                  </select>
                </div>
              </>
            )}
          </div>
        )}
    </div>
  );
}
