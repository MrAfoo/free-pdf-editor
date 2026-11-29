"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Zap,
  Lock,
  Layers,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Dropzone } from "@/components/upload/dropzone";
import { GlobalDropOverlay } from "@/components/upload/global-drop-overlay";
import { setPendingPdfFile } from "@/lib/pdf/pending-file";
import { ToolCard } from "@/components/tools/tool-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  const router = useRouter();

  const handleFileSelected = (file?: File) => {
    if (file) {
      setPendingPdfFile(file);
    }
    // Navigate straight to the editor
    router.push("/editor");
  };

  const tools = [
    {
      id: "editor",
      name: "PDF Editor Shell",
      description:
        "View pages, rotate, reorder, delete, and add text or image overlays with reliable local export.",
      iconName: "editor" as const,
      path: "/editor",
      phase: 1,
      isAvailable: true,
    },
    {
      id: "merge",
      name: "Merge PDF Documents",
      description:
        "Combine multiple PDF files into one continuous document in your chosen order.",
      iconName: "merge" as const,
      path: "/tools/merge",
      phase: 5,
      isAvailable: true,
    },
    {
      id: "split",
      name: "Split & Extract Pages",
      description:
        "Extract specific pages or page ranges into an independent new PDF file.",
      iconName: "split" as const,
      path: "/tools/split",
      phase: 5,
      isAvailable: true,
    },
    {
      id: "images-to-pdf",
      name: "Images to PDF",
      description:
        "Convert photos and graphics (JPG, PNG, WebP) into a clean, formatted PDF document.",
      iconName: "images-to-pdf" as const,
      path: "/tools/images-to-pdf",
      phase: 5,
      isAvailable: true,
    },
    {
      id: "pdf-to-images",
      name: "PDF to Images",
      description:
        "Export PDF pages to PNG or JPEG images at 72, 150, or 300 DPI with ZIP bundling.",
      iconName: "pdf-to-images" as const,
      path: "/tools/pdf-to-images",
      phase: 6,
      isAvailable: true,
    },
  ];

  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100">
      <Header />

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-neutral-200/80 dark:border-neutral-800/80 bg-radial-[at_50%_0%] from-blue-50/50 via-white to-white dark:from-neutral-900/40 dark:via-neutral-950 dark:to-neutral-950">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-medium mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              <span>100% Client-Side PDF Editor &amp; Tools</span>
            </div>

            <h1 className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-neutral-900 dark:text-neutral-50 mb-6 max-w-4xl mx-auto leading-[1.15]">
              Fast, Private PDF Editing{" "}
              <span className="text-blue-600 dark:text-blue-400">
                in Your Browser
              </span>
            </h1>

            <p className="text-sm sm:text-lg text-neutral-600 dark:text-neutral-400 max-w-2xl mx-auto mb-10 leading-relaxed">
              Organize, annotate, and manage PDF documents without uploading
              your files to remote servers. 100% local client-side processing.
            </p>

            {/* Prominent Upload Dropzone */}
            <div className="max-w-2xl mx-auto mb-6 shadow-xl rounded-2xl bg-white dark:bg-neutral-900 p-2 sm:p-3 border border-neutral-200 dark:border-neutral-800">
              <Dropzone onFileSelect={handleFileSelected} />
            </div>

            <div className="flex items-center justify-center gap-4 text-xs text-neutral-500">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                No server uploads
              </span>
              <span>•</span>
              <span className="flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-neutral-500" />
                Zero registration required
              </span>
              <span>•</span>
              <span className="flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-500" />
                Local speed
              </span>
            </div>
          </div>
        </section>

        {/* Tools Grid Section */}
        <section className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
            <div>
              <Badge variant="outline" className="mb-2 uppercase text-[10px] tracking-widest font-semibold">
                Tool Suite
              </Badge>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                PDF Tools & Utilities
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                Explore the PDF editor and upcoming utility modules.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => router.push("/editor")}
              className="self-start md:self-auto gap-1.5"
            >
              <span>Open Editor Shell</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6">
            {tools.map((tool) => (
              <ToolCard key={tool.id} {...tool} />
            ))}
          </div>
        </section>

        {/* Core Principles & Privacy Section */}
        <section className="py-16 px-4 sm:px-6 lg:px-8 bg-neutral-50 dark:bg-neutral-900/30 border-t border-neutral-200/80 dark:border-neutral-800/80">
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <h2 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                Built on Honest, Privacy-First Principles
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-2">
                We design PDF utilities around strict standards of integrity and
                reliability.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Strict Privacy First
                </h3>
                <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Your PDF files stay in your browser. Document contents are
                  processed through client-side WebAssembly and JavaScript, never
                  streamed to a remote backend.
                </p>
              </div>

              <div className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Zap className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  No Fake Functionality
                </h3>
                <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Every control does what it says. If a tool is scheduled for a
                  future phase, it is honestly labeled or disabled. No fake
                  buttons or placeholder downloads.
                </p>
              </div>

              <div className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Non-Destructive Editing
                </h3>
                <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Your original file remains untouched in memory while you
                  arrange, rotate, and annotate. Exports generate a clean,
                  verified document copy.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
      <GlobalDropOverlay onFileDrop={handleFileSelected} />
    </div>
  );
}
