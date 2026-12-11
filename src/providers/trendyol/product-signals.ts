import "server-only";

import { spawnSync } from "node:child_process";

import { slugifyTurkish } from "@/lib/catalog/slug";
import { serverEnv } from "@/lib/env.server";
import type { RaporSignalHint } from "@/domain/trendyol/rapor";
import { parseProductPageSignals } from "@/domain/trendyol/rapor-signals";
import {
  fetchTrendyolApprovedProducts,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import type { TrendyolRawProduct } from "@/providers/trendyol/map";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function merchantId() {
  return serverEnv.TRENDYOL_SELLER_ID ?? "";
}

function productPageUrl(raw: TrendyolRawProduct, contentId: string): string {
  const fromApi = (raw.productUrl || raw.variants?.[0]?.productUrl || "").trim();
  if (fromApi.startsWith("http")) {
    const u = new URL(fromApi);
    if (!u.searchParams.has("merchantId") && merchantId()) {
      u.searchParams.set("merchantId", merchantId());
    }
    return u.toString();
  }
  const slug = slugifyTurkish(raw.title || "urun") || "urun";
  const brand =
    slugifyTurkish(
      typeof raw.brand === "string" ? raw.brand : raw.brand?.name || "marka",
    ) || "marka";
  const base = `https://www.trendyol.com/${brand}/${slug}-p-${contentId}`;
  return merchantId() ? `${base}?merchantId=${merchantId()}` : base;
}

function fetchProductHtmlViaCurl(url: string): string | null {
  try {
    const result = spawnSync(
      "curl",
      [
        "-sL",
        "--max-time",
        "12",
        "-A",
        BROWSER_UA,
        "-H",
        "Accept: text/html,application/xhtml+xml",
        "-H",
        "Accept-Language: tr-TR,tr;q=0.9,en;q=0.8",
        "-H",
        "Referer: https://www.trendyol.com/",
        url,
      ],
      {
        encoding: "utf8",
        maxBuffer: 6_000_000,
        windowsHide: true,
      },
    );
    if (result.status !== 0) return null;
    const html = result.stdout || "";
    if (!html.includes('"ratingScore"') && !html.includes("favoriteCount")) {
      return null;
    }
    return html;
  } catch {
    return null;
  }
}

async function fetchProductHtml(url: string): Promise<string | null> {
  const viaCurl = fetchProductHtmlViaCurl(url);
  if (viaCurl) return viaCurl;
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        Referer: "https://www.trendyol.com/",
      },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const html = await response.text();
    if (!html.includes('"ratingScore"') && !html.includes("favoriteCount")) {
      return null;
    }
    return html;
  } catch {
    return null;
  }
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => run()),
  );
  return results;
}

type Target = {
  barcode: string;
  contentId: string;
  product: TrendyolRawProduct;
};

function collectTargets(products: TrendyolRawProduct[], limit: number): Target[] {
  const out: Target[] = [];
  const seen = new Set<string>();
  for (const raw of products) {
    const contentId = String(raw.contentId ?? "").trim();
    if (!contentId) continue;
    const variants = Array.isArray(raw.variants) && raw.variants.length > 0 ? raw.variants : [raw];
    for (const variant of variants) {
      const barcode = String(
        (variant as { barcode?: string }).barcode ?? raw.barcode ?? "",
      ).trim();
      if (!barcode) continue;
      const key = barcode.toLocaleLowerCase("tr-TR");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ barcode, contentId, product: raw });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Public product-page puan/favori — not official Favori&Görüntülenme panel. */
export async function fetchProductPageSignalHints(options?: {
  productLimit?: number;
}): Promise<{ signals: RaporSignalHint[]; scraped: number; attempted: number }> {
  if (!isTrendyolConfigured()) {
    return { signals: [], scraped: 0, attempted: 0 };
  }

  const productLimit = Math.min(24, Math.max(6, options?.productLimit ?? 16));
  const collected: TrendyolRawProduct[] = [];
  let page = 0;
  let totalPages = 1;
  while (collected.length < productLimit * 2 && page < totalPages && page < 4) {
    const batch = await fetchTrendyolApprovedProducts({ page, size: 50 });
    collected.push(...batch.products);
    totalPages = Math.max(1, batch.totalPages || 1);
    page += 1;
    if (batch.products.length === 0) break;
  }

  const targets = collectTargets(collected, productLimit);
  // Deduplicate scrapes by contentId — one page can feed multiple barcodes.
  const byContent = new Map<string, Target[]>();
  for (const t of targets) {
    const list = byContent.get(t.contentId) ?? [];
    list.push(t);
    byContent.set(t.contentId, list);
  }

  const contentIds = [...byContent.keys()];
  const htmlByContent = new Map<string, string | null>();
  await mapPool(contentIds, 3, async (contentId) => {
    const sample = byContent.get(contentId)?.[0];
    if (!sample) {
      htmlByContent.set(contentId, null);
      return null;
    }
    const url = productPageUrl(sample.product, contentId);
    const html = await fetchProductHtml(url);
    htmlByContent.set(contentId, html);
    return html;
  });

  const signals: RaporSignalHint[] = [];
  let scraped = 0;
  for (const [contentId, group] of byContent) {
    const html = htmlByContent.get(contentId) ?? null;
    if (!html) continue;
    scraped += 1;
    const parsed = parseProductPageSignals(html);
    const url = productPageUrl(group[0]!.product, contentId);
    for (const target of group) {
      signals.push({
        barcode: target.barcode,
        contentId,
        productUrl: url,
        rating: parsed.rating,
        ratingCount: parsed.ratingCount,
        commentCount: parsed.commentCount,
        favoriteCount: parsed.favoriteCount,
      });
    }
  }

  return { signals, scraped, attempted: contentIds.length };
}
