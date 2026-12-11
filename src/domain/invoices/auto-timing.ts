/** Cron catch-up interval matching vercel.json trendyol-auto-invoice schedule. */
export const AUTO_INVOICE_CRON_INTERVAL_MS = 10 * 60 * 1000;

export type AutoInvoicePassTrigger = "shipping-sync" | "cron" | "manual";

/**
 * Wait from package becoming visible in OCTO → worker start (before e-belge/TY I/O).
 * PDF upload adds provider poll + API latency on top of this.
 */
export function detectionToStartWait(trigger: AutoInvoicePassTrigger): {
  typicalMs: number;
  worstCaseMs: number;
  note: string;
} {
  if (trigger === "shipping-sync") {
    return {
      typicalMs: 0,
      worstCaseMs: 0,
      note:
        "Sipariş senkronu sonrası aynı istekte kuyruk taranır ve işlenir (cron beklenmez).",
    };
  }
  if (trigger === "cron") {
    return {
      typicalMs: Math.round(AUTO_INVOICE_CRON_INTERVAL_MS / 2),
      worstCaseMs: AUTO_INVOICE_CRON_INTERVAL_MS,
      note:
        "Yalnız catch-up cron: yeni paket bir sonraki */10 çalışmaya kadar bekleyebilir (~0–10 dk).",
    };
  }
  return {
    typicalMs: 0,
    worstCaseMs: 0,
    note: "Manuel tetik — hemen.",
  };
}

/** Upper bound for in-process PDF readiness polling (auto-pipeline waitForPdf). */
export const AUTO_INVOICE_PDF_POLL_BUDGET_MS = 8 * 750;
