import type { InvoiceQueueFilter, InvoiceWorkflowStatus } from "@/domain/invoices/types";

export function invoiceStatusLabel(status: InvoiceWorkflowStatus): string {
  switch (status) {
    case "kesilmemis":
      return "Kesilmemiş";
    case "durum_dogrulanamadi":
      return "Durum doğrulanamadı";
    case "kesiliyor":
      return "Kesiliyor";
    case "fatura_kesildi":
      return "Fatura kesildi";
    case "yukleme_bekliyor":
      return "Yükleme bekliyor";
    case "trendyol_yuklendi":
      return "Trendyol'a yüklendi";
    case "yukleme_basarisiz":
      return "Yükleme başarısız";
  }
}

export function invoiceFilterLabel(filter: InvoiceQueueFilter): string {
  switch (filter) {
    case "kesilmemis":
      return "Kesilmemiş";
    case "all":
      return "Tümü";
    case "yukleme_bekliyor":
      return "Yükleme bekliyor";
    case "tamamlanan":
      return "Tamamlanan";
  }
}

export function normalizeTrendyolInvoiceStatus(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  return value || null;
}

export function statusFromTrendyolInvoice(
  trendyolInvoiceStatus: string | null,
  local?: InvoiceWorkflowStatus | null,
): InvoiceWorkflowStatus {
  if (local === "kesiliyor") return "kesiliyor";
  if (local === "yukleme_basarisiz") return "yukleme_basarisiz";
  if (local === "yukleme_bekliyor") return "yukleme_bekliyor";
  if (local === "fatura_kesildi" && trendyolInvoiceStatus !== "Invoiced") {
    return "yukleme_bekliyor";
  }

  const ty = (trendyolInvoiceStatus ?? "").toLocaleLowerCase("en-US");
  if (ty === "invoiced") return "trendyol_yuklendi";
  if (ty === "received") return "yukleme_bekliyor";
  if (ty === "rejected") return "yukleme_basarisiz";
  if (ty === "notinvoiced") return "kesilmemis";
  if (!trendyolInvoiceStatus) return "durum_dogrulanamadi";
  return "durum_dogrulanamadi";
}
