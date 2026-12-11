import { probeRobomCapabilities, type RobomCapabilityReport } from "@/domain/robom/capabilities";

export type EBelgeProviderId = "robom" | "generic_http" | "sandbox" | "none";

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
    (process.env.EBELGE_PROVIDER_API_URL?.trim() &&
      process.env.EBELGE_PROVIDER_API_KEY?.trim()) ||
      process.env.EBELGE_PROVIDER?.trim() === "sandbox" ||
      process.env.INVOICE_SANDBOX === "1",
  );
  const eBelgeLive =
    eBelgeConfigured &&
    process.env.INVOICE_AUTO_LIVE === "1" &&
    Boolean(process.env.EBELGE_PROVIDER_API_URL?.trim());
  const eBelgeProviderId: EBelgeProviderId =
    process.env.EBELGE_PROVIDER?.trim() === "sandbox" || process.env.INVOICE_SANDBOX === "1"
      ? "sandbox"
      : process.env.EBELGE_PROVIDER_API_URL?.trim()
        ? "generic_http"
        : "none";

  const missing: string[] = [];
  if (!robom.canIssueFromAdmin && !uiBridge?.loggedIn) {
    missing.push(
      "Robom API yoksa: yerel Playwright köprüsü (npm run robom:bridge) + app.robom.com oturumu",
    );
  }
  if (!eBelgeConfigured) {
    missing.push(
      "Robom’suz e-belge: EBELGE_PROVIDER_API_URL + EBELGE_PROVIDER_API_KEY + EBELGE_SELLER_VKN (veya test için EBELGE_PROVIDER=sandbox)",
    );
  }
  if (eBelgeConfigured && process.env.INVOICE_AUTO_ENABLED !== "1") {
    missing.push("Otomatik kuyruk için INVOICE_AUTO_ENABLED=1");
  }
  if (eBelgeConfigured && process.env.INVOICE_AUTO_LIVE !== "1") {
    missing.push("Canlı kesim+TY yükleme için INVOICE_AUTO_LIVE=1 (varsayılan kapalı)");
  }

  const activationSteps = [
    "Robom’suz otomatik: EBELGE_PROVIDER_API_URL + EBELGE_PROVIDER_API_KEY + EBELGE_SELLER_VKN (yetkili entegratör).",
    "Test: EBELGE_PROVIDER=sandbox + INVOICE_AUTO_ENABLED=1 (canlı GIB/TY yok).",
    "Canlı kesim+uploadInvoiceFile: INVOICE_AUTO_LIVE=1 (varsayılan kapalı) + CRON_SECRET.",
    "Opsiyonel Robom UI: `npm run robom:bridge`, oturum, sonra önizleme / ROBOM_BRIDGE_ALLOW_APPROVE=1.",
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
      provider: eBelgeProviderId,
      configured: eBelgeConfigured,
      canIssue: eBelgeLive || eBelgeProviderId === "sandbox",
      evidence: eBelgeConfigured
        ? eBelgeProviderId === "sandbox"
          ? "Sandbox e-belge bağlayıcısı aktif (canlı GIB yok)."
          : eBelgeLive
            ? "Generic HTTP e-belge bağlayıcısı + INVOICE_AUTO_LIVE=1."
            : "e-belge URL/KEY var; canlı kesim için INVOICE_AUTO_LIVE=1."
        : "Yetkili e-belge kimliği yok (Robom dışı).",
      missing: missing.filter(
        (row) => row.includes("e-belge") || row.includes("INVOICE_AUTO"),
      ),
    },
    canIssueLive,
    canPreviewViaUiBridge,
    activationSteps,
    summary,
  };
}
