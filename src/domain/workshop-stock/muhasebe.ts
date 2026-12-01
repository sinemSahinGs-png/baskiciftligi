import type { SalesLineInput } from "@/domain/workshop-stock/sales";

const IST = "Europe/Istanbul";

export type MuhasebePeriod =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "this_month" }
  | { kind: "last_month" }
  | { kind: "range"; fromIso: string; toIso: string };

export type MuhasebeDayRow = {
  date: string;
  orderCount: number;
  unitCount: number;
  /** Order lines counted; amount fields unavailable from current TY connector. */
  netSalesAvailable: false;
  note: string;
};

export type MuhasebeSnapshot = {
  periodLabel: string;
  fromIso: string;
  toIso: string;
  syncedAt: string;
  source: string;
  coverageNote: string;
  totals: {
    siparisSayisi: number;
    satilanAdet: number;
    brutSatis: number | null;
    saticiIndirimi: number | null;
    iptal: number;
    iade: number | null;
    netSatis: number | null;
  };
  days: MuhasebeDayRow[];
  fees: {
    komisyon: number | null;
    kargo: number | null;
    hizmet: number | null;
    netPayout: number | null;
    note: string;
  };
  stockCosts: {
    filamentTry: number | null;
    packagingTry: number | null;
    coverageNote: string;
  };
};

function istanbulParts(ms: number) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date(ms));
}

function dayBoundsIstanbul(dayKey: string): { fromMs: number; toMs: number } {
  const fromMs = Date.parse(`${dayKey}T00:00:00+03:00`);
  const toMs = fromMs + 86_400_000 - 1;
  return { fromMs, toMs };
}

function monthBounds(year: number, monthIndex0: number) {
  const start = Date.parse(
    `${year}-${String(monthIndex0 + 1).padStart(2, "0")}-01T00:00:00+03:00`,
  );
  const nextMonth = monthIndex0 === 11 ? 0 : monthIndex0 + 1;
  const nextYear = monthIndex0 === 11 ? year + 1 : year;
  const end = Date.parse(
    `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-01T00:00:00+03:00`,
  ) - 1;
  return { fromMs: start, toMs: end };
}

export function resolveMuhasebeWindow(period: MuhasebePeriod, nowMs = Date.now()) {
  const todayKey = istanbulParts(nowMs);
  if (period.kind === "today") {
    const { fromMs, toMs } = dayBoundsIstanbul(todayKey);
    return { fromMs, toMs, label: `Bugün · ${todayKey}` };
  }
  if (period.kind === "yesterday") {
    const y = istanbulParts(nowMs - 86_400_000);
    const { fromMs, toMs } = dayBoundsIstanbul(y);
    return { fromMs, toMs, label: `Dün · ${y}` };
  }
  const [y, m] = todayKey.split("-").map(Number);
  if (period.kind === "this_month") {
    const bounds = monthBounds(y!, m! - 1);
    return { ...bounds, label: `Bu ay · ${y}-${String(m).padStart(2, "0")}` };
  }
  if (period.kind === "last_month") {
    const month = m! - 2;
    const year = month < 0 ? y! - 1 : y!;
    const monthIndex = month < 0 ? 11 : month;
    const bounds = monthBounds(year, monthIndex);
    return {
      ...bounds,
      label: `Geçen ay · ${year}-${String(monthIndex + 1).padStart(2, "0")}`,
    };
  }
  return {
    fromMs: Date.parse(period.fromIso),
    toMs: Date.parse(period.toIso),
    label: `Aralık · ${period.fromIso.slice(0, 10)} → ${period.toIso.slice(0, 10)}`,
  };
}

const CANCELLED = new Set(["Cancelled", "UnSupplied"]);

export function buildMuhasebeSnapshot(input: {
  packages: SalesLineInput[];
  period: MuhasebePeriod;
  nowMs?: number;
  filamentCostTry?: number | null;
  packagingCostTry?: number | null;
}): MuhasebeSnapshot {
  const nowMs = input.nowMs ?? Date.now();
  const window = resolveMuhasebeWindow(input.period, nowMs);
  const dayMap = new Map<string, MuhasebeDayRow>();
  let orderIds = new Set<string>();
  let unitCount = 0;
  let iptal = 0;

  for (const pkg of input.packages) {
    const ms = Date.parse(pkg.orderDate);
    if (!Number.isFinite(ms) || ms < window.fromMs || ms > window.toMs) continue;
    const day = istanbulParts(ms);
    if (CANCELLED.has(pkg.trendyolStatus)) {
      iptal += 1;
      continue;
    }
    orderIds.add(pkg.packageId);
    const qty = pkg.items.reduce((sum, line) => sum + Math.max(1, line.quantity || 1), 0);
    unitCount += qty;
    const row = dayMap.get(day) ?? {
      date: day,
      orderCount: 0,
      unitCount: 0,
      netSalesAvailable: false as const,
      note: "Tutar alanları mevcut Trendyol sipariş bağlantısında yok.",
    };
    row.orderCount += 1;
    row.unitCount += qty;
    dayMap.set(day, row);
  }

  return {
    periodLabel: window.label,
    fromIso: new Date(window.fromMs).toISOString(),
    toIso: new Date(window.toMs).toISOString(),
    syncedAt: new Date(nowMs).toISOString(),
    source: "Trendyol sipariş paketleri (getShipmentPackages / v2 orders önbelleği)",
    coverageNote:
      "Satıcı paneli ciro/komisyon/ödeme raporlarıyla birebir eşleşme bu bağlayıcıda doğrulanamadı. Sipariş sayısı ve satılan adet paket satırlarından üretilir; brüt/net TL için resmi mali alan gerekir.",
    totals: {
      siparisSayisi: orderIds.size,
      satilanAdet: unitCount,
      brutSatis: null,
      saticiIndirimi: null,
      iptal,
      iade: null,
      netSatis: null,
    },
    days: [...dayMap.values()].sort((a, b) => b.date.localeCompare(a.date)),
    fees: {
      komisyon: null,
      kargo: null,
      hizmet: null,
      netPayout: null,
      note: "Settlement / payout API bağlı değil · Veri yok",
    },
    stockCosts: {
      filamentTry: input.filamentCostTry ?? null,
      packagingTry: input.packagingCostTry ?? null,
      coverageNote:
        "Filament/ambalaj maliyeti yalnızca bağlı stok hareketlerinden doldurulur; eksik dönemler tahmini kalan üretmez.",
    },
  };
}
