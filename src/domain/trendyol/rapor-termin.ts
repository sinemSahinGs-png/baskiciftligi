import type { SalesLineInput } from "@/domain/workshop-stock/sales";

const CANCELLED = new Set(["Cancelled", "UnSupplied"]);

export type TerminPackageRow = {
  packageId: string;
  orderNumber: string;
  status: string;
  promisedHours: number | null;
  hoursToDue: number | null;
  state: "ok" | "tight" | "overdue" | "unknown";
};

export type TerminSnapshot = {
  withPromise: number;
  overdue: number;
  tight: number;
  ok: number;
  unknown: number;
  avgPromisedHours: number | null;
  medianPromisedHours: number | null;
  recommendPromisedHours: number | null;
  action: "shorten" | "keep" | "lengthen" | "instrument";
  headline: string;
  detail: string;
  steps: Array<{ step: number; title: string; detail: string }>;
  samples: TerminPackageRow[];
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2) * 10) / 10;
  }
  return Math.round((sorted[mid] ?? 0) * 10) / 10;
}

export function buildTerminSnapshot(
  packages: SalesLineInput[],
  nowMs = Date.now(),
): TerminSnapshot {
  const rows: TerminPackageRow[] = [];
  const promised: number[] = [];

  for (const pkg of packages) {
    if (CANCELLED.has(pkg.trendyolStatus)) continue;
    const orderMs = Date.parse(pkg.orderDate);
    const dueMs = pkg.lastDispatchAt ? Date.parse(pkg.lastDispatchAt) : NaN;
    const hasDue = Number.isFinite(dueMs);
    const hasOrder = Number.isFinite(orderMs);
    const promisedHours =
      hasDue && hasOrder ? Math.round(((dueMs - orderMs) / 3_600_000) * 10) / 10 : null;
    if (promisedHours != null && promisedHours > 0) promised.push(promisedHours);
    const hoursToDue = hasDue ? Math.round(((dueMs - nowMs) / 3_600_000) * 10) / 10 : null;

    let state: TerminPackageRow["state"] = "unknown";
    if (hasDue) {
      if ((hoursToDue ?? 0) < 0 && pkg.trendyolStatus === "Picking") state = "overdue";
      else if ((hoursToDue ?? 99) <= 12 && pkg.trendyolStatus === "Picking") state = "tight";
      else state = "ok";
    }

    rows.push({
      packageId: pkg.packageId,
      orderNumber: pkg.orderNumber,
      status: pkg.trendyolStatus,
      promisedHours,
      hoursToDue,
      state,
    });
  }

  const overdue = rows.filter((r) => r.state === "overdue").length;
  const tight = rows.filter((r) => r.state === "tight").length;
  const ok = rows.filter((r) => r.state === "ok").length;
  const unknown = rows.filter((r) => r.state === "unknown").length;
  const withPromise = rows.filter((r) => r.promisedHours != null).length;
  const avg =
    promised.length > 0
      ? Math.round((promised.reduce((a, b) => a + b, 0) / promised.length) * 10) / 10
      : null;
  const med = median(promised);

  let action: TerminSnapshot["action"] = "instrument";
  let recommendPromisedHours: number | null = med;
  let headline = "Termin verisi zayıf — önce ölçüm";
  let detail =
    "Çoğu pakette agreedDeliveryDate yok veya henüz işlenmedi. Termin kısalt/uzat kararı için söz verilen süre + gecikme oranı gerekir.";

  if (withPromise >= 3) {
    const overdueRate = overdue / Math.max(1, withPromise);
    if (overdueRate >= 0.15 || tight / Math.max(1, withPromise) >= 0.35) {
      action = "lengthen";
      recommendPromisedHours = Math.ceil((med ?? avg ?? 48) * 1.25);
      headline = "Termin baskısı yüksek — süreyi uzat";
      detail = `Sözü olan paketlerin %${Math.round(overdueRate * 100)}’i gecikmiş / sıkışık. Ortalama söz ${(avg ?? 0).toFixed(1)} sa. Önerilen vaat ~${recommendPromisedHours} sa; aksi halde buybox ve iptal riski artar.`;
    } else if (overdueRate <= 0.03 && (med ?? 99) >= 60 && tight === 0) {
      action = "shorten";
      recommendPromisedHours = Math.max(24, Math.round((med ?? 72) * 0.75));
      headline = "Termin gevşek — kısaltarak rekabet et";
      detail = `Gecikme yok, medyan vaat ${(med ?? 0).toFixed(1)} sa. ~${recommendPromisedHours} sa vaadi daha agresif kargo/termin skoru ve dönüşüm getirir; üretim tamponunu kontrol et.`;
    } else {
      action = "keep";
      recommendPromisedHours = Math.round(med ?? avg ?? 48);
      headline = "Termin dengede — ritmi koru";
      detail = `Medyan vaat ${(med ?? 0).toFixed(1)} sa, gecikme kontrollü. Günlük Picking kuyruğunu aynı saatte boşalt; vaadi bozmadan reklam ölçekle.`;
    }
  }

  const steps =
    action === "lengthen"
      ? [
          {
            step: 1,
            title: "Satıcı panelinde kargo/termin vaadini güncelle",
            detail: `Hedef ~${recommendPromisedHours} saat. Özellikle 3D baskı SKU’larında üretim+paket tamponu koy.`,
          },
          {
            step: 2,
            title: "Bugün overdue Picking paketlerini temizle",
            detail: "Gecikenleri önce bas/paketle; reklamı bu SKU’larda geçici kıs.",
          },
          {
            step: 3,
            title: "Kapasite planı",
            detail: "Günlük sipariş × ortalama baskı süresi > kapasite ise yeni sipariş girişini reklamla yavaşlat.",
          },
        ]
      : action === "shorten"
        ? [
            {
              step: 1,
              title: "Hızlı kargo vaadini A/B test et",
              detail: `7 gün boyunca ~${recommendPromisedHours} sa vaat; dönüşüm ve gecikme oranını izle.`,
            },
            {
              step: 2,
              title: "Hazır stok SKU’larını ayır",
              detail: "Anında çıkan ürünlerde kısa termin, baskıya bağlı ürünlerde uzun termin kullan.",
            },
            {
              step: 3,
              title: "Söz–fiili farkı ölç",
              detail: "Her gün ‘vaat edilen − kargo hazır’ saatini kaydet; 48 sa üstü sapmada geri uzat.",
            },
          ]
        : [
            {
              step: 1,
              title: "Günlük termin panosu",
              detail: "Sabah Picking + son 12 sa vaat bitenleri ayır; barkod/paketleme ile aynı sırada çalış.",
            },
            {
              step: 2,
              title: "AgreedDeliveryDate kapsamını artır",
              detail: "API’de tarih gelmeyen paket oranını düşür; yoksa termin skoru kör kalır.",
            },
            {
              step: 3,
              title: "Reklam ↔ üretim senkronu",
              detail: "Hot ürün reklamı açmadan önce 3 günlük üretim tamponu doğrula.",
            },
          ];

  return {
    withPromise,
    overdue,
    tight,
    ok,
    unknown,
    avgPromisedHours: avg,
    medianPromisedHours: med,
    recommendPromisedHours,
    action,
    headline,
    detail,
    steps,
    samples: rows
      .filter((r) => r.state === "overdue" || r.state === "tight")
      .slice(0, 8)
      .concat(rows.filter((r) => r.state === "ok").slice(0, 2))
      .slice(0, 10),
  };
}
