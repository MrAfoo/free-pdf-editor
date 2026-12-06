import * as React from "react";
import Link from "next/link";
import { ShieldCheck, Lock, Cpu } from "lucide-react";

export function Footer() {
  return (
    <footer className="w-full border-t border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950/50 py-10 px-4 sm:px-6 lg:px-8 mt-auto">
      <div className="mx-auto max-w-7xl">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
              PDF Editor & Suite
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed mb-4">
              A modern, reliable PDF editor and utility suite built with Next.js,
              TypeScript, and Tailwind CSS. All core operations run strictly in your
              web browser.
            </p>
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>Zero server document storage</span>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
              Privacy & Principles
            </h3>
            <ul className="space-y-2 text-xs text-neutral-600 dark:text-neutral-400">
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                <span>Files stay inside your browser memory during editing.</span>
              </li>
              <li className="flex items-start gap-2">
                <Cpu className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                <span>Rendering and modifications happen client-side.</span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                <span>No analytics on document contents or sensitive data.</span>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
              Navigation
            </h3>
            <ul className="space-y-1.5 text-xs">
              <li>
                <Link
                  href="/"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  Home & Tools
                </Link>
              </li>
              <li>
                <Link
                  href="/editor"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  PDF Editor Shell
                </Link>
              </li>
              <li>
                <Link
                  href="/tools/merge"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  Merge PDFs
                </Link>
              </li>
              <li>
                <Link
                  href="/tools/split"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  Split & Extract Pages
                </Link>
              </li>
              <li>
                <Link
                  href="/tools/images-to-pdf"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  Images to PDF
                </Link>
              </li>
              <li>
                <Link
                  href="/tools/pdf-to-images"
                  className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors"
                >
                  PDF to Images
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium transition-colors"
                >
                  Privacy & Local Architecture
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© 2026 PDF Editor. Browser-based PDF productivity.</p>
          <p className="flex items-center gap-1">
            <span>Built for privacy, speed, and accuracy</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
