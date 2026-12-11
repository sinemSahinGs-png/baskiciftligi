/** Trendyol TR psikolojik fiyat baremleri (TL). */
export const TRENDYOL_PRICE_BAREMS_TRY = [
  49, 59, 69, 79, 89, 99, 119, 129, 139, 149, 159, 169, 179, 189, 199, 219, 229, 249, 269,
  279, 299, 319, 349, 379, 399, 449, 499, 549, 599, 649, 699, 749, 799, 849, 899, 949, 999,
  1099, 1199, 1299, 1499, 1699, 1899, 1999, 2499, 2999,
] as const;

/**
 * Trendyol barem-altı kargo bandı: 0–199.99 vs 200–349.99 ayrı fiyatlanır.
 * OCTO kuralı: kampanyayla 249→199’a düşüp 200 altına inmek kargo/ekonomi bozar — yükselt.
 */
export const CARGO_BAND_FLOOR_TRY = 200;
export const SAFE_ABOVE_CARGO_BAREMS = [219, 229, 249, 269, 279, 299] as const;

export type PriceAction = "raise" | "hold" | "cut" | "anchor" | "fix_cargo";

export type PriceBaremAdvice = {
  barcode: string;
  productName: string;
  saleTry: number;
  listTry: number | null;
  discountPct: number | null;
  nearestBarem: number;
  suggestedSaleTry: number;
  action: PriceAction;
  baremCode: string;
  rationale: string;
  campaignTrap: boolean;
  belowCargoBand: boolean;
};

function nearestBarem(price: number): number {
  let best: number = TRENDYOL_PRICE_BAREMS_TRY[0]!;
  let bestDist = Math.abs(price - best);
  for (const barem of TRENDYOL_PRICE_BAREMS_TRY) {
    const dist = Math.abs(price - barem);
    if (dist < bestDist) {
      best = barem;
      bestDist = dist;
    }
  }
  return best;
}

function nextLowerBarem(price: number): number {
  let found: number = TRENDYOL_PRICE_BAREMS_TRY[0]!;
  for (const barem of TRENDYOL_PRICE_BAREMS_TRY) {
    if (barem < price - 0.5) found = barem;
    else break;
  }
  return found;
}

function nextHigherBarem(price: number): number {
  for (const barem of TRENDYOL_PRICE_BAREMS_TRY) {
    if (barem > price + 0.5) return barem;
  }
  return TRENDYOL_PRICE_BAREMS_TRY[TRENDYOL_PRICE_BAREMS_TRY.length - 1]!;
}

/** Cut önerisi 200 altına inerse 200 üstü güvenli bareme kilitle. */
export function safeCutTarget(fromSale: number): number {
  const raw = nextLowerBarem(fromSale);
  if (raw >= CARGO_BAND_FLOOR_TRY) return raw;
  // Zaten 200+ ise altına inme — en yakın güvenli üst barem tut
  if (fromSale >= CARGO_BAND_FLOOR_TRY) {
    return SAFE_ABOVE_CARGO_BAREMS.find((b) => b <= fromSale) ?? 219;
  }
  return 219;
}

export function firstSafeAboveCargo(minExclusive = CARGO_BAND_FLOOR_TRY - 0.01): number {
  for (const barem of SAFE_ABOVE_CARGO_BAREMS) {
    if (barem > minExclusive) return barem;
  }
  return 219;
}

export function baremCodeFor(price: number): string {
  const barem = nearestBarem(price);
  const idx = TRENDYOL_PRICE_BAREMS_TRY.indexOf(barem as (typeof TRENDYOL_PRICE_BAREMS_TRY)[number]);
  const band = idx < 0 ? "X" : String(Math.floor(idx / 5) + 1).padStart(2, "0");
  return `TB-${band}-${barem}`;
}

/** 249 liste → 199 satış gibi kampanya tuzağı. */
export function detectCampaignTrap(saleTry: number, listTry: number | null): boolean {
  if (!(saleTry > 0)) return false;
  if (saleTry >= CARGO_BAND_FLOOR_TRY) return false;
  if (listTry != null && listTry >= 249 && saleTry <= 199.99) return true;
  // Klasik 199 kampanya baremi
  if (saleTry >= 189 && saleTry <= 199.99) return true;
  return false;
}

/**
 * Ticari fiyat kararı (OCTO):
 * - 200 TL altı / 249→199 kampanya → fix_cargo / raise
 * - hot + dar stok → raise (200+ barem)
 * - soft + şişkin → cut ama asla 200 altına
 * - aşırı liste makası → anchor
 */
