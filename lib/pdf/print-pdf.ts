const IFRAME_LOAD_TIMEOUT_MS = 15_000;
const POST_PRINT_CLEANUP_DELAY_MS = 60_000;
const NEW_TAB_REVOKE_DELAY_MS = 60_000;

function isIframePrintUnsupportedEnv(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

function scheduleRevokeUrl(objectUrl: string, delayMs: number): void {
  setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Safe no-op
    }
  }, delayMs);
}

function openBlobFallbackTab(objectUrl: string): void {
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(objectUrl, "_blank", "noopener,noreferrer");
  }
  scheduleRevokeUrl(objectUrl, NEW_TAB_REVOKE_DELAY_MS);
}

/**
 * Prints PDF bytes locally via a hidden iframe (`contentWindow.print()`),
 * revoking the Blob URL and removing the iframe on `afterprint` or timeout.
 * Falls back to opening the Blob URL in a new tab when iframe printing is unsupported.
 */
export async function printPdfBytes(bytes: Uint8Array): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  if (!bytes || bytes.byteLength === 0) {
    throw new Error("No PDF data available to print.");
  }

  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);

  if (isIframePrintUnsupportedEnv()) {
    openBlobFallbackTab(objectUrl);
    return;
  }

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  iframe.setAttribute("aria-hidden", "true");

  let cleaned = false;
  const cleanup = (revokeImmediately = true) => {
    if (cleaned) return;
    cleaned = true;
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
    if (revokeImmediately) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Safe no-op
      }
    }
  };

  return new Promise<void>((resolve) => {
    let settled = false;
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null;

    const loadSafetyTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup(false);
      openBlobFallbackTab(objectUrl);
      resolve();
    }, IFRAME_LOAD_TIMEOUT_MS);

    const finishSuccess = (win: Window) => {
      if (settled) return;
      settled = true;
      clearTimeout(loadSafetyTimer);

      const handleAfterPrint = () => {
        if (cleanupTimer) clearTimeout(cleanupTimer);
        cleanup(true);
      };

      try {
        win.addEventListener?.("afterprint", handleAfterPrint, { once: true });
      } catch {
        // Cross-origin or mocked Window without addEventListener
      }

      cleanupTimer = setTimeout(() => {
        cleanup(true);
      }, POST_PRINT_CLEANUP_DELAY_MS);

      resolve();
    };

    iframe.addEventListener(
      "load",
      () => {
        if (settled) return;
        clearTimeout(loadSafetyTimer);

        let win: Window | null = null;
        try {
          win = iframe.contentWindow;
        } catch {
          win = null;
        }

        if (!win || typeof win.print !== "function") {
          settled = true;
          cleanup(false);
          openBlobFallbackTab(objectUrl);
          resolve();
          return;
        }

        try {
          win.focus?.();
          win.print();
          finishSuccess(win);
        } catch {
          settled = true;
          cleanup(false);
          openBlobFallbackTab(objectUrl);
          resolve();
        }
      },
      { once: true }
    );

    iframe.addEventListener(
      "error",
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(loadSafetyTimer);
        cleanup(false);
        openBlobFallbackTab(objectUrl);
        resolve();
      },
      { once: true }
    );

    iframe.src = objectUrl;
    document.body.appendChild(iframe);
  });
}
