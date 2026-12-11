/**
 * Trendyol Satıcı Paneli → Raporlar → Favori & Görüntülenme
 * Excel/CSV içe aktarım (Integration API’de yok).
 */

export type FunnelProductRow = {
  barcode: string;
  modelCode: string;
  productName: string;
  totalViews: number | null;
  sellerViews: number | null;
  grossFavorites: number | null;
  activeFavorites: number | null;
  addToCart: number | null;
  grossOrders: number | null;
  conversionPct: number | null;
  grossUnits: number | null;
  grossRevenueTry: number | null;
};

export type FunnelInsight = {
  barcode: string;
  productName: string;
  kind: "view_no_cart" | "cart_no_order" | "fav_no_sale" | "high_convert" | "low_view";
  title: string;
  detail: string;
};

export type FunnelSnapshot = {
  source: "panel-excel" | "none";
  importedAt: string | null;
  productCount: number;
  totals: {
    totalViews: number;
    sellerViews: number;
    addToCart: number;
    grossOrders: number;
    avgConversionPct: number | null;
  };
  products: FunnelProductRow[];
  insights: FunnelInsight[];
};

function normHeader(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const raw = String(value).replace(/%/g, "").replace(/\./g, "").replace(",", ".").trim();
  // TR: 1.234,5 or 1234,5 or 1234.5
  const cleaned = String(value)
    .replace(/%/g, "")
    .trim()
    .replace(/\s/g, "");
  let parsed: number;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    parsed = Number(cleaned.replace(/\./g, "").replace(",", "."));
  } else if (/^\d+,\d+$/.test(cleaned)) {
    parsed = Number(cleaned.replace(",", "."));
  } else {
    parsed = Number(cleaned.replace(",", "."));
  }
  if (!Number.isFinite(parsed)) {
    const fallback = Number(raw);
    return Number.isFinite(fallback) ? fallback : null;
  }
  return parsed;
}

const COL = {
  barcode: ["barkod", "barcode", "barcode number"],
  model: ["model kodu", "model code", "stok kodu", "stock code", "sku"],
  name: ["urun adi", "ürün adı", "product name", "urun ismi"],
  totalViews: ["toplam goruntulenme", "toplam görüntülenme", "total views", "toplam goruntulenme sayisi"],
  sellerViews: [
    "satici goruntulenme",
    "satıcı görüntülenme",
    "seller views",
    "satici goruntulenme sayisi",
  ],
  grossFav: ["brut favorilenme", "brüt favorilenme", "gross favorite", "favorilenme"],
  activeFav: ["aktif favori", "active favorite", "aktif favori sayisi"],
  cart: ["sepete eklenme", "add to cart", "sepete eklenme sayisi"],
  orders: ["brut siparis", "brüt sipariş", "gross order", "brut siparis adedi"],
  conversion: ["satisa donus", "satışa dönüş", "conversion", "satisa donus orani"],
  units: ["brut satis adedi", "brüt satış adedi", "gross sales", "satis adedi"],
  revenue: ["brut ciro", "brüt ciro", "gross revenue", "ciro"],
} as const;

