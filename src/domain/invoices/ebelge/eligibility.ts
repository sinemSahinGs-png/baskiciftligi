import type { InvoicePackageDetail } from "@/domain/invoices/ebelge/types";
import type { InvoiceRecord } from "@/domain/invoices/types";

const CANCELLED = new Set(["Cancelled", "UnSupplied"]);
const ELIGIBLE_STATUS = new Set([
  "Created",
  "Picking",
  "Invoiced",
  "Shipped",
  "Delivered",
  "AtCollectionPoint",
]);

export type EligibilityResult = {
  eligible: boolean;
  reason: string | null;
  /** Soft block — show in panel, re-check when data arrives. */
  waitingOnData: boolean;
};

export function isDomesticTrPackage(detail: InvoicePackageDetail): boolean {
  const country = (detail.country || "").toLocaleLowerCase("tr-TR");
  const sf = (detail.storeFrontCode || "TR").toUpperCase();
  if (sf && sf !== "TR") return false;
  if (!country) return true;
  return (
    country === "tr" ||
    country === "turkey" ||
    country === "türkiye" ||
    country === "turkiye"
  );
}

/**
 * Package is ready for official e-invoice issuance (not cargo-label gated).
 * Skips cancelled, already invoiced (TY or local), and pre-watermark backlog.
 */
export function evaluateInvoiceEligibility(input: {
  detail: InvoicePackageDetail;
  existing: InvoiceRecord | null;
  /** Epoch ms — packages ordered before this are never auto-processed. */
  autoSinceMs: number;
}): EligibilityResult {
  const { detail, existing, autoSinceMs } = input;

  if (CANCELLED.has(detail.trendyolStatus)) {
    return { eligible: false, reason: "Paket iptal / tedarik edilemedi.", waitingOnData: false };
  }

  if (!ELIGIBLE_STATUS.has(detail.trendyolStatus) && detail.trendyolStatus) {
    return {
      eligible: false,
      reason: `Durum faturalandırmaya uygun değil: ${detail.trendyolStatus}`,
      waitingOnData: false,
    };
  }

  const ty = (detail.invoiceStatus || "").toLocaleLowerCase("en-US");
  if (ty === "invoiced") {
    return { eligible: false, reason: "Trendyol’da fatura zaten yüklü.", waitingOnData: false };
  }

  if (
    existing?.providerInvoiceId &&
    (existing.status === "fatura_kesildi" ||
      existing.status === "yukleme_bekliyor" ||
      existing.status === "trendyol_yuklendi" ||
      existing.status === "kesiliyor")
  ) {
    return {
      eligible: false,
      reason: "Yerel kayıtta fatura süreci zaten var — mükerrer kesim yok.",
      waitingOnData: false,
    };
  }

  const orderMs = Date.parse(detail.orderDateIso) || 0;
  if (autoSinceMs > 0 && orderMs > 0 && orderMs < autoSinceMs) {
    return {
      eligible: false,
      reason: "Eski paket — otomatik faturalandırma kapsamı dışında (watermark).",
      waitingOnData: false,
    };
  }

  if (!isDomesticTrPackage(detail)) {
    return { eligible: false, reason: "Yurt dışı paket — otomatik yurt içi akışa alınmaz.", waitingOnData: false };
  }

  if (detail.missingFields.length > 0) {
    return {
      eligible: false,
      reason: `Eksik bilgi: ${detail.missingFields.join(", ")}`,
      waitingOnData: true,
    };
  }

  if (!detail.lines.length) {
    return { eligible: false, reason: "Kalem yok.", waitingOnData: true };
  }

  const priced = detail.lines.every(
    (line) =>
      line.quantity > 0 &&
      ((line.lineGrossTry != null && line.lineGrossTry > 0) ||
        (line.unitPriceGrossTry != null && line.unitPriceGrossTry > 0)),
  );
  if (!priced || detail.packageGrossTry == null || detail.packageGrossTry <= 0) {
    return {
      eligible: false,
      reason: "Tutar/kalem fiyatı eksik — Trendyol verisi tamamlanınca yeniden denenecek.",
      waitingOnData: true,
    };
  }

  return { eligible: true, reason: null, waitingOnData: false };
}
