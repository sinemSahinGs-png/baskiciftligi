import "server-only";

import { spawnSync } from "node:child_process";
import { platform } from "node:os";

import { slugifyTurkish } from "@/lib/catalog/slug";
import { serverEnv } from "@/lib/env.server";
import type {
  TrendyolProductReviewsSnapshot,
  TrendyolProductStarReview,
} from "@/domain/trendyol/product-review-types";
import {
  fetchTrendyolApprovedProducts,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import {
  trendyolImageUrl,
  type TrendyolRawProduct,
} from "@/providers/trendyol/map";

type JsonLdReview = {
  "@type"?: string;
  author?: { name?: string } | string;
  datePublished?: string;
  reviewBody?: string;
  reviewRating?: { ratingValue?: number | string };
};

type JsonLdProduct = {
  "@type"?: string;
  name?: string;
  "@id"?: string;
  productGroupID?: string | number;
  sku?: string | number;
  image?: { contentUrl?: string[] | string } | string;
  aggregateRating?: {
    ratingValue?: number | string;
    reviewCount?: number | string;
    ratingCount?: number | string;
  };
  review?: JsonLdReview | JsonLdReview[];
};

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function merchantId() {
  return serverEnv.TRENDYOL_SELLER_ID ?? "";
}

function firstImage(raw: TrendyolRawProduct): string | undefined {
  const images = raw.images ?? [];
  for (const item of images) {
    const url = typeof item === "string" ? item : item?.url;
    if (url?.trim()) return trendyolImageUrl(url);
  }
  return undefined;
}

function productPageUrl(raw: TrendyolRawProduct, contentId: string): string {
  const fromApi = (raw.productUrl || raw.variants?.[0]?.productUrl || "").trim();
  if (fromApi.startsWith("http")) {
    try {
      const u = new URL(fromApi);
      if (!u.searchParams.has("merchantId") && merchantId()) {
        u.searchParams.set("merchantId", merchantId());
      }
      return u.toString();
    } catch {
      // fall through
    }
  }
  // contentId ile kısa URL — Trendyol yönlendirir; yanlış slug yüzünden boş puan gelmesin.
  const slug = slugifyTurkish(raw.title || "urun") || "urun";
  const brand =
    slugifyTurkish(
      typeof raw.brand === "string" ? raw.brand : raw.brand?.name || "marka",
    ) || "marka";
  const base = `https://www.trendyol.com/${brand}/${slug}-p-${contentId}`;
  return merchantId() ? `${base}?merchantId=${merchantId()}` : base;
}

function parseJsonLdBlocks(html: string): JsonLdProduct[] {
  const out: JsonLdProduct[] = [];
  for (const match of html.matchAll(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed = JSON.parse(match[1] || "{}") as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") out.push(item as JsonLdProduct);
        }
      } else if (parsed && typeof parsed === "object") {
        out.push(parsed as JsonLdProduct);
      }
    } catch {
      // ignore malformed blocks
    }
  }
  return out;
}

function authorName(review: JsonLdReview): string {
  if (typeof review.author === "string") return review.author.trim() || "Müşteri";
  return review.author?.name?.trim() || "Müşteri";
}

function toMs(datePublished: string): number {
  const ms = Date.parse(datePublished);
  return Number.isFinite(ms) ? ms : 0;
}

function parseRatingScore(html: string): {
  averageRating: number;
  commentCount: number;
  totalCount: number;
} | null {
  const match = html.match(
    /"ratingScore"\s*:\s*\{\s*"averageRating"\s*:\s*([0-9.]+)\s*,\s*"commentCount"\s*:\s*(\d+)\s*,\s*"totalCount"\s*:\s*(\d+)\s*\}/,
  );
  if (!match) return null;
  const averageRating = Number(match[1]);
  const commentCount = Number(match[2]);
  const totalCount = Number(match[3]);
  if (![averageRating, commentCount, totalCount].every(Number.isFinite)) return null;
  return { averageRating, commentCount, totalCount };
}

