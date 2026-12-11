import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { deriveShortProductName } from "@/domain/shipping-labels/label-summary";
import type { PackageLine } from "@/domain/shipping-labels/types";
import type { SalesLineInput } from "@/domain/workshop-stock/sales";
import {
  EMPTY_BUYBOX,
  type BuyboxSnapshot,
} from "@/domain/trendyol/rapor-buybox";
import { buildExpertBrief, type ExpertBrief } from "@/domain/trendyol/rapor-expert";
import {
  EMPTY_FUNNEL,
  type FunnelSnapshot,
} from "@/domain/trendyol/rapor-funnel";
import { advisePriceBarem, type PriceBaremAdvice } from "@/domain/trendyol/rapor-pricing";
import { buildSeasonSnapshot, type SeasonSnapshot } from "@/domain/trendyol/rapor-season";
import {
  engagementToSalePct,
  estimateViewBand,
  visibilityIndex,
  type ProductPageSignal,
} from "@/domain/trendyol/rapor-signals";
import { buildTerminSnapshot, type TerminSnapshot } from "@/domain/trendyol/rapor-termin";

const IST = "Europe/Istanbul";
const CANCELLED = new Set(["Cancelled", "UnSupplied"]);

export type RaporPeriodKind = "today" | "last_7" | "last_30" | "this_month";

export type RaporPeriod = { kind: RaporPeriodKind };

export type RaporDayRow = {
  date: string;
  orderCount: number;
  unitCount: number;
};

export type RaporProductTier = "hot" | "rising" | "steady" | "soft" | "cold";

export type RaporProductRow = {
  key: string;
  name: string;
  shortName: string;
  color: string;
  barcode: string;
  sku: string;
  imageUrl: string;
  unitCount: number;
  orderCount: number;
  sharePct: number;
  unitsPerDay: number;
  priorUnitCount: number;
  trendPct: number | null;
  stockQty: number | null;
  onSale: boolean | null;
  productUrl: string;
  tier: RaporProductTier;
  saleTry: number | null;
  listTry: number | null;
  rating: number | null;
  ratingCount: number | null;
  favoriteCount: number | null;
  viewBand: ProductPageSignal["viewBand"];
  estimatedDailyViews: number | null;
  engagementToSalePct: number | null;
  visibilityScore: number;
};

export type RaporPlayStep = {
  step: number;
  title: string;
  detail: string;
};

export type RaporAdvice = {
  id: string;
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  why: string;
  productKey?: string;
  productName?: string;
  steps: RaporPlayStep[];
};

export type RaporVisibilityRow = {
  barcode: string;
  productName: string;
  viewBand: ProductPageSignal["viewBand"];
  estimatedDailyViews: number | null;
  rating: number | null;
  ratingCount: number | null;
  favoriteCount: number | null;
  engagementToSalePct: number | null;
  visibilityScore: number;
  unitCount: number;
  issue: string;
};

export type RaporSnapshot = {
  periodLabel: string;
  fromIso: string;
  toIso: string;
  priorFromIso: string;
  priorToIso: string;
  syncedAt: string;
  source: string;
  coverageNote: string;
  totals: {
    siparisSayisi: number;
    satilanAdet: number;
    iptal: number;
    aktifUrun: number;
    unitsPerDay: number;
    priorSiparis: number;
    priorAdet: number;
    orderTrendPct: number | null;
    unitTrendPct: number | null;
    avgOrderTry: number | null;
    revenueTry: number | null;
  };
  days: RaporDayRow[];
  products: RaporProductRow[];
  advice: RaporAdvice[];
  pricing: PriceBaremAdvice[];
  termin: TerminSnapshot;
  visibility: RaporVisibilityRow[];
  season: SeasonSnapshot;
  funnel: FunnelSnapshot;
  buybox: BuyboxSnapshot;
  expert: ExpertBrief;
};

export type RaporCatalogHint = {
  barcode: string;
  title?: string;
  imageUrl?: string;
  quantity?: number | null;
  onSale?: boolean | null;
  productUrl?: string;
  saleTry?: number | null;
  listTry?: number | null;
  contentId?: string;
};

export type RaporSignalHint = {
  barcode: string;
  rating?: number | null;
  ratingCount?: number | null;
  commentCount?: number | null;
  favoriteCount?: number | null;
  productUrl?: string;
  contentId?: string;
};