function findCol(headers: string[], aliases: readonly string[]): number {
  const norms = headers.map(normHeader);
  for (const alias of aliases) {
    const a = normHeader(alias);
    const idx = norms.findIndex((h) => h === a || h.includes(a) || a.includes(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function parseDelimited(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const delim = lines[0]!.includes("\t") ? "\t" : lines[0]!.includes(";") ? ";" : ",";
  return lines.map((line) => {
    // naive CSV with quotes
    const cells: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else inQ = !inQ;
        continue;
      }
      if (ch === delim && !inQ) {
        cells.push(cur.trim());
        cur = "";
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  });
}

export function parseFunnelTable(rows: string[][]): FunnelProductRow[] {
  if (rows.length < 2) return [];
  const headers = rows[0]!;
  const iBarcode = findCol(headers, COL.barcode);
  const iModel = findCol(headers, COL.model);
  const iName = findCol(headers, COL.name);
  const iTotal = findCol(headers, COL.totalViews);
  const iSeller = findCol(headers, COL.sellerViews);
  const iGFav = findCol(headers, COL.grossFav);
  const iAFav = findCol(headers, COL.activeFav);
  const iCart = findCol(headers, COL.cart);
  const iOrders = findCol(headers, COL.orders);
  const iConv = findCol(headers, COL.conversion);
  const iUnits = findCol(headers, COL.units);
  const iRev = findCol(headers, COL.revenue);

  const out: FunnelProductRow[] = [];
  for (const row of rows.slice(1)) {
    const productName = (iName >= 0 ? row[iName] : "") || "";
    const barcode = (iBarcode >= 0 ? row[iBarcode] : "") || "";
    const modelCode = (iModel >= 0 ? row[iModel] : "") || "";
    if (!productName && !barcode && !modelCode) continue;
    out.push({
      barcode: barcode.trim(),
      modelCode: modelCode.trim(),
      productName: productName.trim() || barcode || modelCode,
      totalViews: iTotal >= 0 ? num(row[iTotal]) : null,
      sellerViews: iSeller >= 0 ? num(row[iSeller]) : null,
      grossFavorites: iGFav >= 0 ? num(row[iGFav]) : null,
      activeFavorites: iAFav >= 0 ? num(row[iAFav]) : null,
      addToCart: iCart >= 0 ? num(row[iCart]) : null,
      grossOrders: iOrders >= 0 ? num(row[iOrders]) : null,
      conversionPct: iConv >= 0 ? num(row[iConv]) : null,
      grossUnits: iUnits >= 0 ? num(row[iUnits]) : null,
      grossRevenueTry: iRev >= 0 ? num(row[iRev]) : null,
    });
  }
  return out;
}

export function parseFunnelCsv(text: string): FunnelProductRow[] {
  return parseFunnelTable(parseDelimited(text));
}

export function buildFunnelInsights(products: FunnelProductRow[]): FunnelInsight[] {
  const insights: FunnelInsight[] = [];
  for (const p of products) {
    const views = p.sellerViews ?? p.totalViews ?? 0;
    const cart = p.addToCart ?? 0;
    const orders = p.grossOrders ?? 0;
    const fav = Math.max(p.activeFavorites ?? 0, p.grossFavorites ?? 0);
    const key = p.barcode || p.modelCode || p.productName;

    if (views >= 80 && cart / Math.max(views, 1) < 0.02) {
      insights.push({
        barcode: key,
        productName: p.productName,
        kind: "view_no_cart",
        title: "Görülüyor, sepete girmiyor",
        detail: `${views} görüntülenme · ${cart} sepet — fiyat/görsel/başlık.`,
      });
    } else if (cart >= 8 && orders / Math.max(cart, 1) < 0.15) {
      insights.push({
        barcode: key,
        productName: p.productName,
        kind: "cart_no_order",
        title: "Sepette kayıp",
        detail: `${cart} sepet · ${orders} sipariş — kargo/termin/ödeme sürtünmesi.`,
      });
    } else if (fav >= 40 && orders <= 1) {
      insights.push({
        barcode: key,
        productName: p.productName,
        kind: "fav_no_sale",
        title: "Favori yüksek, satış yok",
        detail: `${fav} favori · ${orders} sipariş — 200₺ altı kampanya veya vaat.`,
      });
    } else if ((p.conversionPct ?? 0) >= 3 && orders >= 2) {
      insights.push({
        barcode: key,
        productName: p.productName,
        kind: "high_convert",
        title: "Dönüşüm güçlü",
        detail: `%${p.conversionPct} dönüşüm — reklamı buraya kaydır.`,
      });
    } else if (views > 0 && views < 25 && orders === 0) {
      insights.push({
        barcode: key,
        productName: p.productName,
        kind: "low_view",
        title: "Görüntülenme çok düşük",
        detail: `${views} görüntülenme — SEO/vitrin/reklam.`,
      });
    }
  }

  const rank: Record<FunnelInsight["kind"], number> = {
    cart_no_order: 0,
    view_no_cart: 1,
    fav_no_sale: 2,
    low_view: 3,
    high_convert: 4,
  };
  return insights.sort((a, b) => rank[a.kind] - rank[b.kind]).slice(0, 16);
}

export function buildFunnelSnapshot(
  products: FunnelProductRow[],
  importedAt: string | null,
): FunnelSnapshot {
  if (!products.length) {
    return {
      source: "none",
      importedAt: null,
      productCount: 0,
      totals: {
        totalViews: 0,
        sellerViews: 0,
        addToCart: 0,
        grossOrders: 0,
        avgConversionPct: null,
      },
      products: [],
      insights: [],
    };
  }
  const totalViews = products.reduce((s, p) => s + (p.totalViews ?? 0), 0);
  const sellerViews = products.reduce((s, p) => s + (p.sellerViews ?? 0), 0);
  const addToCart = products.reduce((s, p) => s + (p.addToCart ?? 0), 0);
  const grossOrders = products.reduce((s, p) => s + (p.grossOrders ?? 0), 0);
  const convs = products.map((p) => p.conversionPct).filter((v): v is number => v != null);
  return {
    source: "panel-excel",
    importedAt,
    productCount: products.length,
    totals: {
      totalViews,
      sellerViews,
      addToCart,
      grossOrders,
      avgConversionPct:
        convs.length > 0
          ? Math.round((convs.reduce((a, b) => a + b, 0) / convs.length) * 100) / 100
          : null,
    },
    products: products.slice(0, 80),
    insights: buildFunnelInsights(products),
  };
}

export const EMPTY_FUNNEL = buildFunnelSnapshot([], null);
