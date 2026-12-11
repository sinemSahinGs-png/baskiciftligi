import { NextResponse } from "next/server";

import {
  buildRaporSnapshot,
  resolveRaporWindow,
  type RaporCatalogHint,
  type RaporPeriodKind,
} from "@/domain/trendyol/rapor";
import {
  buildBuyboxSnapshot,
  EMPTY_BUYBOX,
  type BuyboxStateRow,
} from "@/domain/trendyol/rapor-buybox";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  readBuyboxPrevious,
  writeBuyboxCache,
} from "@/lib/trendyol/buybox-cache";
import { readFunnelCache } from "@/lib/trendyol/funnel-cache";
import { loadSalesPackagesForWindow } from "@/lib/workshop-stock/sales-window";
import { fetchBuyboxInformation } from "@/providers/trendyol/buybox";
import {
  fetchTrendyolApprovedProducts,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import { trendyolImageUrl, type TrendyolRawProduct } from "@/providers/trendyol/map";
import { fetchProductPageSignalHints } from "@/providers/trendyol/product-signals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function parsePeriod(search: URLSearchParams): RaporPeriodKind {
  const kind = search.get("period") ?? "last_7";
  if (kind === "today" || kind === "last_7" || kind === "last_30" || kind === "this_month") {
    return kind;
  }
  return "last_7";
}

function variantSaleTry(variant: TrendyolRawProduct, raw: TrendyolRawProduct): number | null {
  const sale = Number(
    variant.price?.salePrice ??
      variant.salePrice ??
      raw.price?.salePrice ??
      raw.salePrice ??
      0,
  );
  return Number.isFinite(sale) && sale > 0 ? sale : null;
}

function variantListTry(variant: TrendyolRawProduct, raw: TrendyolRawProduct): number | null {
  const list = Number(
    variant.price?.listPrice ??
      variant.listPrice ??
      raw.price?.listPrice ??
      raw.listPrice ??
      0,
  );
  return Number.isFinite(list) && list > 0 ? list : null;
}

function catalogHintsFromProducts(products: TrendyolRawProduct[]): RaporCatalogHint[] {
  const out: RaporCatalogHint[] = [];
  const seen = new Set<string>();
  for (const raw of products) {
    const variants = Array.isArray(raw.variants) && raw.variants.length > 0 ? raw.variants : [raw];
    for (const variant of variants) {
      const barcode = String(
        (variant as { barcode?: string }).barcode ?? raw.barcode ?? "",
      ).trim();
      if (!barcode) continue;
      const key = barcode.toLocaleLowerCase("tr-TR");
      if (seen.has(key)) continue;
      seen.add(key);
      const images = Array.isArray(raw.images) ? raw.images : [];
      const first = images[0];
      const imageRaw =
        typeof first === "string"
          ? first
          : first && typeof first === "object"
            ? String((first as { url?: string }).url ?? "")
            : "";
      const qty =
        Number(
          (variant as { quantity?: number; stock?: { quantity?: number } }).quantity ??
            (variant as { stock?: { quantity?: number } }).stock?.quantity ??
            raw.quantity ??
            raw.stock?.quantity,
        ) || null;
      out.push({
        barcode,
        title: String(raw.title ?? "").trim() || undefined,
        imageUrl: imageRaw ? trendyolImageUrl(imageRaw) : undefined,
        quantity: qty != null && Number.isFinite(qty) ? qty : null,
        onSale:
          typeof (variant as { onSale?: boolean }).onSale === "boolean"
            ? (variant as { onSale?: boolean }).onSale!
            : typeof raw.onSale === "boolean"
              ? raw.onSale
              : null,
        productUrl: String(
          (variant as { productUrl?: string }).productUrl ?? raw.productUrl ?? "",
        ).trim(),
        saleTry: variantSaleTry(variant as TrendyolRawProduct, raw),
        listTry: variantListTry(variant as TrendyolRawProduct, raw),
        contentId: String(raw.contentId ?? "").trim() || undefined,
      });
    }
  }
  return out;
}

