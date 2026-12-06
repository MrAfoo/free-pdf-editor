"use client";

import * as React from "react";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogCloseButton,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { EDITOR_SHORTCUTS_LIST } from "@/lib/pdf/shortcuts";

export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogCloseButton onClose={() => onOpenChange(false)} />
      <DialogHeader>
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
            <Keyboard className="w-4 h-4" />
          </div>
          <div>
            <DialogTitle>Keyboard Shortcuts</DialogTitle>
            <DialogDescription>
              Quick navigation, tool switching, and zoom controls inside the editor.
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      <div className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[60vh] overflow-y-auto pr-1">
        {EDITOR_SHORTCUTS_LIST.map((entry) => (
          <div
            key={entry.description}
            className="py-2 flex items-center justify-between gap-4 text-xs"
          >
            <span className="text-neutral-700 dark:text-neutral-300">
              {entry.description}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {entry.keys.map((k, idx) => (
                <React.Fragment key={k}>
                  {idx > 0 && (
                    <span className="text-[10px] text-neutral-400">/</span>
                  )}
                  <kbd className="px-2 py-0.5 font-mono text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-md text-neutral-800 dark:text-neutral-200 shadow-2xs">
                    {k}
                  </kbd>
                </React.Fragment>
              ))}
            </div>
          </div>
        ))}
      </div>

      <DialogFooter>
        <Button type="button" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