function istanbulDayKey(ms: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function dayBoundsIstanbul(dayKey: string) {
  const fromMs = Date.parse(`${dayKey}T00:00:00+03:00`);
  return { fromMs, toMs: fromMs + 86_400_000 - 1 };
}

function monthBounds(year: number, monthIndex0: number) {
  const start = Date.parse(
    `${year}-${String(monthIndex0 + 1).padStart(2, "0")}-01T00:00:00+03:00`,
  );
  const nextMonth = monthIndex0 === 11 ? 0 : monthIndex0 + 1;
  const nextYear = monthIndex0 === 11 ? year + 1 : year;
  const end =
    Date.parse(
      `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-01T00:00:00+03:00`,
    ) - 1;
  return { fromMs: start, toMs: end };
}

export function resolveRaporWindow(period: RaporPeriod, nowMs = Date.now()) {
  const todayKey = istanbulDayKey(nowMs);
  if (period.kind === "today") {
    const bounds = dayBoundsIstanbul(todayKey);
    return { ...bounds, label: `Bugün · ${todayKey}`, daySpan: 1 };
  }
  if (period.kind === "last_7") {
    const end = dayBoundsIstanbul(todayKey).toMs;
    const start = dayBoundsIstanbul(istanbulDayKey(nowMs - 6 * 86_400_000)).fromMs;
    return { fromMs: start, toMs: end, label: "Son 7 gün", daySpan: 7 };
  }
  if (period.kind === "last_30") {
    const end = dayBoundsIstanbul(todayKey).toMs;
    const start = dayBoundsIstanbul(istanbulDayKey(nowMs - 29 * 86_400_000)).fromMs;
    return { fromMs: start, toMs: end, label: "Son 30 gün", daySpan: 30 };
  }
  const [y, m] = todayKey.split("-").map(Number);
  const bounds = monthBounds(y!, m! - 1);
  const daySpan = Math.max(1, Math.ceil((bounds.toMs - bounds.fromMs + 1) / 86_400_000));
  return {
    ...bounds,
    label: `Bu ay · ${y}-${String(m).padStart(2, "0")}`,
    daySpan,
  };
}

function priorWindow(fromMs: number, toMs: number) {
  const span = Math.max(1, toMs - fromMs + 1);
  return { fromMs: fromMs - span, toMs: fromMs - 1 };
}

function pctChange(current: number, prior: number): number | null {
  if (prior <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - prior) / prior) * 1000) / 10;
}

