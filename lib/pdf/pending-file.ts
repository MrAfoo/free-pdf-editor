/**
 * In-memory transfer for PDF files passed between the landing page and the editor.
 */
let inMemoryPendingFile: File | null = null;

export function setPendingPdfFile(file: File | null): void {
  inMemoryPendingFile = file;
}

export function getAndClearPendingPdfFile(): File | null {
  const file = inMemoryPendingFile;
  inMemoryPendingFile = null;
  return file;
}

