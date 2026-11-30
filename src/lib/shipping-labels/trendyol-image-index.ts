import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { deriveShortProductName } from "@/domain/shipping-labels/label-summary";
import {
  isDummyCatalogKey,
  normalizeMatchKey,
  type LineImageHit,
} from "@/lib/shipping-labels/match-line-image";
import {
  fetchTrendyolApprovedProducts,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import {
  trendyolImageUrl,
  type TrendyolRawProduct,
} from "@/providers/trendyol/map";

const cacheFile = () =>
  path.join(/* turbopackIgnore: true */ process.cwd(), ".octo-data", "trendyol-product-image-index.json");

type CacheFile = {
  updatedAt: string;
  byKey: Record<string, LineImageHit>;
};

type ProductImageHit = {
  barcode: string;
  sku: string;
  title: string;
  color: string;
  image: string;
};

let memory: Map<string, LineImageHit> | null = null;

async function readCache(): Promise<Map<string, LineImageHit>> {
  if (memory) return memory;
  try {
    const raw = await readFile(/* turbopackIgnore: true */ cacheFile(), "utf8");
    const parsed = JSON.parse(raw) as CacheFile;
    memory = new Map(
      Object.entries(parsed.byKey ?? {}).filter(([, hit]) => Boolean(hit?.image)),
    );
  } catch {
    memory = new Map();
  }
  return memory;
}

async function writeCache(map: Map<string, LineImageHit>) {
  memory = map;
  await mkdir(/* turbopackIgnore: true */ path.dirname(cacheFile()), {
    recursive: true,
  });
  const byKey: Record<string, LineImageHit> = {};
  for (const [key, hit] of map) byKey[key] = hit;
  await writeFile(
    /* turbopackIgnore: true */ cacheFile(),
    JSON.stringify({ updatedAt: new Date().toISOString(), byKey }, null, 2),
    "utf8",
  );
}

function firstImage(raw: TrendyolRawProduct): string {
  const bag = raw.images ?? [];
  for (const item of bag) {
    const url = typeof item === "string" ? item : item.url ?? "";
    const resolved = trendyolImageUrl(url);
    if (resolved.startsWith("https://")) return resolved;
  }
  return "";
}

function colorFrom(raw: TrendyolRawProduct): string {
  const attrs = raw.variants?.[0]?.attributes ?? [];
  const hit = attrs.find((item) => /renk|color/i.test(item.attributeName ?? ""));
  return hit?.attributeValue ?? "";
}

function trendyolProductImageHits(raw: TrendyolRawProduct): ProductImageHit[] {
  const image = firstImage(raw);
  const title = raw.title ?? "";
  const color = colorFrom(raw);
  const rows: ProductImageHit[] = [
    {
      barcode: raw.barcode ?? "",
      sku: raw.stockCode ?? "",
      title,
      color,
      image,
    },
  ];
  for (const variant of raw.variants ?? []) {
    rows.push({
      barcode: variant.barcode ?? "",
      sku: variant.stockCode ?? "",
      title,
      color:
        variant.attributes?.find((item) => /renk|color/i.test(item.attributeName ?? ""))
          ?.attributeValue ?? color,
      image,
    });
  }
  return rows;
}

function absorbHits(map: Map<string, LineImageHit>, hits: ProductImageHit[]) {
  for (const hit of hits) {
    if (!hit.image) continue;
    const record: LineImageHit = {
      image: hit.image,
      shortName: deriveShortProductName(hit.title),
      color: hit.color,
      source: "trendyol",
    };
    if (!isDummyCatalogKey(hit.barcode)) {
      const key = normalizeMatchKey(hit.barcode);
      if (!map.has(key)) map.set(key, record);
    }
    if (!isDummyCatalogKey(hit.sku)) {
      const key = normalizeMatchKey(hit.sku);
      if (!map.has(key)) map.set(key, record);
    }
  }
}

export async function loadTrendyolImageIndex(
  neededKeys: string[],
): Promise<Map<string, LineImageHit>> {
  const map = await readCache();
  if (!isTrendyolConfigured()) return map;

  const missing = neededKeys.filter((key) => !isDummyCatalogKey(key) && !map.has(normalizeMatchKey(key)));
  if (missing.length === 0) return map;

  let changed = false;
  for (let page = 0; page < 6; page += 1) {
    try {
      const batch = await fetchTrendyolApprovedProducts({ page, size: 50 });
      absorbHits(map, batch.products.flatMap(trendyolProductImageHits));
      changed = true;
      if (missing.every((key) => map.has(normalizeMatchKey(key)))) break;
      if (batch.products.length === 0) break;
    } catch {
      break;
    }
  }

  if (changed) await writeCache(map);
  return map;
}
