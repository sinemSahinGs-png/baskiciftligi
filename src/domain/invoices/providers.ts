import { probeRobomCapabilities, type RobomCapabilityReport } from "@/domain/robom/capabilities";

export type EBelgeProviderId = "robom" | "none";

export type InvoiceProviderReport = {
  checkedAt: string;
  robom: RobomCapabilityReport;
  eBelge: {
    provider: EBelgeProviderId;
    configured: boolean;
    canIssue: boolean;
    evidence: string;
    missing: string[];
  };
  /** True when live issuance can proceed (API or logged-in UI bridge with approve enabled). */
  canIssueLive: boolean;
  /** Local Playwright bridge can at least preview drafts. */
  canPreviewViaUiBridge: boolean;
  /** Human-readable activation checklist for the admin note. */
  activationSteps: string[];
  summary: string;
};

export type RobomUiBridgeProbe = {
  reachable: boolean;
  loggedIn: boolean;
  allowApprove: boolean;
  message: string;
};

/**
 * Probe authorized issuance providers. Repo has no e-belge credentials;
 * Robom public draft-approve / issue API is unpublished. Optional local UI bridge.
 */
export function probeInvoiceProviders(
  nowIso = new Date().toISOString(),
  uiBridge?: RobomUiBridgeProbe,
): InvoiceProviderReport {
  const robom = probeRobomCapabilities(nowIso);
  const eBelgeConfigured = Boolean(
    process.env.EBELGE_PROVIDER_API_URL?.trim() &&
      process.env.EBELGE_PROVIDER_API_KEY?.trim(),
  );

  const missing: string[] = [];
  if (!robom.canIssueFromAdmin && !uiBridge?.loggedIn) {
    missing.push(
      "Robom API yoksa: yerel Playwright köprüsü (npm run robom:bridge) + app.robom.com oturumu",
    );
  }
  if (!eBelgeConfigured) {
    missing.push(
      "Alternatif e-belge: EBELGE_PROVIDER_API_URL + EBELGE_PROVIDER_API_KEY (belgeli issuance + durum uçları)",
    );
  }

  const activationSteps = [
    "Windows’ta `npm run robom:bridge` çalıştırın; `POST /session/open` ile ayrı Chromium profili açılır.",
    "Açılan pencerede Robom’a siz giriş yapın (CAPTCHA / 2FA elle).",
    "İlk test: OCTO’da Fatura Kes → yalnızca taslak önizleme (kesim yok).",
    "Gerçek kesim: köprüde ROBOM_BRIDGE_ALLOW_APPROVE=1 ve tek siparişte açık onay.",
    "Trendyol yükleme doğrulaması: paket invoiceStatus=Invoiced (Robom yüklediyse) veya sendInvoiceLink.",
  ];

  const canPreviewViaUiBridge = Boolean(uiBridge?.reachable);
  const canIssueLive = Boolean(
    robom.canIssueFromAdmin || (uiBridge?.loggedIn && uiBridge.allowApprove),
  );

  let summary: string;
  if (canIssueLive) {
    summary = uiBridge?.allowApprove
      ? "Robom UI köprüsü hazır — tek sipariş onayıyla Fatura Kes açık."
      : "Canlı fatura kesme yolu hazır.";
  } else if (uiBridge?.loggedIn) {
    summary =
      "Robom oturumu açık; önizleme yapılabilir. Gerçek kesim için ROBOM_BRIDGE_ALLOW_APPROVE=1.";
  } else if (uiBridge?.reachable) {
    summary = uiBridge.message || "Robom köprüsü açık — giriş bekleniyor.";
  } else {
    summary = `${robom.summary} Yerel UI köprüsü: ${uiBridge?.message ?? "kapalı"}.`;
  }

  return {
    checkedAt: nowIso,
    robom,
    eBelge: {
      provider: "none",
      configured: eBelgeConfigured,
      canIssue: false,
      evidence: eBelgeConfigured
        ? "Ortamda e-belge uç değişkenleri var; uygulama bağlayıcısı henüz yok."
        : "Depoda yetkili e-belge entegratör kimliği yok.",
      missing: missing.filter((row) => row.startsWith("Alternatif")),
    },
    canIssueLive,
    canPreviewViaUiBridge,
    activationSteps,
    summary,
  };
}
