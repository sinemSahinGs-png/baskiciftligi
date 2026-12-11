import {
  invoiceStatusLabel,
  normalizeTrendyolInvoiceStatus,
  statusFromTrendyolInvoice,
} from "@/domain/invoices/labels";
import {
  probeInvoiceProviders,
  type InvoiceProviderReport,
} from "@/domain/invoices/providers";
import type {
  InvoiceQueueFilter,
  InvoiceQueueRow,
  InvoiceRecord,
} from "@/domain/invoices/types";

export type InvoicePackageInput = {
  packageId: string;
  orderNumber: string;
  buyerName: string;
  orderDate: string;
  trendyolStatus: string;
  invoiceStatus?: string | null;
  invoiceLink?: string | null;
  totalPriceTry?: number | null;
};

const CANCELLED = new Set(["Cancelled", "UnSupplied"]);

export function invoiceIdempotencyKey(orderNumber: string): string {
  return `order:${orderNumber.trim()}`;
}

export function buildInvoiceQueue(input: {
  packages: InvoicePackageInput[];
  records: InvoiceRecord[];
  filter: InvoiceQueueFilter;
  nowMs?: number;
  provider?: InvoiceProviderReport;
}): {
  rows: InvoiceQueueRow[];
  counts: Record<InvoiceQueueFilter, number>;
  setupNote: string;
  canIssueLive: boolean;
} {
  const caps = input.provider ?? probeInvoiceProviders();
  const byKey = new Map(input.records.map((row) => [row.idempotencyKey, row]));
  const groups = new Map<string, InvoicePackageInput[]>();

  for (const pkg of input.packages) {
    if (CANCELLED.has(pkg.trendyolStatus)) continue;
    if (!pkg.orderNumber.trim() || !pkg.packageId.trim()) continue;
    const key = invoiceIdempotencyKey(pkg.orderNumber);
    const list = groups.get(key) ?? [];
    list.push(pkg);
    groups.set(key, list);
  }

  const rows: InvoiceQueueRow[] = [];
  for (const [idempotencyKey, pkgs] of groups) {
    const sortedPkgs = [...pkgs].sort((a, b) => a.packageId.localeCompare(b.packageId));
    const primary = sortedPkgs[0]!;
    const local = byKey.get(idempotencyKey) ?? null;
    const tyStatuses = [
      ...new Set(
        sortedPkgs
          .map((pkg) => normalizeTrendyolInvoiceStatus(pkg.invoiceStatus))
          .filter(Boolean) as string[],
      ),
    ];
    const trendyolInvoiceStatus =
      local?.trendyolInvoiceStatus ??
      (tyStatuses.length === 1 ? tyStatuses[0]! : tyStatuses.length > 1 ? tyStatuses.join(",") : null);

    const status = statusFromTrendyolInvoice(trendyolInvoiceStatus, local?.status ?? null);
    const amount =
      local?.amountTry ??
      sortedPkgs.reduce<number | null>((sum, pkg) => {
        if (pkg.totalPriceTry == null) return sum;
        return (sum ?? 0) + pkg.totalPriceTry;
      }, null);

    const orderDate =
      local?.orderDate ||
      sortedPkgs.map((pkg) => pkg.orderDate).filter(Boolean).sort()[0] ||
      "";

    rows.push({
      id: idempotencyKey,
      idempotencyKey,
      orderNumber: primary.orderNumber,
      packageId: primary.packageId,
      packageIds: sortedPkgs.map((pkg) => pkg.packageId),
      buyerName: local?.buyerName || primary.buyerName || "Alıcı yok",
      orderDate,
      amountTry: amount,
      status,
      statusLabel: invoiceStatusLabel(status),
      trendyolInvoiceStatus,
      providerInvoiceId: local?.providerInvoiceId ?? null,
      invoiceNumber: local?.invoiceNumber ?? null,
      invoiceLink: local?.invoiceLink ?? sortedPkgs.find((pkg) => pkg.invoiceLink)?.invoiceLink ?? null,
      lastError: local?.lastError ?? null,
      canRetryUpload: Boolean(
        (status === "yukleme_bekliyor" ||
          status === "yukleme_basarisiz" ||
          status === "fatura_kesildi") &&
          (local?.invoiceLink ||
            sortedPkgs.find((pkg) => pkg.invoiceLink)?.invoiceLink ||
            local?.pdfArtifactKey ||
            local?.providerInvoiceId),
      ),
      canDownloadPdf: Boolean(
        local?.pdfArtifactKey ||
          (local?.providerInvoiceId &&
            (local.provider === "sandbox" || local.provider === "ebelge")),
      ),
      canDownloadXml: Boolean(
        local?.providerInvoiceId &&
          (local.provider === "sandbox" || local.provider === "ebelge") &&
          (status === "fatura_kesildi" ||
            status === "trendyol_yuklendi" ||
            status === "yukleme_bekliyor" ||
            status === "yukleme_basarisiz"),
      ),
      canOpenRobom: caps.robom.capabilities.open_dashboard.supported,
      canIssueLive: caps.canIssueLive || caps.canPreviewViaUiBridge,
      canPreviewViaUiBridge: caps.canPreviewViaUiBridge,
      robomUrl: caps.robom.dashboardUrl,
    });
  }

  rows.sort((a, b) => {
    const da = Date.parse(a.orderDate) || 0;
    const db = Date.parse(b.orderDate) || 0;
    if (da !== db) return da - db;
    return a.orderNumber.localeCompare(b.orderNumber, "tr");
  });

  const matches = (row: InvoiceQueueRow, filter: InvoiceQueueFilter) => {
    if (filter === "all") return true;
    if (filter === "kesilmemis") return row.status === "kesilmemis";
    if (filter === "yukleme_bekliyor") {
      return (
        row.status === "yukleme_bekliyor" ||
        row.status === "yukleme_basarisiz" ||
        row.status === "fatura_kesildi"
      );
    }
    if (filter === "tamamlanan") return row.status === "trendyol_yuklendi";
    return true;
  };

  const counts: Record<InvoiceQueueFilter, number> = {
    kesilmemis: rows.filter((row) => matches(row, "kesilmemis")).length,
    all: rows.length,
    yukleme_bekliyor: rows.filter((row) => matches(row, "yukleme_bekliyor")).length,
    tamamlanan: rows.filter((row) => matches(row, "tamamlanan")).length,
  };

  return {
    rows: rows.filter((row) => matches(row, input.filter)),
    counts,
    setupNote: caps.summary,
    canIssueLive: caps.canIssueLive,
  };
}
