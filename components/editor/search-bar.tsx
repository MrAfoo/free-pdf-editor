"use client";

import * as React from "react";
import { ChevronDown, ChevronUp, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchBarProps {
  open: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  wholeWord: boolean;
  onToggleWholeWord: () => void;
  matchesCount: number;
  activeMatchIndex: number;
  isSearching: boolean;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function SearchBar({
  open,
  query,
  onQueryChange,
  caseSensitive,
  onToggleCaseSensitive,
  wholeWord,
  onToggleWholeWord,
  matchesCount,
  activeMatchIndex,
  isSearching,
  onNext,
  onPrev,
  onClose,
}: SearchBarProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open]);

  if (!open) return null;

  const hasQuery = query.length > 0;
  const countLabel = isSearching
    ? "Searching…"
    : !hasQuery
    ? ""
    : matchesCount === 0
    ? "No matches"
    : `Match ${activeMatchIndex >= 0 ? activeMatchIndex + 1 : 1} of ${matchesCount}`;

  return (
    <div
      role="search"
      aria-label="Search document"
      className="fixed top-[112px] right-4 z-40 flex flex-wrap items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-xl px-2.5 py-2 text-xs max-w-[calc(100vw-2rem)]"
    >
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (e.shiftKey) {
                onPrev();
              } else {
                onNext();
              }
            }
          }}
          placeholder="Find in document…"
          aria-label="Search text in document"
          className="w-44 sm:w-56 pl-7 pr-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
        />
      </div>

      {/* Case Sensitive Toggle */}
      <button
        type="button"
        onClick={onToggleCaseSensitive}
        aria-pressed={caseSensitive}
        aria-label="Match case"
        title="Match case"
        className={cn(
          "px-2 py-1 rounded-md font-mono text-[11px] font-semibold border transition-colors",
          caseSensitive
            ? "bg-blue-600 text-white border-blue-600"
            : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700"
        )}
      >
        Aa
      </button>

      {/* Whole Word Toggle */}
      <button
        type="button"
        onClick={onToggleWholeWord}
        aria-pressed={wholeWord}
        aria-label="Match whole word"
        title="Match whole word"
        className={cn(
          "px-2 py-1 rounded-md font-mono text-[11px] font-semibold border transition-colors",
          wholeWord
            ? "bg-blue-600 text-white border-blue-600"
            : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700"
        )}
      >
        W
      </button>

      {/* Match Counter */}
      {countLabel && (
        <span
          aria-live="polite"
          className="px-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-300 min-w-[78px] text-center flex items-center justify-center gap-1"
        >
          {isSearching && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
          <span>{countLabel}</span>
        </span>
      )}

      {/* Prev / Next Navigation */}
      <div className="flex items-center gap-0.5 border-l border-neutral-200 dark:border-neutral-800 pl-1.5">
        <button
          type="button"
          onClick={onPrev}
          disabled={matchesCount === 0}
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          className="p-1 rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={matchesCount === 0}
          aria-label="Next match"
          title="Next match (Enter)"
          className="p-1 rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {/* Close Button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close search"
        title="Close search (Esc)"
        className="p-1 rounded-md text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
