import * as React from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatusType = "info" | "success" | "warning" | "error";

export interface StatusMessageProps extends React.HTMLAttributes<HTMLDivElement> {
  type?: StatusType;
  title?: string;
  onDismiss?: () => void;
}

export function StatusMessage({
  type = "info",
  title,
  children,
  onDismiss,
  className,
  ...props
}: StatusMessageProps) {
  const configs = {
    info: {
      container:
        "bg-blue-50/80 border-blue-200 text-blue-900 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-200",
      icon: <Info className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />,
    },
    success: {
      container:
        "bg-emerald-50/80 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200",
      icon: (
        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
      ),
    },
    warning: {
      container:
        "bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200",
      icon: (
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
      ),
    },
    error: {
      container:
        "bg-red-50/80 border-red-200 text-red-900 dark:bg-red-950/30 dark:border-red-800 dark:text-red-200",
      icon: (
        <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
      ),
    },
  };

  const config = configs[type];

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
      className={cn(
        "relative flex items-start gap-3 p-4 rounded-xl border text-sm transition-all",
        config.container,
        className
      )}
      {...props}
    >
      {config.icon}
      <div className="flex-1">
        {title && <h4 className="font-semibold mb-1 leading-snug">{title}</h4>}
        <div className="text-sm opacity-90 leading-relaxed">{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-md p-1 opacity-70 hover:opacity-100 transition-opacity focus:outline-none focus:ring-2 focus:ring-offset-1"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