export function advisePriceBarem(input: {
  barcode: string;
  productName: string;
  saleTry: number;
  listTry?: number | null;
  tier: "hot" | "rising" | "steady" | "soft" | "cold";
  stockQty: number | null;
  rating: number | null;
  unitCount: number;
}): PriceBaremAdvice | null {
  if (!(input.saleTry > 0)) return null;
  const sale = Math.round(input.saleTry * 100) / 100;
  const list = input.listTry != null && input.listTry > sale ? input.listTry : null;
  const discountPct =
    list != null ? Math.round(((list - sale) / list) * 1000) / 10 : null;
  const nearest = nearestBarem(sale);
  const belowCargoBand = sale < CARGO_BAND_FLOOR_TRY;
  const campaignTrap = detectCampaignTrap(sale, list);

  let action: PriceAction = "hold";
  let suggested = nearest;
  let rationale = `${sale} TL · barem ${nearest} (${baremCodeFor(sale)}).`;

  if (campaignTrap || belowCargoBand) {
    action = "fix_cargo";
    // Liste 249+ ise 249’a dön; değilse 219/229
    if (list != null && list >= 249) suggested = nearestBarem(list) >= 249 ? 249 : firstSafeAboveCargo();
    else if (list != null && list >= CARGO_BAND_FLOOR_TRY) suggested = nearestBarem(Math.max(list, 219));
    else suggested = firstSafeAboveCargo();
    if (suggested < CARGO_BAND_FLOOR_TRY) suggested = 219;
    rationale = campaignTrap
      ? `Kampanya tuzağı: ${list ?? "?"}→${sale} TL (200 altı). Kargo bandı bozuluyor — ${suggested} TL’ye çek (${baremCodeFor(suggested)}).`
      : `${sale} TL, 200₺ kargo eşiğinin altında. ${suggested} TL’ye yükselt; 199 kampanyasını kapat.`;
  } else if (discountPct != null && discountPct >= 45) {
    action = "anchor";
    suggested = nearest;
    rationale = `Liste–satış makası %${discountPct}. Listeyi ${nextHigherBarem(sale)} civarına çek; satışı baremde tut.`;
  } else if (
    (input.tier === "hot" || input.tier === "rising") &&
    (input.stockQty == null || input.stockQty <= 8) &&
    input.unitCount >= 3
  ) {
    action = "raise";
    suggested = nextHigherBarem(sale);
    rationale = `Talep yüksek, stok dar. ${sale} → ${suggested} TL · marj al.`;
  } else if (
    (input.tier === "soft" || input.tier === "cold") &&
    (input.stockQty == null || input.stockQty >= 15)
  ) {
    const target = safeCutTarget(sale);
    if (target < sale - 0.5 && target >= CARGO_BAND_FLOOR_TRY) {
      action = "cut";
      suggested = target;
      rationale = `Zayıf satış / şişkin stok. ${sale} → ${suggested} TL (200 altına inmeden).`;
    } else if (sale < CARGO_BAND_FLOOR_TRY) {
      action = "fix_cargo";
      suggested = firstSafeAboveCargo();
      rationale = `İndirim yerine 200 üstüne çıkar: ${sale} → ${suggested} TL.`;
    } else {
      action = "hold";
      suggested = sale;
      rationale = `Alt barem 200’ün altına inerdi — tut ${sale} TL; reklam/içerik dene.`;
    }
  } else if (Math.abs(sale - nearest) >= 8) {
    action = "hold";
    suggested = nearest >= CARGO_BAND_FLOOR_TRY ? nearest : firstSafeAboveCargo();
    rationale = `Barem dışı (${sale} vs ${nearest}). ${suggested} TL’ye hizala.`;
  } else if ((input.rating ?? 5) < 3.8 && input.tier !== "hot") {
    const target = safeCutTarget(sale);
    if (target < sale - 0.5 && target >= CARGO_BAND_FLOOR_TRY) {
      action = "cut";
      suggested = target;
      rationale = `Puan ${(input.rating ?? 0).toFixed(1)} düşük. ${sale} → ${suggested} TL (200+).`;
    } else {
      action = "hold";
      suggested = sale;
      rationale = `Düşük puan — fiyatı 200 altına indirme; içerik/yorum düzelt.`;
    }
  }

  return {
    barcode: input.barcode,
    productName: input.productName,
    saleTry: sale,
    listTry: list,
    discountPct,
    nearestBarem: nearest,
    suggestedSaleTry: suggested,
    action,
    baremCode: baremCodeFor(suggested),
    rationale,
    campaignTrap,
    belowCargoBand,
  };
}
