"use client";

import * as React from "react";
import {
  EditorTool,
  PageDimensions,
  PageRotation,
  PDFTextBlock,
} from "@/types/pdf";
import {
  pdfRectToScreenRect,
  CoordinateTransformOptions,
} from "@/lib/pdf/annotations";

export interface TextLayerProps {
  pageIndex: number;
  rotation: PageRotation;
  dimensions: PageDimensions;
  zoom: number;
  activeTool: EditorTool;
  blocks: PDFTextBlock[];
  selectedBlockId: string | null;
  onSelectBlock: (block: PDFTextBlock | null) => void;
}

/**
 * Interactive TextLayer for Phase 7.1.
 * Renders selectable bounding outlines over existing PDF text blocks,
 * synchronized with canvas zoom and page rotation.
 */
export function TextLayer({
  pageIndex,
  rotation,
  dimensions,
  zoom,
  activeTool,
  blocks,
  selectedBlockId,
  onSelectBlock,
}: TextLayerProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  const transformOpts: CoordinateTransformOptions = {
    width: dimensions.width,
    height: dimensions.height,
    zoom,
    rotation,
  };

  // Keyboard shortcut: Escape to deselect active text block
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedBlockId) {
        onSelectBlock(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedBlockId, onSelectBlock]);

  // If active tool is not 'select', disable text interaction completely so
  // drawing, panning, or annotation placement are not intercepted.
  const isSelectMode = activeTool === "select";

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={`Existing Text Layer Page ${pageIndex + 1}`}
      className="absolute inset-0 z-10 overflow-hidden pointer-events-none select-none"
    >
      {blocks.map((block) => {
        const isSelected = selectedBlockId === block.id;
        const screenRect = pdfRectToScreenRect(block.bounds, transformOpts);

        // Guard against zero-dimension boxes
        if (screenRect.width <= 0 || screenRect.height <= 0) {
          return null;
        }

        return (
          <div
            key={block.id}
            data-testid={`text-block-${block.id}`}
            role="button"
            tabIndex={isSelectMode ? 0 : -1}
            aria-label={`Select text: "${block.text}"`}
            aria-pressed={isSelected}
            onClick={(e) => {
              if (!isSelectMode) return;
              e.stopPropagation();
              onSelectBlock(isSelected ? null : block);
            }}
            onKeyDown={(e) => {
              if (!isSelectMode) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onSelectBlock(isSelected ? null : block);
              }
            }}
            style={{
              left: `${screenRect.x}px`,
              top: `${screenRect.y}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
              pointerEvents: isSelectMode ? "auto" : "none",
            }}
            title={
              isSelectMode
                ? `Click to inspect text block: "${block.text.slice(0, 40)}${
                    block.text.length > 40 ? "..." : ""
                  }"`
                : undefined
            }
            className={`absolute group transition-colors duration-100 ${
              isSelectMode ? "cursor-pointer" : "pointer-events-none"
            } ${
              isSelected
                ? "border-2 border-blue-600 bg-blue-500/15 shadow-sm ring-2 ring-blue-400/40 rounded-xs z-20"
                : "border border-transparent hover:border-blue-400/80 hover:bg-blue-500/10 rounded-xs z-10"
            }`}
          >
            {/* Corner resize/selection indicators when selected */}
            {isSelected && (
              <>
                <span className="absolute -top-1 -left-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -top-1 -right-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -bottom-1 -left-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />
                <span className="absolute -bottom-1 -right-1 w-2 h-2 bg-blue-600 rounded-full border border-white" />

                {/* Subtle indicator pill */}
                <div className="absolute -top-6 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-blue-600 text-white text-[10px] font-medium shadow-sm whitespace-nowrap pointer-events-none">
                  <span>Text: {block.style.fontSize}pt</span>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

