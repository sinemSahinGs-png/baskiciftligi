export type NiimSignal = "none" | "error" | "complete" | "unknown";

export type PrintTraceEvent = {
  name: string;
  ok: boolean;
  detail: string;
};

export type PrintTrace = {
  barcodeUpdated: boolean | null;
  toolbarPrintClicked: boolean | null;
  dialogOpened: boolean | null;
  confirmPrintClicked: boolean | null;
  niimSignal: NiimSignal;
  timedOut: boolean;
  events: PrintTraceEvent[];
};

export function emptyPrintTrace(): PrintTrace {
  return {
    barcodeUpdated: null,
    toolbarPrintClicked: null,
    dialogOpened: null,
    confirmPrintClicked: null,
    niimSignal: "none",
    timedOut: false,
    events: [],
  };
}

export function firstBrokenPrintStep(trace: PrintTrace): string {
  const logged =
    trace.events.length > 0 ||
    trace.barcodeUpdated != null ||
    trace.toolbarPrintClicked != null ||
    trace.dialogOpened != null ||
    trace.confirmPrintClicked != null ||
    trace.niimSignal !== "none";
  if (!logged) return "unlogged";
  if (trace.barcodeUpdated !== true) return "barcode";
  if (trace.toolbarPrintClicked !== true) return "toolbar-print";
  if (trace.dialogOpened !== true) return "dialog";
  if (trace.confirmPrintClicked !== true) return "confirm-print";
  if (trace.niimSignal === "error") return "niim-error";
  if (trace.niimSignal !== "complete") return "niim-signal";
  return "none";
}