function extractReviewsFromHtml(options: {
  html: string;
  contentId: string;
  fallbackName: string;
  fallbackUrl: string;
  fallbackImage?: string;
}): TrendyolProductStarReview[] {
  const blocks = parseJsonLdBlocks(options.html);
  const product =
    blocks.find((b) => Array.isArray(b.review) || b.review) ||
    blocks.find((b) => b.aggregateRating) ||
    blocks.find((b) => b.name) ||
    null;

  const score = parseRatingScore(options.html);
  const aggregateFromLd = Number(product?.aggregateRating?.ratingValue);
  const ratingCountFromLd = Number(
    product?.aggregateRating?.ratingCount ?? product?.aggregateRating?.reviewCount,
  );
  const commentCountFromLd = Number(product?.aggregateRating?.reviewCount);

  const aggregateRating = Number.isFinite(score?.averageRating)
    ? score!.averageRating
    : Number.isFinite(aggregateFromLd)
      ? aggregateFromLd
      : undefined;
  const aggregateRatingCount = Number.isFinite(score?.totalCount)
    ? score!.totalCount
    : Number.isFinite(ratingCountFromLd)
      ? ratingCountFromLd
      : undefined;
  const aggregateCommentCount = Number.isFinite(score?.commentCount)
    ? score!.commentCount
    : Number.isFinite(commentCountFromLd)
      ? commentCountFromLd
      : undefined;

  const productName = product?.name?.trim() || options.fallbackName;
  const productUrl = product?.["@id"]?.trim() || options.fallbackUrl;
  let imageFromLd: string | undefined;
  if (typeof product?.image === "string") {
    imageFromLd = product.image;
  } else if (product?.image && typeof product.image === "object") {
    const contentUrl = product.image.contentUrl;
    if (Array.isArray(contentUrl)) imageFromLd = contentUrl[0];
    else if (typeof contentUrl === "string") imageFromLd = contentUrl;
  }
  const imageUrl = imageFromLd || options.fallbackImage;

  const rows: TrendyolProductStarReview[] = [];

  if (
    Number.isFinite(aggregateRating) &&
    Number.isFinite(aggregateRatingCount) &&
    (aggregateRatingCount as number) > 0
  ) {
    const rounded = Math.min(
      5,
      Math.max(1, Math.round(aggregateRating as number)),
    );
    rows.push({
      id: `summary:${options.contentId}`,
      kind: "summary",
      contentId: options.contentId,
      productName,
      productUrl,
      imageUrl,
      authorName: "Ürün puanı",
      body: "",
      rating: rounded,
      datePublished: "—",
      datePublishedMs: 0,
      aggregateRating,
      aggregateRatingCount,
      aggregateCommentCount,
    });
  }

  const reviews = Array.isArray(product?.review)
    ? product!.review
    : product?.review
      ? [product.review]
      : [];

  reviews.forEach((review, index) => {
    const body = (review.reviewBody || "").trim();
    const rating = Number(review.reviewRating?.ratingValue);
    const datePublished = (review.datePublished || "").trim();
    // Metinli yorum veya sadece puan (boş gövde) — ikisini de al.
    if (!Number.isFinite(rating)) return;
    if (!body && !datePublished) return;
    rows.push({
      id: `${options.contentId}:${datePublished}:${index}:${body.slice(0, 24) || "rate"}`,
      kind: "review",
      contentId: options.contentId,
      productName,
      productUrl,
      imageUrl,
      authorName: authorName(review),
      body,
      rating: Math.min(5, Math.max(1, Math.round(rating))),
      datePublished: datePublished || "—",
      datePublishedMs: toMs(datePublished),
      aggregateRating,
      aggregateRatingCount,
      aggregateCommentCount,
    });
  });

  return rows;
}

function curlBinary() {
  return platform() === "win32" ? "curl.exe" : "curl";
}

