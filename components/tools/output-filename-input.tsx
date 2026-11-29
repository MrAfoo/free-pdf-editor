"use client";

import * as React from "react";
import { sanitizeOutputFilename } from "@/lib/pdf/save-file";

export interface OutputFilenameInputProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  placeholder?: string;
  extension?: string;
}

/**
 * Shared inline filename input with live filename sanitization & validation
 * reused across standalone tool pages (/tools/merge, /tools/split, /tools/images-to-pdf, /tools/pdf-to-images).
 */
export function OutputFilenameInput({
  id = "tool-output-filename",
  value,
  onChange,
  disabled = false,
  placeholder = "output.pdf",
  extension = ".pdf",
}: OutputFilenameInputProps) {
  const sanitized = React.useMemo(
    () => sanitizeOutputFilename(value, extension),
    [value, extension]
  );

  return (
    <div className="flex flex-col gap-1 w-full sm:w-64">
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className="text-xs font-medium text-neutral-600 dark:text-neutral-400 shrink-0"
        >
          Save as
        </label>
        <input
          id={id}
          type="text"
          aria-label="Output PDF filename"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 ${
            !sanitized.valid
              ? "border-red-500 focus:ring-red-500/30"
              : "border-neutral-300 dark:border-neutral-700 focus:ring-blue-500/30"
          }`}
        />
      </div>
      {!sanitized.valid && (
        <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
          {sanitized.error}
        </p>
      )}
    </div>
  );
}
