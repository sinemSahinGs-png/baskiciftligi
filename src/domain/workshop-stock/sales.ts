import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import type { PackageLine } from "@/domain/shipping-labels/types";
import type { SalesWindowMeta } from "@/domain/workshop-stock/types";

const ISTANBUL = "Europe/Istanbul";

export type SalesLineInput = {
  packageId: string;
  orderNumber: string;
  orderDate: string;
  trendyolStatus: string;
  items: PackageLine[];
  /** Trendyol agreedDeliveryDate when present — termin analizi için. */
  lastDispatchAt?: string | null;
  totalPriceTry?: number | null;
};

export type SalesWindowResult = {
  byVariant: Record<string, number>;
  meta: SalesWindowMeta;
};

const CANCELLED = new Set(["Cancelled", "UnSupplied"]);

function istanbulDayStartMs(nowMs: number, daysBack: number): number {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: ISTANBUL,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  // Approximate Istanbul midnight via fixed +03 offset for window boundaries.
  const todayMidnight = Date.parse(`${y}-${m}-${d}T00:00:00+03:00`);
  return todayMidnight - daysBack * 86_400_000;
}

export function aggregateSalesByVariant(
  packages: SalesLineInput[],
  nowMs: number,
  windowDays = 30,
): SalesWindowResult {
  const fromMs = istanbulDayStartMs(nowMs, windowDays - 1);
  const toMs = nowMs;
  const byVariant: Record<string, number> = {};
  const seen = new Set<string>();

  for (const pkg of packages) {
    if (CANCELLED.has(pkg.trendyolStatus)) continue;
    const orderMs = Date.parse(pkg.orderDate);
    if (!Number.isFinite(orderMs) || orderMs < fromMs || orderMs > toMs) continue;
    for (const [index, line] of pkg.items.entries()) {
      const dedupe = `${pkg.packageId}:${index}:${line.barcode ?? ""}:${line.sku ?? ""}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const key = variantIdentity({
        name: line.name,
        quantity: line.quantity,
        sku: line.sku ?? "",
        barcode: line.barcode ?? "",
        color: line.color ?? "",
        variant: line.variant ?? "",
        imageUrl: line.imageUrl ?? "",
        shortName: line.shortName ?? "",
        imageSource: "",
        imageMiss: "",
      });
      byVariant[key] = (byVariant[key] ?? 0) + Math.max(1, line.quantity || 1);
    }
  }

  return {
    byVariant,
    meta: {
      available: true,
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString(),
      label: `Son ${windowDays} gün · Europe/Istanbul`,
      source: "trendyol",
      note: null,
    },
  };
}

export function emptySalesWindow(windowDays = 30): SalesWindowResult {
  return {
    byVariant: {},
    meta: {
      available: false,
      fromIso: null,
      toIso: null,
      label: `Son ${windowDays} gün`,
      source: "none",
      note: "30 günlük satış geçmişi henüz alınamadı.",
    },
  };
}