/** Cloudflare Node TLS parmak izini kesiyor; curl genelde geçer. */
function fetchProductHtmlViaCurl(url: string): string | null {
  try {
    const result = spawnSync(
      curlBinary(),
      [
        "-sS",
        "-L",
        "--max-time",
        "15",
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
    if (
      !html.includes("application/ld+json") &&
      !html.includes('"ratingScore"')
    ) {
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
    if (
      !html.includes("application/ld+json") &&
      !html.includes('"ratingScore"')
    ) {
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

function uniqueProductsByContentId(products: TrendyolRawProduct[]) {
  const map = new Map<string, TrendyolRawProduct>();
  for (const product of products) {
    const contentId = String(product.contentId ?? "").trim();
    if (!contentId || map.has(contentId)) continue;
    map.set(contentId, product);
  }
  return [...map.entries()].map(([contentId, product]) => ({ contentId, product }));
}

function productPriority(raw: TrendyolRawProduct): number {
  let score = 0;
  if (raw.onSale !== false) score += 20;
  const qty = Number(raw.quantity ?? raw.stock?.quantity ?? 0);
  if (qty > 0) score += 10;
  if ((raw.productUrl || raw.variants?.[0]?.productUrl || "").startsWith("http")) score += 5;
  // Daha yeni contentId’ler genelde daha büyük sayı
  const cid = Number(raw.contentId);
  if (Number.isFinite(cid)) score += Math.min(15, Math.floor(cid / 1e9));
  return score;
}

export async function fetchMerchantStarReviews(options?: {
  productLimit?: number;
}): Promise<TrendyolProductReviewsSnapshot> {
  if (!isTrendyolConfigured()) {
    throw new Error("Trendyol API bilgileri tanımlı değil.");
  }

  const productLimit = Math.min(48, Math.max(12, options?.productLimit ?? 36));
  const collected: TrendyolRawProduct[] = [];
  let page = 0;
  let totalPages = 1;

  while (collected.length < productLimit * 3 && page < totalPages && page < 8) {
    const batch = await fetchTrendyolApprovedProducts({ page, size: 50 });
    collected.push(...batch.products);
    totalPages = Math.max(1, batch.totalPages || 1);
    page += 1;
    if (batch.products.length === 0) break;
  }

  const unique = uniqueProductsByContentId(collected)
    .sort((a, b) => productPriority(b.product) - productPriority(a.product))
    .slice(0, productLimit);

  const perProduct = await mapPool(unique, 5, async ({ contentId, product }) => {
    const url = productPageUrl(product, contentId);
    const html = await fetchProductHtml(url);
    if (!html) return [] as TrendyolProductStarReview[];
    return extractReviewsFromHtml({
      html,
      contentId,
      fallbackName: product.title || `Ürün ${contentId}`,
      fallbackUrl: url,
      fallbackImage: firstImage(product),
    });
  });

  const flat = perProduct.flat();
  const summaries = flat
    .filter((row) => row.kind === "summary")
    .sort(
      (a, b) =>
        (b.aggregateRatingCount ?? 0) - (a.aggregateRatingCount ?? 0) ||
        (b.aggregateRating ?? 0) - (a.aggregateRating ?? 0) ||
        a.productName.localeCompare(b.productName, "tr"),
    );
  const reviews = flat
    .filter((row) => row.kind === "review")
    .sort(
      (a, b) =>
        b.datePublishedMs - a.datePublishedMs ||
        b.rating - a.rating ||
        a.productName.localeCompare(b.productName, "tr"),
    );

  // Liste: önce en yeni yorumlar, puan özetleri ayrı alanda (UI).
  const content = [...reviews, ...summaries];

  const weighted = summaries.reduce(
    (acc, row) => {
      const count = row.aggregateRatingCount ?? 0;
      const rating = row.aggregateRating ?? 0;
      if (count > 0 && rating > 0) {
        acc.sum += rating * count;
        acc.count += count;
      }
      return acc;
    },
    { sum: 0, count: 0 },
  );

  return {
    content,
    summaries,
    reviews,
    productCount: new Set(
      [...summaries, ...reviews].map((row) => row.contentId),
    ).size,
    scannedProducts: unique.length,
    ratingSummaryCount: summaries.length,
    reviewCount: reviews.length,
    storeAverageRating:
      weighted.count > 0
        ? Math.round((weighted.sum / weighted.count) * 100) / 100
        : null,
    storeRatingCount: weighted.count,
    fetchedAt: new Date().toISOString(),
    note:
      "Güncel puanlar ve en yeni yorumlar ürün sayfasından çekilir. En üstte en yeni değerlendirmeler listelenir.",
  };
}
