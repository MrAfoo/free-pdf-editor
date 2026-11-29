import * as React from "react";
import Link from "next/link";
import {
  FileEdit,
  Files,
  Scissors,
  Image as ImageIcon,
  FileImage,
  ArrowRight,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface ToolCardProps {
  id: string;
  name: string;
  description: string;
  iconName: "editor" | "merge" | "split" | "images-to-pdf" | "pdf-to-images";
  path: string;
  phase: number;
  isAvailable: boolean;
}

export function ToolCard({
  name,
  description,
  iconName,
  path,
  phase,
  isAvailable,
}: ToolCardProps) {
  const getIcon = () => {
    switch (iconName) {
      case "editor":
        return <FileEdit className="w-6 h-6 text-blue-600 dark:text-blue-400" />;
      case "merge":
        return <Files className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />;
      case "split":
        return <Scissors className="w-6 h-6 text-amber-600 dark:text-amber-400" />;
      case "images-to-pdf":
        return <ImageIcon className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />;
      case "pdf-to-images":
        return <FileImage className="w-6 h-6 text-sky-600 dark:text-sky-400" />;
      default:
        return <FileEdit className="w-6 h-6 text-blue-600 dark:text-blue-400" />;
    }
  };

  return (
    <div
      className={cn(
        "group relative flex flex-col justify-between p-6 rounded-2xl border transition-all duration-200",
        isAvailable
          ? "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-blue-400 dark:hover:border-blue-600 hover:shadow-md"
          : "bg-neutral-50/70 dark:bg-neutral-900/40 border-neutral-200/80 dark:border-neutral-800/80"
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-3 mb-4">
          <div
            className={cn(
              "w-12 h-12 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105",
              isAvailable
                ? "bg-blue-50 dark:bg-blue-950/40"
                : "bg-neutral-100 dark:bg-neutral-800"
            )}
          >
            {getIcon()}
          </div>

          {isAvailable ? (
            <Badge variant="success" className="gap-1 text-[11px]">
              <CheckCircle2 className="w-3 h-3" />
              Ready
            </Badge>
          ) : (
            <Badge variant="secondary" className="gap-1 text-[11px] text-neutral-500">
              <Clock className="w-3 h-3" />
              Phase {phase} Planned
            </Badge>
          )}
        </div>

        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
          {name}
        </h3>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed mb-6">
          {description}
        </p>
      </div>

      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/60 mt-auto flex items-center justify-between">
        {isAvailable ? (
          <Link
            href={path}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
          >
            <span>Launch Tool</span>
            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
          </Link>
        ) : (
          <Link
            href={path}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 transition-colors"
          >
            <span>View Tool Overview</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        )}
      </div>
    </div>
  );
}

