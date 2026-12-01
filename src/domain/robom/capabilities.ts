/**
 * Robom (Mükellef Teknoloji) capability probe based on publicly documented sources.
 * Official public API for draft lookup / approve / issue was not published as of 2026-12-01
 * (see robom.com pricing/features and third-party capability audits: API “yayımlanmıyor”).
 */

export type RobomCapability =
  | "draft_list"
  | "draft_approve"
  | "invoice_issue"
  | "trendyol_upload_status"
  | "open_dashboard";

export type RobomCapabilityReport = {
  provider: "robom";
  checkedAt: string;
  dashboardUrl: string;
  supportEmail: string;
  capabilities: Record<
    RobomCapability,
    { supported: boolean; evidence: string; missingPermission?: string }
  >;
  canIssueFromAdmin: boolean;
  summary: string;
};

export function probeRobomCapabilities(nowIso = new Date().toISOString()): RobomCapabilityReport {
  return {
    provider: "robom",
    checkedAt: nowIso,
    dashboardUrl: "https://robom.com",
    supportEmail: "destekbirimi@robom.com",
    capabilities: {
      draft_list: {
        supported: false,
        evidence:
          "Robom genel API / web servis dokümantasyonu yayımlanmıyor; taslak listeleme endpoint’i doğrulanamadı.",
        missingPermission: "Yayımlanmış draft API veya hesap özel entegrasyon anahtarı",
      },
      draft_approve: {
        supported: false,
        evidence:
          "Taslak onay / Fatura Kes sunucu API’si resmi dokümanda yok; panel içi onay akışı tanımlı.",
        missingPermission: "Draft approve API",
      },
      invoice_issue: {
        supported: false,
        evidence:
          "E-ticaret paketinde siparişten otomatik e-fatura/e-arşiv Robom panelinde var; harici issuance API doğrulanamadı.",
        missingPermission: "Invoice issue API",
      },
      trendyol_upload_status: {
        supported: false,
        evidence:
          "Robom’un Trendyol’a fatura yüklediği ürün metinlerinde geçiyor; yükleme durumu için okunabilir API yok.",
        missingPermission: "Upload status API",
      },
      open_dashboard: {
        supported: true,
        evidence: "Robom web/mobil paneli herkese açık ürün olarak erişilebilir.",
      },
    },
    canIssueFromAdmin: false,
    summary:
      "Bu hesap için Robom’dan doğrulanmış taslak onay / fatura kesme API’si yok. Admin’de «Robom’da aç» ve Trendyol sendInvoiceLink (harici PDF/link) kullanılabilir; canlı Fatura Kes kapalı.",
  };
}

export type InvoiceWorkflowState =
  | "taslak"
  | "kesiliyor"
  | "kesildi"
  | "trendyol_yuklendi"
  | "yukleme_basarisiz";

export function invoiceStateLabel(state: InvoiceWorkflowState): string {
  switch (state) {
    case "taslak":
      return "Taslak";
    case "kesiliyor":
      return "Kesiliyor";
    case "kesildi":
      return "Kesildi";
    case "trendyol_yuklendi":
      return "Trendyol'a yüklendi";
    case "yukleme_basarisiz":
      return "Yükleme başarısız";
  }
}