function lineKey(line: PackageLine) {
  return variantIdentity({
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
}

type Agg = {
  key: string;
  name: string;
  shortName: string;
  color: string;
  barcode: string;
  sku: string;
  imageUrl: string;
  unitCount: number;
  orderIds: Set<string>;
};

function accumulate(
  packages: SalesLineInput[],
  fromMs: number,
  toMs: number,
): {
  byKey: Map<string, Agg>;
  orderCount: number;
  unitCount: number;
  iptal: number;
  days: Map<string, RaporDayRow>;
  revenueTry: number;
} {
  const byKey = new Map<string, Agg>();
  const orderIds = new Set<string>();
  const days = new Map<string, RaporDayRow>();
  let unitCount = 0;
  let iptal = 0;
  let revenueTry = 0;

  for (const pkg of packages) {
    const ms = Date.parse(pkg.orderDate);
    if (!Number.isFinite(ms) || ms < fromMs || ms > toMs) continue;
    if (CANCELLED.has(pkg.trendyolStatus)) {
      iptal += 1;
      continue;
    }
    orderIds.add(pkg.packageId);
    if (pkg.totalPriceTry != null && Number.isFinite(pkg.totalPriceTry)) {
      revenueTry += pkg.totalPriceTry;
    }
    const day = istanbulDayKey(ms);
    const dayRow = days.get(day) ?? { date: day, orderCount: 0, unitCount: 0 };
    dayRow.orderCount += 1;
    let pkgUnits = 0;
    for (const line of pkg.items) {
      const qty = Math.max(1, line.quantity || 1);
      pkgUnits += qty;
      const key = lineKey(line);
      const shortName = deriveShortProductName(line.name, line.shortName) || line.name;
      const current = byKey.get(key) ?? {
        key,
        name: line.name,
        shortName,
        color: (line.color || line.variant || "").trim(),
        barcode: (line.barcode || "").trim(),
        sku: (line.sku || "").trim(),
        imageUrl: (line.imageUrl || "").trim(),
        unitCount: 0,
        orderIds: new Set<string>(),
      };
      current.unitCount += qty;
      current.orderIds.add(pkg.packageId);
      if (!current.imageUrl && line.imageUrl) current.imageUrl = line.imageUrl;
      byKey.set(key, current);
    }
    dayRow.unitCount += pkgUnits;
    unitCount += pkgUnits;
    days.set(day, dayRow);
  }

  return { byKey, orderCount: orderIds.size, unitCount, iptal, days, revenueTry };
}

function assignTier(rows: Array<Omit<RaporProductRow, "tier">>): RaporProductRow[] {
  return rows.map((row) => {
    let tier: RaporProductTier = "steady";
    if (row.sharePct >= 18 || row.unitCount >= 12) tier = "hot";
    else if ((row.trendPct ?? 0) >= 40 && row.unitCount >= 2) tier = "rising";
    else if (row.unitCount === 0) tier = "cold";
    else if ((row.trendPct ?? 0) <= -25 || row.sharePct < 3) tier = "soft";
    return { ...row, tier };
  });
}

function buildAdvice(
  products: RaporProductRow[],
  totals: RaporSnapshot["totals"],
  visibility: RaporVisibilityRow[],
  termin: TerminSnapshot,
): RaporAdvice[] {
  const advice: RaporAdvice[] = [];
  let id = 0;
  const nextId = () => `adv-${++id}`;

  const hot = products.filter((p) => p.tier === "hot").slice(0, 3);
  for (const product of hot) {
    advice.push({
      id: nextId(),
      severity: "high",
      title: `${product.shortName}: satış motorunu koru`,
      why: `Dönemde satışların %${product.sharePct.toFixed(1)}’i bu üründen · ${product.unitCount} adet · görünürlük skoru ${product.visibilityScore}.`,
      productKey: product.key,
      productName: product.shortName,
      steps: [
        {
          step: 1,
          title: "Stok ve üretim tamponu",
          detail: "En az 5–7 günlük satış hızına yetecek stok / baskı planı koy; stock-out buybox’ı öldürür.",
        },
        {
          step: 2,
          title: "Reklam bütçesini buraya kaydır",
          detail: "Trendyol Reklam’da bu barkodu önceliklendir; düşük dönüşümlü SKU’lardan bütçe çek.",
        },
        {
          step: 3,
          title: "Buybox ve fiyat kilidi",
          detail: "Rakip fiyatını günlük kontrol et; barem önerisine göre yükselt veya tut.",
        },
      ],
    });
  }

  const rising = products.filter((p) => p.tier === "rising").slice(0, 3);
  for (const product of rising) {
    advice.push({
      id: nextId(),
      severity: "medium",
      title: `${product.shortName}: yükselişi hızlandır`,
      why: `Önceki döneme göre %+${product.trendPct ?? 0} · momentum var.`,
      productKey: product.key,
      productName: product.shortName,
      steps: [
        {
          step: 1,
          title: "Görsel / video güçlendir",
          detail: "İlk 3 görseli yenile; hareketli ürünlerde kısa video CTR’yi artırır.",
        },
        {
          step: 2,
          title: "Başlık ve varyant netliği",
          detail: "Renk/ölçü kelimelerini başlığa ekle; arama eşleşmesi ve tıklama artar.",
        },
        {
          step: 3,
          title: "Küçük flaş veya kupon",
          detail: "48–72 saatlik sınırlı aksiyonla sepete eklemeyi zorla; ardından reklamı büyüt.",
        },
      ],
    });
  }

  for (const row of visibility.filter((v) => v.unitCount === 0).slice(0, 4)) {
    advice.push({
      id: nextId(),
      severity: row.ratingCount === 0 || row.rating == null ? "critical" : "high",
      title: `${row.productName}: görünürlük / güven açığı`,
      why: row.issue,
      productName: row.productName,
      steps: [
        {
          step: 1,
          title: "Trafik mi, dönüşüm mü?",
          detail:
            row.viewBand === "cok_dusuk" || row.viewBand === "dusuk"
              ? "Önce başlık/kapak/reklam ile görünürlük bandını yükselt; fiyat indirimi ikincil."
              : "Görünürlük orta/yüksekse fiyat baremi, termin ve puanı düzelt.",
        },
        {
          step: 2,
          title: "Sosyal kanıt",
          detail:
            row.ratingCount === 0 || row.rating == null
              ? "Puansız listing: organik ilk satış + doğal yorum önceliği; agresif reklamı ertele."
              : `Puan ${(row.rating ?? 0).toFixed(1)} / ${row.ratingCount} değerlendirme — düşükse içerik ve Q&A.`,
        },
        {
          step: 3,
          title: "Favori sızıntısı kontrolü",
          detail:
            (row.favoriteCount ?? 0) >= 40
              ? "Favori yüksek satış yok → sepet eşiği (fiyat/kargo/varyant) sızdırıyor."
              : "Favori de düşükse ürün keşfedilmiyor; kategori kelimesi + vitrin.",
        },
      ],
    });
  }

  const soft = products.filter((p) => p.tier === "soft").slice(0, 3);
  for (const product of soft) {
    advice.push({
      id: nextId(),
      severity: product.unitCount === 0 ? "critical" : "medium",
      title: `${product.shortName}: dönüşümü toparla`,
      why:
        product.trendPct != null
          ? `Trend %${product.trendPct} · pay %${product.sharePct.toFixed(1)} · görünürlük ${product.visibilityScore}.`
          : `Pay düşük (%${product.sharePct.toFixed(1)}) · görünürlük veya teklif zayıf olabilir.`,
      productKey: product.key,
      productName: product.shortName,
      steps: [
        {
          step: 1,
          title: "Rakip ve Buybox kontrolü",
          detail: "Aynı barkod/kategori rakiplerinin fiyat ve kargo vaadine bak; kaybedilen buybox satışı keser.",
        },
        {
          step: 2,
          title: "İçerik A/B",
          detail: "Kapak görseli + ilk 2 cümleyi yeniden yaz; ‘ne işe yarar’ vaadini öne al.",
        },
        {
          step: 3,
          title: "Soru-cevap ve yorum yanıtı",
          detail: "Bekleyen soruları 24 saatte yanıtla; güven skoru tıklama sonrası dönüşümü etkiler.",
        },
      ],
    });
  }

  if (termin.action === "lengthen" || termin.overdue > 0) {
    advice.unshift({
      id: nextId(),
      severity: "critical",
      title: "Termin baskısı — vaat ve kapasiteyi hizala",
      why: termin.detail,
      steps: termin.steps,
    });
  }

  if (totals.unitTrendPct != null && totals.unitTrendPct <= -20) {
    advice.unshift({
      id: nextId(),
      severity: "critical",
      title: "Genel satış hızı düşüyor",
      why: `Adet trendi %${totals.unitTrendPct}. Trafik, teklif veya güven katmanında acil müdahale gerekir.`,
      steps: [
        {
          step: 1,
          title: "Mağaza vitrinini tazele",
          detail: "Öne çıkan 4–6 ürünü yeniden sırala; hot/rising SKU’ları üste al.",
        },
        {
          step: 2,
          title: "Reklam + organik birlikte",
          detail: "Sadece reklama yaslanma; stokta olan güçlü ürünlere flaş/kupon ekle.",
        },
        {
          step: 3,
          title: "Günlük takip ritmi",
          detail: "Her sabah bu raporu aç: dünkü adet, hot stok, soft ürün, termin ve barem.",
        },
      ],
    });
  } else if (totals.unitsPerDay < 3 && totals.satilanAdet > 0) {
    advice.unshift({
      id: nextId(),
      severity: "high",
      title: "Günlük satış hacmini büyüt",
      why: `Ortalama ${totals.unitsPerDay.toFixed(1)} adet/gün · ölçek için trafik + teklif şart.`,
      steps: [
        {
          step: 1,
          title: "Kategori arama kelimeleri",
          detail: "En çok satan 3 ürünün başlığına aranan renk/ölçü kelimelerini ekle.",
        },
        {
          step: 2,
          title: "Reklam test bütçesi",
          detail: "Hot ürüne 3–5 gün sabit düşük bütçe; CTR ve sipariş maliyetini izle.",
        },
        {
          step: 3,
          title: "Sepet ortalama artır",
          detail: "Aynı siparişte ikinci ürün önerisi (set / yedek renk) ile adet/sipariş’i yükselt.",
        },
      ],
    });
  }

  if (advice.length === 0) {
    advice.push({
      id: nextId(),
      severity: "low",
      title: "Temel büyüme rutini",
      why: "Dönemde net bir anomali yok; düzenli optimizasyon devam etsin.",
      steps: [
        {
          step: 1,
          title: "Her gün 10 dk rapor",
          detail: "Hot stok, rising momentum, soft ürün, termin ve barem listesini tara.",
        },
        {
          step: 2,
          title: "Haftalık görsel turu",
          detail: "En az 1 soft ürünün kapak görselini yenile.",
        },
        {
          step: 3,
          title: "Aylık fiyat/rekabet",
          detail: "Top 5 ürünün rakip fiyatını kontrol et; barem kodlarıyla hizala.",
        },
      ],
    });
  }

  return advice.slice(0, 12);
}

function visibilityIssue(row: {
  shortName: string;
  unitCount: number;
  viewBand: ProductPageSignal["viewBand"];
  rating: number | null;
  ratingCount: number | null;
  favoriteCount: number | null;
  engagementToSalePct: number | null;
}): string {
  const parts: string[] = [];
  if (row.unitCount === 0) parts.push("dönemde satış yok");
  if (row.viewBand === "cok_dusuk" || row.viewBand === "dusuk") {
    parts.push(`görünürlük bandı ${row.viewBand === "cok_dusuk" ? "çok düşük" : "düşük"} (tahmini)`);
  }
  if (row.rating == null || (row.ratingCount ?? 0) === 0) {
    parts.push("puan/yorum yok");
  } else if ((row.rating ?? 5) < 3.8) {
    parts.push(`düşük puan ${(row.rating ?? 0).toFixed(1)}`);
  }
  if ((row.favoriteCount ?? 0) >= 40 && row.unitCount <= 1) {
    parts.push("favori yüksek → sepet/satış sızıntısı şüphesi");
  }
  if (row.engagementToSalePct != null && row.engagementToSalePct < 5 && row.unitCount > 0) {
    parts.push(`ilgi→satış oranı düşük (%${row.engagementToSalePct})`);
  }
  return parts.length ? parts.join(" · ") : "izlemede";
}

export function buildRaporSnapshot(input: {
  packages: SalesLineInput[];
  priorPackages?: SalesLineInput[];
  catalog?: RaporCatalogHint[];
  signals?: RaporSignalHint[];
  funnel?: FunnelSnapshot;
  buybox?: BuyboxSnapshot;
  period: RaporPeriod;
  nowMs?: number;
  source?: string;
  note?: string;
}): RaporSnapshot {
  const nowMs = input.nowMs ?? Date.now();
  const window = resolveRaporWindow(input.period, nowMs);
  const prior = priorWindow(window.fromMs, window.toMs);
  const current = accumulate(input.packages, window.fromMs, window.toMs);
  const previous = accumulate(
    input.priorPackages ?? input.packages,
    prior.fromMs,
    prior.toMs,
  );

  const catalogByBarcode = new Map<string, RaporCatalogHint>();
  for (const item of input.catalog ?? []) {
    const barcode = item.barcode.trim().toLocaleLowerCase("tr-TR");
    if (barcode) catalogByBarcode.set(barcode, item);
  }

  const signalByBarcode = new Map<string, RaporSignalHint>();
  for (const item of input.signals ?? []) {
    const barcode = item.barcode.trim().toLocaleLowerCase("tr-TR");
    if (barcode) signalByBarcode.set(barcode, item);
  }

  const totalUnits = Math.max(0, current.unitCount);
  const rows: Array<Omit<RaporProductRow, "tier">> = [...current.byKey.values()].map((agg) => {
    const priorAgg = previous.byKey.get(agg.key);
    const priorUnitCount = priorAgg?.unitCount ?? 0;
    const barcodeKey = agg.barcode.toLocaleLowerCase("tr-TR");
    const hint = barcodeKey ? catalogByBarcode.get(barcodeKey) : undefined;
    const sig = barcodeKey ? signalByBarcode.get(barcodeKey) : undefined;
    const unitsPerDay = Math.round((agg.unitCount / window.daySpan) * 100) / 100;
    const rating = sig?.rating ?? null;
    const ratingCount = sig?.ratingCount ?? null;
    const favoriteCount = sig?.favoriteCount ?? null;
    const viewEst = estimateViewBand({
      ratingCount,
      favoriteCount,
      unitsPerDay,
      onSale: hint?.onSale ?? null,
    });
    const vis = visibilityIndex({
      onSale: hint?.onSale ?? null,
      stockQty: hint?.quantity ?? null,
      rating,
      ratingCount,
      favoriteCount,
      unitsPerDay,
      hasImage: Boolean(hint?.imageUrl || agg.imageUrl),
    });
    return {
      key: agg.key,
      name: hint?.title || agg.name,
      shortName: deriveShortProductName(hint?.title || agg.name, agg.shortName) || agg.shortName,
      color: agg.color,
      barcode: agg.barcode,
      sku: agg.sku,
      imageUrl: hint?.imageUrl || agg.imageUrl,
      unitCount: agg.unitCount,
      orderCount: agg.orderIds.size,
      sharePct: totalUnits > 0 ? Math.round((agg.unitCount / totalUnits) * 1000) / 10 : 0,
      unitsPerDay,
      priorUnitCount,
      trendPct: pctChange(agg.unitCount, priorUnitCount),
      stockQty: hint?.quantity ?? null,
      onSale: hint?.onSale ?? null,
      productUrl: hint?.productUrl || sig?.productUrl || "",
      saleTry: hint?.saleTry ?? null,
      listTry: hint?.listTry ?? null,
      rating,
      ratingCount,
      favoriteCount,
      viewBand: viewEst.viewBand,
      estimatedDailyViews: viewEst.estimatedDailyViews,
      engagementToSalePct: engagementToSalePct({
        unitCount: agg.unitCount,
        ratingCount,
        favoriteCount,
      }),
      visibilityScore: vis,
    };
  });

  for (const hint of input.catalog ?? []) {
    const barcode = hint.barcode.trim();
    if (!barcode) continue;
    const key = `bc:${barcode.toLocaleLowerCase("tr-TR")}`;
    if (
      rows.some(
        (row) =>
          row.barcode.toLocaleLowerCase("tr-TR") === barcode.toLocaleLowerCase("tr-TR"),
      )
    ) {
      continue;
    }
    const barcodeKey = barcode.toLocaleLowerCase("tr-TR");
    const sig = signalByBarcode.get(barcodeKey);
    const rating = sig?.rating ?? null;
    const ratingCount = sig?.ratingCount ?? null;
    const favoriteCount = sig?.favoriteCount ?? null;
    const viewEst = estimateViewBand({
      ratingCount,
      favoriteCount,
      unitsPerDay: 0,
      onSale: hint.onSale ?? null,
    });
    rows.push({
      key,
      name: hint.title || barcode,
      shortName: deriveShortProductName(hint.title || barcode) || barcode,
      color: "",
      barcode,
      sku: "",
      imageUrl: hint.imageUrl || "",
      unitCount: 0,
      orderCount: 0,
      sharePct: 0,
      unitsPerDay: 0,
      priorUnitCount: 0,
      trendPct: null,
      stockQty: hint.quantity ?? null,
      onSale: hint.onSale ?? null,
      productUrl: hint.productUrl || sig?.productUrl || "",
      saleTry: hint.saleTry ?? null,
      listTry: hint.listTry ?? null,
      rating,
      ratingCount,
      favoriteCount,
      viewBand: viewEst.viewBand,
      estimatedDailyViews: viewEst.estimatedDailyViews,
      engagementToSalePct: engagementToSalePct({
        unitCount: 0,
        ratingCount,
        favoriteCount,
      }),
      visibilityScore: visibilityIndex({
        onSale: hint.onSale ?? null,
        stockQty: hint.quantity ?? null,
        rating,
        ratingCount,
        favoriteCount,
        unitsPerDay: 0,
        hasImage: Boolean(hint.imageUrl),
      }),
    });
  }

  rows.sort((a, b) => b.unitCount - a.unitCount || a.shortName.localeCompare(b.shortName, "tr"));
  const products = assignTier(rows).slice(0, 48);

  const revenueTry =
    current.revenueTry > 0 ? Math.round(current.revenueTry * 100) / 100 : null;
  const totals = {
    siparisSayisi: current.orderCount,
    satilanAdet: current.unitCount,
    iptal: current.iptal,
    aktifUrun: products.filter((p) => p.unitCount > 0).length,
    unitsPerDay: Math.round((current.unitCount / window.daySpan) * 100) / 100,
    priorSiparis: previous.orderCount,
    priorAdet: previous.unitCount,
    orderTrendPct: pctChange(current.orderCount, previous.orderCount),
    unitTrendPct: pctChange(current.unitCount, previous.unitCount),
    avgOrderTry:
      revenueTry != null && current.orderCount > 0
        ? Math.round((revenueTry / current.orderCount) * 100) / 100
        : null,
    revenueTry,
  };

  const productSignals: ProductPageSignal[] = products
    .filter((p) => p.barcode)
    .map((p) => ({
      barcode: p.barcode,
      productUrl: p.productUrl || undefined,
      rating: p.rating,
      ratingCount: p.ratingCount,
      commentCount: null,
      favoriteCount: p.favoriteCount,
      viewBand: p.viewBand,
      estimatedDailyViews: p.estimatedDailyViews,
      engagementToSalePct: p.engagementToSalePct,
    }));

  const visibility: RaporVisibilityRow[] = products
    .map((p) => ({
      barcode: p.barcode,
      productName: p.shortName,
      viewBand: p.viewBand,
      estimatedDailyViews: p.estimatedDailyViews,
      rating: p.rating,
      ratingCount: p.ratingCount,
      favoriteCount: p.favoriteCount,
      engagementToSalePct: p.engagementToSalePct,
      visibilityScore: p.visibilityScore,
      unitCount: p.unitCount,
      issue: visibilityIssue(p),
    }))
    .filter(
      (v) =>
        v.unitCount === 0 ||
        v.viewBand === "cok_dusuk" ||
        v.viewBand === "dusuk" ||
        v.rating == null ||
        (v.ratingCount ?? 0) === 0 ||
        (v.rating ?? 5) < 3.8 ||
        ((v.favoriteCount ?? 0) >= 40 && v.unitCount <= 1),
    )
    .sort((a, b) => a.visibilityScore - b.visibilityScore)
    .slice(0, 16);

  const pricing: PriceBaremAdvice[] = [];
  for (const product of products) {
    if (product.saleTry == null || product.saleTry <= 0) continue;
    const adviceRow = advisePriceBarem({
      barcode: product.barcode,
      productName: product.shortName,
      saleTry: product.saleTry,
      listTry: product.listTry,
      tier: product.tier,
      stockQty: product.stockQty,
      rating: product.rating,
      unitCount: product.unitCount,
    });
    if (adviceRow && adviceRow.action !== "hold") pricing.push(adviceRow);
  }
  pricing.sort((a, b) => {
    const rank = (x: PriceBaremAdvice["action"]) =>
      x === "fix_cargo" ? 0 : x === "raise" ? 1 : x === "anchor" ? 2 : x === "cut" ? 3 : 4;
    return rank(a.action) - rank(b.action);
  });

  const termin = buildTerminSnapshot(input.packages, nowMs);
  const season = buildSeasonSnapshot(products, nowMs);
  const funnel = input.funnel ?? EMPTY_FUNNEL;
  const buybox = input.buybox ?? EMPTY_BUYBOX;
  const advice = buildAdvice(products, totals, visibility, termin);
  const expert = buildExpertBrief({
    totals,
    products,
    advice,
    pricing,
    termin,
    signals: productSignals,
    periodLabel: window.label,
    season,
    funnel,
  });

  return {
    periodLabel: window.label,
    fromIso: new Date(window.fromMs).toISOString(),
    toIso: new Date(window.toMs).toISOString(),
    priorFromIso: new Date(prior.fromMs).toISOString(),
    priorToIso: new Date(prior.toMs).toISOString(),
    syncedAt: new Date(nowMs).toISOString(),
    source: input.source || "trendyol-v2-orders",
    coverageNote:
      input.note ||
      "Görüntülenme/sepet panel Excel ile gelir. 200₺ kargo eşiği, yılbaşı sezon ve buybox değişimleri uygulanır.",
    totals,
    days: [...current.days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    products,
    advice,
    pricing: pricing.slice(0, 18),
    termin,
    visibility,
    season,
    funnel,
    buybox,
    expert,
  };
}