async function loadCatalogHints(): Promise<RaporCatalogHint[]> {
  if (!isTrendyolConfigured()) return [];
  try {
    const first = await fetchTrendyolApprovedProducts({ page: 0, size: 50 });
    const products = [...first.products];
    const pages = Math.min(3, Math.max(1, first.totalPages || 1));
    for (let page = 1; page < pages; page += 1) {
      const next = await fetchTrendyolApprovedProducts({ page, size: 50 });
      products.push(...next.products);
    }
    return catalogHintsFromProducts(products);
  } catch {
    return [];
  }
}

async function loadBuyboxSnapshot(catalog: RaporCatalogHint[]) {
  if (!isTrendyolConfigured() || catalog.length === 0) return EMPTY_BUYBOX;
  try {
    const prioritized = [...catalog].sort((a, b) => {
      const aOn = a.onSale === false ? 0 : 1;
      const bOn = b.onSale === false ? 0 : 1;
      return bOn - aOn;
    });
    const barcodes = prioritized
      .map((item) => item.barcode.trim())
      .filter(Boolean)
      .slice(0, 80);
    if (!barcodes.length) return EMPTY_BUYBOX;

    const [buyboxRows, previous] = await Promise.all([
      fetchBuyboxInformation(barcodes),
      readBuyboxPrevious(),
    ]);
    const byBarcode = new Map(
      buyboxRows.map((row) => [row.barcode.toLocaleLowerCase("tr-TR"), row]),
    );
    const nameByBarcode = new Map(
      catalog.map((item) => [
        item.barcode.toLocaleLowerCase("tr-TR"),
        item.title || item.barcode,
      ]),
    );
    const saleByBarcode = new Map(
      catalog.map((item) => [
        item.barcode.toLocaleLowerCase("tr-TR"),
        item.saleTry ?? null,
      ]),
    );

    const current: BuyboxStateRow[] = barcodes
      .map((barcode) => {
        const key = barcode.toLocaleLowerCase("tr-TR");
        const row = byBarcode.get(key);
        if (!row) return null;
        return {
          barcode,
          productName: nameByBarcode.get(key) || barcode,
          saleTry: saleByBarcode.get(key) ?? null,
          buyboxOrder: row.buyboxOrder,
          buyboxPrice: row.buyboxPrice,
          hasMultipleSeller: row.hasMultipleSeller,
          secondBuyboxPrice: row.secondBuyboxPrice,
        } satisfies BuyboxStateRow;
      })
      .filter((row): row is BuyboxStateRow => row != null);

    const snapshot = buildBuyboxSnapshot({ current, previous });
    await writeBuyboxCache(current);
    return snapshot;
  } catch {
    return {
      ...EMPTY_BUYBOX,
      note: "Buybox kontrolü başarısız — sonraki yenilemede tekrar dene.",
    };
  }
}

export async function GET(request: Request) {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  const periodKind = parsePeriod(new URL(request.url).searchParams);
  const nowMs = Date.now();
  const window = resolveRaporWindow({ kind: periodKind }, nowMs);
  const span = window.toMs - window.fromMs + 1;
  const priorFrom = window.fromMs - span;
  const priorTo = window.fromMs - 1;

  const [current, prior, catalog, signalPack, funnel] = await Promise.all([
    loadSalesPackagesForWindow(window.fromMs, window.toMs),
    loadSalesPackagesForWindow(priorFrom, priorTo),
    loadCatalogHints(),
    fetchProductPageSignalHints({ productLimit: 16 }).catch(() => ({
      signals: [],
      scraped: 0,
      attempted: 0,
    })),
    readFunnelCache(),
  ]);

  const buybox = await loadBuyboxSnapshot(catalog);

  const snapshot = buildRaporSnapshot({
    packages: current.packages,
    priorPackages: prior.packages,
    catalog,
    signals: signalPack.signals,
    funnel,
    buybox,
    period: { kind: periodKind },
    nowMs,
    source: current.source,
    note: `${current.note} · Katalog ${catalog.length} · buybox ${buybox.checkedCount} · scrape ${signalPack.scraped}/${signalPack.attempted} · panel huni ${funnel.source === "panel-excel" ? funnel.productCount + " SKU" : "yok"}.`,
  });

  return NextResponse.json(snapshot);
}
