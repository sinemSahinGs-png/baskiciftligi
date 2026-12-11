/**
 * Public product-page signals (not official seller Favori&Görüntülenme API).
 * Used as visibility / trust proxies when Integration API has no views/cart.
 */
export type ProductPageSignal = {
  barcode: string;
  contentId?: string;
  productUrl?: string;
  rating: number | null;
  ratingCount: number | null;
  commentCount: number | null;
  favoriteCount: number | null;
  /** Model estimate band — not Trendyol panel views. */
  viewBand: "cok_dusuk" | "dusuk" | "orta" | "yuksek" | "bilinmiyor";
  estimatedDailyViews: number | null;
  /** Proxy: sales / max(ratingCount, favorites) style engagement conversion. */
  engagementToSalePct: number | null;
};

export function viewBandLabel(band: ProductPageSignal["viewBand"]) {
  switch (band) {
    case "cok_dusuk":
      return "Çok düşük";
    case "dusuk":
      return "Düşük";
    case "orta":
      return "Orta";
    case "yuksek":
      return "Yüksek";
    default:
      return "Bilinmiyor";
  }
}

/** Heuristic daily-view estimate from public social proof + sales velocity. */
export function estimateViewBand(input: {
  ratingCount: number | null;
  favoriteCount: number | null;
  unitsPerDay: number;
  onSale: boolean | null;
}): Pick<ProductPageSignal, "viewBand" | "estimatedDailyViews"> {
  const ratings = Math.max(0, input.ratingCount ?? 0);
  const favs = Math.max(0, input.favoriteCount ?? 0);
  const social = ratings * 2.2 + favs * 0.35;
  const salesBoost = input.unitsPerDay * 18;
  const base = social * 0.08 + salesBoost;
  const estimated =
    input.onSale === false
      ? Math.round(base * 0.35)
      : Math.round(Math.max(base, input.unitsPerDay > 0 ? input.unitsPerDay * 25 : 0));

  if ((input.ratingCount == null && input.favoriteCount == null) || estimated <= 0) {
    return { viewBand: "bilinmiyor", estimatedDailyViews: null };
  }
  if (estimated < 15) return { viewBand: "cok_dusuk", estimatedDailyViews: estimated };
  if (estimated < 60) return { viewBand: "dusuk", estimatedDailyViews: estimated };
  if (estimated < 200) return { viewBand: "orta", estimatedDailyViews: estimated };
  return { viewBand: "yuksek", estimatedDailyViews: estimated };
}

export function engagementToSalePct(input: {
  unitCount: number;
  ratingCount: number | null;
  favoriteCount: number | null;
}): number | null {
  const denom = Math.max(input.ratingCount ?? 0, Math.round((input.favoriteCount ?? 0) / 8), 0);
  if (denom <= 0) return null;
  return Math.round((input.unitCount / denom) * 1000) / 10;
}

export function visibilityIndex(input: {
  onSale: boolean | null;
  stockQty: number | null;
  rating: number | null;
  ratingCount: number | null;
  favoriteCount: number | null;
  unitsPerDay: number;
  hasImage: boolean;
}): number {
  let score = 0;
  if (input.onSale !== false) score += 18;
  if ((input.stockQty ?? 0) > 0) score += 12;
  if ((input.stockQty ?? 0) >= 10) score += 6;
  if (input.hasImage) score += 8;
  if (input.rating != null) {
    score += Math.min(20, input.rating * 4);
  }
  if ((input.ratingCount ?? 0) > 0) score += Math.min(16, Math.log10((input.ratingCount ?? 1) + 1) * 8);
  if ((input.favoriteCount ?? 0) > 0) {
    score += Math.min(12, Math.log10((input.favoriteCount ?? 1) + 1) * 5);
  }
  score += Math.min(14, input.unitsPerDay * 4);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function parseProductPageSignals(html: string): {
  rating: number | null;
  ratingCount: number | null;
  commentCount: number | null;
  favoriteCount: number | null;
} {
  const score = html.match(
    /"ratingScore"\s*:\s*\{\s*"averageRating"\s*:\s*([0-9.]+)\s*,\s*"commentCount"\s*:\s*(\d+)\s*,\s*"totalCount"\s*:\s*(\d+)\s*\}/,
  );
  const fav =
    html.match(/"favoriteCount"\s*:\s*(\d+)/i) ||
    html.match(/"favCount"\s*:\s*(\d+)/i) ||
    html.match(/"wishlistCount"\s*:\s*(\d+)/i);

  return {
    rating: score ? Number(score[1]) : null,
    commentCount: score ? Number(score[2]) : null,
    ratingCount: score ? Number(score[3]) : null,
    favoriteCount: fav ? Number(fav[1]) : null,
  };
}
