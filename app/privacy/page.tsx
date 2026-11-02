import * as React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  ArrowLeft,
  Lock,
  Cpu,
  Trash2,
  AlertTriangle,
  FileCheck,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";

export const metadata = {
  title: "Privacy & Local Processing Architecture — PDF Editor",
  description:
    "Learn how our privacy-first browser architecture guarantees your documents never leave your device.",
};

export default function PrivacyPage() {
  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-neutral-950">
      <Header />

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8 max-w-3xl mx-auto w-full">
        {/* Back Link */}
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>

        {/* Title */}
        <div className="space-y-3 border-b border-neutral-200 dark:border-neutral-800 pb-8 mb-8">
          <div className="flex items-center gap-2">
            <Badge variant="success" className="gap-1.5 py-1 px-3 text-xs">
              <ShieldCheck className="w-3.5 h-3.5" />
              100% Client-Side Architecture
            </Badge>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            Privacy & Document Processing Notice
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
            We built this application with a strict zero-upload guarantee. Here is
            exactly how your files and data are handled in memory.
          </p>
        </div>

        {/* Privacy Commitments Grid */}
        <div className="space-y-8 text-neutral-700 dark:text-neutral-300 text-sm leading-relaxed">
          {/* Section 1 */}
          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <Cpu className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2>Local In-Browser Processing</h2>
            </div>
            <p>
              When you open, view, edit, merge, split, or convert documents in this
              editor, your files are read directly into your web browser&apos;s
              local memory via the standard HTML5 File and WebAssembly APIs.
            </p>
            <p>
              At no point are your document bytes transferred over the network to
              any remote server, database, cloud storage provider, or third-party
              backend.
            </p>
          </section>

          {/* Section 2 */}
          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <Lock className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2>No Telemetry on Document Content</h2>
            </div>
            <p>
              Our application does not extract, scan, index, or log the text,
              images, names, or metadata of your documents. No user tracking,
              advertising trackers, or content telemetry scripts are embedded.
            </p>
          </section>

          {/* Section 3 */}
          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <Trash2 className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <h2>Memory Disposal & Data Lifecycle</h2>
            </div>
            <p>
              When you close a document, click &ldquo;Close&rdquo;, open another file, or
              navigate away from the application:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              <li>PDF.js worker memory is immediately destroyed and reclaimed.</li>
              <li>Local Object URLs created for previews are revoked.</li>
              <li>Canvas render contexts and cached thumbnails are cleared.</li>
              <li>No document residues persist in your browser&apos;s LocalStorage.</li>
            </ul>
          </section>

          {/* Section 4: Honest Exceptions & Scope */}
          <section className="space-y-3 p-5 rounded-2xl bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-2.5 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <h2>Scope & Honest Boundaries</h2>
            </div>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Because all computation occurs locally on your device:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              <li>
                <strong>Browser Crashes:</strong> If your browser tab crashes or is closed
                abruptly, in-progress unsaved edits cannot be recovered from any
                server.
              </li>
              <li>
                <strong>Browser Extensions:</strong> Malicious or intrusive third-party
                browser extensions running on your machine may inspect webpage DOM
                content. We recommend using a clean browser profile or incognito mode
                for sensitive records.
              </li>
              <li>
                <strong>Future Optional Integrations:</strong> If optional future
                cloud-based capabilities (such as high-complexity OCR or AI document
                analysis) are ever added in later phases, they will strictly require
                your explicit opt-in confirmation before sending any data.
              </li>
            </ul>
          </section>

          {/* Section 5: Verification */}
          <section className="space-y-3 pt-2">
            <div className="flex items-center gap-2.5 text-base font-semibold text-neutral-900 dark:text-neutral-100">
              <FileCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h2>Independent Verification</h2>
            </div>
            <p>
              You can independently verify these privacy claims at any time by
              opening your browser&apos;s Developer Tools (F12) and monitoring the{" "}
              <strong>Network</strong> tab. You will see zero outbound document
              upload requests when viewing, editing, merging, splitting, or
              exporting files.
            </p>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}

