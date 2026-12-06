"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "pdf-editor-theme";
const THEME_CHANGE_EVENT = "pdf-theme-change";

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  title: string;
}> = [
  { value: "system", label: "System", title: "Follow system appearance" },
  { value: "light", label: "Light", title: "Use light theme" },
  { value: "dark", label: "Dark", title: "Use dark theme" },
];

/**
 * Normalizes any persisted string into a valid theme preference.
 */
export function parseThemePreference(value: string | null | undefined): ThemePreference {
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

/**
 * Reads only the persisted theme preference from localStorage.
 */
export function readStoredThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/**
 * Resolves whether dark mode should be active for a preference and OS setting.
 */
export function resolveThemeDark(preference: ThemePreference, prefersDark: boolean): boolean {
  if (preference === "dark") return true;
  if (preference === "light") return false;
  return prefersDark;
}

/**
 * Applies Tailwind dark/light root classes for the given preference without FOUC.
 */
export function applyThemePreference(preference: ThemePreference): boolean {
  if (typeof document === "undefined") return false;
  const prefersDark =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false;
  const isDark = resolveThemeDark(preference, prefersDark);
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.classList.toggle("light", !isDark);
  root.dataset.themePreference = preference;
  return isDark;
}

/**
 * Persists only the theme preference string, applies root classes, and notifies listeners.
 */
export function setThemePreference(preference: ThemePreference): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Ignore storage quota/privacy-mode errors; classList update still works in-memory.
    }
    applyThemePreference(preference);
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT));
  }
}

/**
 * Inline pre-paint script inserted into `<head>` so dark/light classes apply before first paint.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_STORAGE_KEY}");if(p!=="light"&&p!=="dark"){p="system";}var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var d=p==="dark"||(p==="system"&&m);var r=document.documentElement;r.classList.toggle("dark",d);r.classList.toggle("light",!d);r.dataset.themePreference=p;}catch(e){}})();`;

function subscribeThemeStore(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      applyThemePreference(readStoredThemePreference());
      callback();
    }
  };
  const onCustom = () => callback();

  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_CHANGE_EVENT, onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_CHANGE_EVENT, onCustom);
  };
}

function getServerThemeSnapshot(): ThemePreference {
  return "system";
}

function renderThemeIcon(preference: ThemePreference) {
  if (preference === "light") return <Sun className="w-3.5 h-3.5" />;
  if (preference === "dark") return <Moon className="w-3.5 h-3.5" />;
  return <Monitor className="w-3.5 h-3.5" />;
}

export interface ThemeToggleProps {
  className?: string;
}

/**
 * Theme switcher supporting `system`, `light`, and `dark` modes backed by localStorage.
 */
export function ThemeToggle({ className = "" }: ThemeToggleProps) {
  const preference = useSyncExternalStore(
    subscribeThemeStore,
    readStoredThemePreference,
    getServerThemeSnapshot,
  );

  // Keep root classes synced when OS color-scheme changes while preference is "system".
  useEffect(() => {
    applyThemePreference(preference);
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = () => {
      if (readStoredThemePreference() === "system") {
        applyThemePreference("system");
      }
    };
    media.addEventListener("change", handleMediaChange);
    return () => media.removeEventListener("change", handleMediaChange);
  }, [preference]);

  return (
    <div
      role="group"
      aria-label="Theme"
      className={`inline-flex items-center rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-100/80 dark:bg-neutral-900 p-0.5 ${className}`}
    >
      {THEME_OPTIONS.map((opt) => {
        const active = preference === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => setThemePreference(opt.value)}
            aria-pressed={active}
            aria-label={`${opt.label} theme`}
            title={opt.title}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              active
                ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
            }`}
          >
            {renderThemeIcon(opt.value)}
            <span className="hidden md:inline">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
