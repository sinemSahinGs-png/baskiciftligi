import type { PrintTrace } from "@/domain/shipping-labels/print-trace";

const CHANNEL = "octo-niimblue-bridge";

export const NIIMBLUE_PRINT_TIMEOUT_MS = 12_000;

export type NiimBlueStep = {
  step: string;
  ok: boolean;
  detail?: string;
};

export type NiimBlueResult = {
  ok?: boolean;
  hold?: boolean;
  uncertain?: boolean;
  timedOut?: boolean;
  printClicked?: boolean;
  printerConfirmed?: boolean;
  previewUpdated?: boolean;
  barcodeVerified?: boolean;
  needsCheck?: boolean;
  needsManualPrint?: boolean;
  applied?: string;
  reason?: string;
  installed?: boolean;
  ready?: boolean;
  niimBlueReached?: boolean;
  tabOpen?: boolean;
  printerConnected?: boolean;
  waitPrinter?: boolean;
  failedStep?: string | null;
  steps?: NiimBlueStep[];
  printTrace?: PrintTrace;
};

export function callNiimBlue(
  action: "extension-ping" | "prepare" | "print" | "last-trace",
  tracking = "",
  timeoutMs = 45_000,
): Promise<NiimBlueResult> {
  const printLike = action === "print";
  const limit = printLike ? Math.min(timeoutMs, NIIMBLUE_PRINT_TIMEOUT_MS) : timeoutMs;
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve({
        ok: false,
        needsCheck: printLike,
        timedOut: true,
        uncertain: printLike,
        reason: printLike
          ? "Baskı isteği süre sınırını aştı. Düğmeler açıldı; iş Kontrol gerekli."
          : "NiimBlue uzantısı yanıt vermedi. Chrome’a yükleyin ve sayfayı yenileyin.",
      });
    }, limit);

    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as {
        channel?: string;
        id?: string;
        from?: string;
        result?: NiimBlueResult;
      };
      if (data.channel !== CHANNEL || data.id !== id || data.from !== "extension") return;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(data.result ?? {});
    }

    window.addEventListener("message", onMessage);
    window.postMessage(
      { channel: CHANNEL, id, action, tracking: String(tracking) },
      window.location.origin,
    );
  });
}
