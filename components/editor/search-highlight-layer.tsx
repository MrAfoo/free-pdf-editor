"use client";

import * as React from "react";
import { pdfRectToScreenRect } from "@/lib/pdf/annotations";
import type { PdfSearchMatch } from "@/lib/pdf/search";
import type { PageDimensions, PageRotation } from "@/types/pdf";

export interface SearchHighlightLayerProps {
  matches: PdfSearchMatch[];
  activeMatchId: string | null;
  dimensions: PageDimensions;
  rotation: PageRotation;
  zoom: number;
}

export function SearchHighlightLayer({
  matches,
  activeMatchId,
  dimensions,
  rotation,
  zoom,
}: SearchHighlightLayerProps) {
  if (matches.length === 0) return null;

  const opts = {
    pdfWidth: dimensions.width,
    pdfHeight: dimensions.height,
    rotation,
    zoom,
  };

  return (
    <div
      aria-label="Search highlights"
      className="absolute inset-0 z-[12] pointer-events-none overflow-hidden select-none"
    >
      {matches.map((match) => {
        const screenRect = pdfRectToScreenRect(match.rect, opts);
        const isActive = match.id === activeMatchId;

        return (
          <div
            key={match.id}
            data-testid={`search-match-${match.matchIndex}`}
            data-active={isActive ? "true" : "false"}
            style={{
              left: `${screenRect.x}px`,
              top: `${screenRect.y}px`,
              width: `${screenRect.width}px`,
              height: `${screenRect.height}px`,
            }}
            className={
              isActive
                ? "absolute rounded-xs bg-orange-400/55 ring-2 ring-orange-500 shadow-xs"
                : "absolute rounded-xs bg-yellow-300/45 border border-yellow-500/70"
            }
          />
        );
      })}
    </div>
  );
}
