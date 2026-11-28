"use client";

import * as React from "react";
import { ChevronRight, ChevronDown, ExternalLink, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PDFPageInfo } from "@/types/pdf";
import { PdfOutlineItem, resolveOutlineTargetPageIndex } from "@/lib/pdf/outline";

export interface OutlineTreeProps {
  items: PdfOutlineItem[];
  pages: PDFPageInfo[];
  selectedPageIndex: number;
  onSelectPage: (pageIndex: number) => void;
}

interface VisibleOutlineEntry {
  item: PdfOutlineItem;
  depth: number;
  parentId: string | null;
}

function flattenVisibleOutline(
  items: PdfOutlineItem[],
  collapsedIds: Set<string>,
  depth = 1,
  parentId: string | null = null,
  acc: VisibleOutlineEntry[] = []
): VisibleOutlineEntry[] {
  for (const item of items) {
    acc.push({ item, depth, parentId });
    if (item.children.length > 0 && !collapsedIds.has(item.id)) {
      flattenVisibleOutline(item.children, collapsedIds, depth + 1, item.id, acc);
    }
  }
  return acc;
}

export function OutlineTree({
  items,
  pages,
  selectedPageIndex,
  onSelectPage,
}: OutlineTreeProps) {
  const [collapsedIds, setCollapsedIds] = React.useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const itemRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());

  const visibleEntries = React.useMemo(
    () => flattenVisibleOutline(items, collapsedIds),
    [items, collapsedIds]
  );

  const visibleIndexById = React.useMemo(() => {
    const map = new Map<string, number>();
    visibleEntries.forEach((entry, idx) => map.set(entry.item.id, idx));
    return map;
  }, [visibleEntries]);

  const toggleCollapse = React.useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const focusEntry = React.useCallback((id: string) => {
    setFocusedId(id);
    const el = itemRefs.current.get(id);
    if (el) {
      el.focus();
    }
  }, []);

  const handleActivate = React.useCallback(
    (item: PdfOutlineItem, currentPageIndex: number | null) => {
      if (currentPageIndex !== null) {
        onSelectPage(currentPageIndex);
        return;
      }
      if (item.isExternalUrl && item.url) {
        // Explicit user activation only (never auto-navigate on load); safe schemes pre-validated.
        window.open(item.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (item.children.length > 0 && item.originalPageIndex === null && !item.unsafeExternalUrl) {
        toggleCollapse(item.id);
      }
    },
    [onSelectPage, toggleCollapse]
  );

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    entry: VisibleOutlineEntry,
    currentPageIndex: number | null
  ) => {
    const { item, parentId } = entry;
    const currentIdx = visibleIndexById.get(item.id) ?? 0;
    const hasChildren = item.children.length > 0;
    const isCollapsed = collapsedIds.has(item.id);

    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        const nextEntry = visibleEntries[currentIdx + 1];
        if (nextEntry) focusEntry(nextEntry.item.id);
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        const prevEntry = visibleEntries[currentIdx - 1];
        if (prevEntry) focusEntry(prevEntry.item.id);
        break;
      }
      case "ArrowRight": {
        e.preventDefault();
        if (hasChildren) {
          if (isCollapsed) {
            toggleCollapse(item.id);
          } else if (item.children[0]) {
            focusEntry(item.children[0].id);
          }
        }
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        if (hasChildren && !isCollapsed) {
          toggleCollapse(item.id);
        } else if (parentId) {
          focusEntry(parentId);
        }
        break;
      }
      case "Home": {
        e.preventDefault();
        if (visibleEntries[0]) focusEntry(visibleEntries[0].item.id);
        break;
      }
      case "End": {
        e.preventDefault();
        const last = visibleEntries[visibleEntries.length - 1];
        if (last) focusEntry(last.item.id);
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        handleActivate(item, currentPageIndex);
        break;
      }
      default:
        break;
    }
  };

  const renderNodes = (
    nodes: PdfOutlineItem[],
    depth: number,
    parentId: string | null
  ): React.ReactNode => {
    return nodes.map((item) => {
      const hasChildren = item.children.length > 0;
      const isCollapsed = collapsedIds.has(item.id);
      const currentPageIndex = resolveOutlineTargetPageIndex(item.originalPageIndex, pages);
      const isDeletedTarget = item.originalPageIndex !== null && currentPageIndex === null;
      const isUnresolved =
        item.originalPageIndex === null && !item.url && !hasChildren;
      const isDisabled = isDeletedTarget || item.unsafeExternalUrl || isUnresolved;
      const isActive = currentPageIndex !== null && currentPageIndex === selectedPageIndex;

      const effectiveFocusId =
        focusedId && visibleIndexById.has(focusedId)
          ? focusedId
          : visibleEntries[0]?.item.id;
      const tabIndex = effectiveFocusId === item.id ? 0 : -1;

      const paddingLeftPx = 8 + (depth - 1) * 14;

      let statusTitle = item.title;
      if (isDeletedTarget) {
        statusTitle = `${item.title} (target page deleted)`;
      } else if (item.unsafeExternalUrl) {
        statusTitle = `${item.title} (unsafe external URL blocked)`;
      } else if (item.url) {
        statusTitle = `${item.title} — External link: ${item.url}`;
      } else if (currentPageIndex !== null) {
        statusTitle = `${item.title} (Page ${currentPageIndex + 1})`;
      }

      return (
        <li key={item.id} role="none">
          <div
            ref={(el) => {
              if (el) {
                itemRefs.current.set(item.id, el);
              } else {
                itemRefs.current.delete(item.id);
              }
            }}
            role="treeitem"
            aria-level={depth}
            aria-expanded={hasChildren ? !isCollapsed : undefined}
            aria-selected={isActive}
            aria-disabled={isDisabled || undefined}
            tabIndex={tabIndex}
            title={statusTitle}
            onFocus={() => setFocusedId(item.id)}
            onKeyDown={(e) =>
              handleKeyDown(e, { item, depth, parentId }, currentPageIndex)
            }
            onClick={() => {
              if (isDisabled) return;
              handleActivate(item, currentPageIndex);
            }}
            style={{ paddingLeft: `${paddingLeftPx}px` }}
            className={cn(
              "group flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
              isDisabled
                ? "opacity-45 cursor-not-allowed text-neutral-400 dark:text-neutral-500"
                : "cursor-pointer hover:bg-neutral-200/70 dark:hover:bg-neutral-800/80 text-neutral-700 dark:text-neutral-200",
              isActive &&
                !isDisabled &&
                "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-medium"
            )}
          >
            {hasChildren ? (
              <button
                type="button"
                tabIndex={-1}
                aria-label={isCollapsed ? `Expand ${item.title}` : `Collapse ${item.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(item.id);
                }}
                className="w-4 h-4 shrink-0 flex items-center justify-center rounded hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-neutral-500"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}

            <span
              className={cn(
                "flex-1 truncate",
                item.bold && "font-semibold",
                item.italic && "italic"
              )}
            >
              {item.title}
            </span>

            {currentPageIndex !== null && (
              <span className="shrink-0 text-[10px] tabular-nums text-neutral-400 dark:text-neutral-500">
                {currentPageIndex + 1}
              </span>
            )}

            {isDeletedTarget && (
              <span className="shrink-0 text-[10px] px-1 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-800 text-neutral-500">
                Deleted
              </span>
            )}

            {item.url && !item.unsafeExternalUrl && (
              <ExternalLink
                className="w-3 h-3 shrink-0 text-neutral-400"
                aria-label="External link"
              />
            )}

            {item.unsafeExternalUrl && (
              <ShieldAlert
                className="w-3 h-3 shrink-0 text-amber-500"
                aria-label="Unsafe URL blocked"
              />
            )}
          </div>

          {hasChildren && !isCollapsed && (
            <ul role="group" className="space-y-0.5 mt-0.5">
              {renderNodes(item.children, depth + 1, item.id)}
            </ul>
          )}
        </li>
      );
    });
  };

  return (
    <ul role="tree" aria-label="Document Bookmarks" className="space-y-0.5">
      {renderNodes(items, 1, null)}
    </ul>
  );
}
