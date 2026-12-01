import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { deriveShortProductName } from "@/domain/shipping-labels/label-summary";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import {
  fetchTrendyolApprovedProducts,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import { trendyolImageUrl, type TrendyolRawProduct } from "@/providers/trendyol/map";

export type StockCatalogVariant = {
  variantKey: string;
  name: string;
  variantLabel: string;
  barcode: string;
  sku: string;
  imageUrl: string;
};

const imageIndexFile = () =>
  path.join(
    /* turbopackIgnore: true */ process.cwd(),
    ".octo-data",
    "trendyol-product-image-index.json",
  );

function attrValue(
  attrs: Array<{ attributeName?: string | null; attributeValue?: string | null }> | undefined,
  pattern: RegExp,
  fallback = "",
): string {
  const hit = attrs?.find((item) => pattern.test(item.attributeName ?? ""));
  return hit?.attributeValue?.trim() || fallback;
}

function colorFrom(raw: TrendyolRawProduct, fallback = ""): string {
  return attrValue(raw.variants?.[0]?.attributes, /renk|color/i, fallback);
}

function sizeFrom(
  attrs: Array<{ attributeName?: string | null; attributeValue?: string | null }> | undefined,
  fallback = "",
): string {
  return attrValue(attrs, /beden|boyut|size|ölçü|olcu/i, fallback);
}

function variantLabelFrom(color: string, size: string) {
  return [color, size].filter(Boolean).join(" · ");
}

function firstImage(raw: TrendyolRawProduct): string {
  for (const item of raw.images ?? []) {
    const url = typeof item === "string" ? item : item.url ?? "";
    const resolved = trendyolImageUrl(url);
    if (resolved.startsWith("https://")) return resolved;
  }
  return "";
}

function pushVariant(
  map: Map<string, StockCatalogVariant>,
  partial: StockCatalogVariant,
) {
  if (!partial.variantKey) return;
  const existing = map.get(partial.variantKey);
  if (!existing) {
    map.set(partial.variantKey, partial);
    return;
  }
  if (!existing.imageUrl && partial.imageUrl) existing.imageUrl = partial.imageUrl;
  if (!existing.name && partial.name) existing.name = partial.name;
  if (!existing.variantLabel && partial.variantLabel) existing.variantLabel = partial.variantLabel;
  if (!existing.barcode && partial.barcode) existing.barcode = partial.barcode;
  if (!existing.sku && partial.sku) existing.sku = partial.sku;
}

function fromProduct(raw: TrendyolRawProduct, map: Map<string, StockCatalogVariant>) {
  const title = raw.title?.trim() || "Ürün";
  const short = deriveShortProductName(title);
  const image = firstImage(raw);
  const color = colorFrom(raw);
  const roots = [
    {
      barcode: raw.barcode ?? "",
      sku: raw.stockCode ?? "",
      color,
      size: sizeFrom(raw.variants?.[0]?.attributes),
    },
    ...(raw.variants ?? []).map((variant) => ({
      barcode: variant.barcode ?? "",
      sku: variant.stockCode ?? "",
      color: attrValue(variant.attributes, /renk|color/i, color),
      size: sizeFrom(variant.attributes),
    })),
  ];
  for (const row of roots) {
    const label = variantLabelFrom(row.color, row.size);
    const key = variantIdentity({
      name: title,
      quantity: 1,
      sku: row.sku,
      barcode: row.barcode,
      color: row.color,
      variant: label || row.color,
      imageUrl: image,
      shortName: short,
      imageSource: "",
      imageMiss: "",
    });
    pushVariant(map, {
      variantKey: key,
      name: short || title,
      variantLabel: label,
      barcode: row.barcode,
      sku: row.sku,
      imageUrl: image,
    });
  }
}

async function loadImageIndexVariants(map: Map<string, StockCatalogVariant>) {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ imageIndexFile(), "utf8");
    const parsed = JSON.parse(raw) as {
      byKey?: Record<string, { image?: string; shortName?: string; color?: string }>;
    };
    for (const [key, hit] of Object.entries(parsed.byKey ?? {})) {
      if (!key || !hit?.image) continue;
      const looksBarcode = key.length >= 8 && /^[0-9a-z._-]+$/i.test(key);
      const variantKey = looksBarcode ? `bc:${key.toLocaleLowerCase("tr-TR")}` : `sku:${key.toLocaleLowerCase("tr-TR")}`;
      pushVariant(map, {
        variantKey,
        name: hit.shortName?.trim() || key,
        variantLabel: hit.color?.trim() || "",
        barcode: looksBarcode ? key : "",
        sku: looksBarcode ? "" : key,
        imageUrl: hit.image,
      });
    }
  } catch {
    // optional cache
  }
}

function fromPackages(packages: PrepCard[], map: Map<string, StockCatalogVariant>) {
  for (const pkg of packages) {
    for (const line of pkg.items) {
      pushVariant(map, {
        variantKey: variantIdentity(line),
        name: line.shortName || line.name,
        variantLabel: line.color || line.variant || "",
        barcode: line.barcode,
        sku: line.sku,
        imageUrl: line.imageUrl,
      });
    }
  }
}

let catalogMemory: { at: number; rows: StockCatalogVariant[] } | null = null;
const CATALOG_TTL_MS = 15 * 60_000;

export async function loadStockCatalogVariants(
  packages: PrepCard[],
): Promise<StockCatalogVariant[]> {
  const map = new Map<string, StockCatalogVariant>();
  if (catalogMemory && Date.now() - catalogMemory.at < CATALOG_TTL_MS) {
    for (const row of catalogMemory.rows) pushVariant(map, { ...row });
  } else {
    await loadImageIndexVariants(map);
    if (isTrendyolConfigured()) {
      for (let page = 0; page < 8; page += 1) {
        try {
          const batch = await fetchTrendyolApprovedProducts({ page, size: 50 });
          for (const product of batch.products) fromProduct(product, map);
          if (batch.products.length === 0) break;
          if (page + 1 >= Math.max(1, batch.totalPages)) break;
        } catch {
          break;
        }
      }
    }
    catalogMemory = { at: Date.now(), rows: [...map.values()] };
  }
  fromPackages(packages, map);

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}
