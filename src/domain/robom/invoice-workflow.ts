import {
  invoiceStateLabel,
  probeRobomCapabilities,
  type InvoiceWorkflowState,
} from "@/domain/robom/capabilities";

export type FaturalarRow = {
  id: string;
  packageId: string;
  orderNumber: string;
  buyerName: string;
  amountTry: number | null;
  draftStatus: string;
  invoiceStatus: InvoiceWorkflowState;
  trendyolUploadStatus: string;
  providerInvoiceId: string | null;
  robomUrl: string;
};

export type IssueAttemptResult = {
  ok: boolean;
  state: InvoiceWorkflowState;
  providerInvoiceId: string | null;
  error: string | null;
  duplicateBlocked: boolean;
};

/**
 * Local idempotent issue gate used when a real Robom API is unavailable.
 * Never issues a live invoice; simulates provider outcomes for admin UX/tests.
 */
export function attemptInvoiceIssue(input: {
  row: FaturalarRow;
  confirm: boolean;
  /** test hooks */
  simulate?: "success" | "timeout" | "already_issued" | "upload_fail";
  existingProviderIds: Set<string>;
}): IssueAttemptResult {
  const caps = probeRobomCapabilities();
  if (!input.confirm) {
    return {
      ok: false,
      state: input.row.invoiceStatus,
      providerInvoiceId: input.row.providerInvoiceId,
      error: "Onay gerekli.",
      duplicateBlocked: false,
    };
  }
  if (!caps.canIssueFromAdmin && !input.simulate) {
    return {
      ok: false,
      state: input.row.invoiceStatus,
      providerInvoiceId: input.row.providerInvoiceId,
      error: caps.summary,
      duplicateBlocked: false,
    };
  }

  if (input.row.providerInvoiceId && input.existingProviderIds.has(input.row.providerInvoiceId)) {
    return {
      ok: false,
      state: input.row.invoiceStatus === "taslak" ? "kesildi" : input.row.invoiceStatus,
      providerInvoiceId: input.row.providerInvoiceId,
      error: "Bu sipariş için sağlayıcı faturası zaten kayıtlı.",
      duplicateBlocked: true,
    };
  }

  const mode = input.simulate ?? "success";
  if (mode === "timeout") {
    return {
      ok: false,
      state: "kesiliyor",
      providerInvoiceId: null,
      error: "Sağlayıcı zaman aşımı — durumu yeniden kontrol edin, ikinci fatura kesmeyin.",
      duplicateBlocked: false,
    };
  }
  if (mode === "already_issued") {
    return {
      ok: false,
      state: "kesildi",
      providerInvoiceId: input.row.providerInvoiceId ?? `robom-existing-${input.row.packageId}`,
      error: "Robom’da fatura zaten kesilmiş.",
      duplicateBlocked: true,
    };
  }
  const providerInvoiceId = `robom-sim-${input.row.packageId}`;
  if (mode === "upload_fail") {
    return {
      ok: true,
      state: "yukleme_basarisiz",
      providerInvoiceId,
      error: "Fatura kesildi; Trendyol yüklemesi başarısız — yalnızca yüklemeyi yeniden deneyin.",
      duplicateBlocked: false,
    };
  }
  return {
    ok: true,
    state: "trendyol_yuklendi",
    providerInvoiceId,
    error: null,
    duplicateBlocked: false,
  };
}

export function buildFaturalarStubRows(
  packages: Array<{
    packageId: string;
    orderNumber: string;
    buyerName?: string;
  }>,
): FaturalarRow[] {
  const caps = probeRobomCapabilities();
  return packages.map((pkg) => ({
    id: `inv-${pkg.packageId}`,
    packageId: pkg.packageId,
    orderNumber: pkg.orderNumber,
    buyerName: pkg.buyerName?.trim() || "Alıcı yok",
    amountTry: null,
    draftStatus: "Robom taslağı (API ile okunamadı)",
    invoiceStatus: "taslak" as const,
    trendyolUploadStatus: invoiceStateLabel("taslak"),
    providerInvoiceId: null,
    robomUrl: caps.dashboardUrl,
  }));
}
