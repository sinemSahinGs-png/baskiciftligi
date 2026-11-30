import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  fetchTrendyolApprovedProducts,
  fetchTrendyolProductsByBarcode,
  isTrendyolConfigured,
} from "@/providers/trendyol/client";
import { trendyolProductImageHits } from "@/providers/trendyol/map";
import {
  isDummyCatalogKey,
  normalizeMatchKey,
  type LineImageHit,
} from "@/lib/shipping-labels/match-line-image";
import { deriveShortProductName } from "@/domain/shipping-labels/label-summary";

const cacheFile = () =>
  path.join(process.cwd(), ".octo-data", "trendyol-product-image-index.json");

type CacheFile = {
  updatedAt: string;
  byKey: Record<string, LineImageHit>;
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

function absorbHits(map: Map<string, LineImageHit>, hits: ReturnType<typeof trendyolProductImageHits>) {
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
  for (const barcode of missing.slice(0, 24)) {
    try {
      const products = await fetchTrendyolProductsByBarcode(barcode);
      absorbHits(map, products.flatMap(trendyolProductImageHits));
      changed = true;
      if (map.has(normalizeMatchKey(barcode))) continue;
    } catch {
      break;
    }
  }

  const stillMissing = missing.filter((key) => !map.has(normalizeMatchKey(key)));
  if (stillMissing.length > 0) {
    for (let page = 0; page < 6; page += 1) {
      try {
        const batch = await fetchTrendyolApprovedProducts({ page, size: 50 });
        absorbHits(map, batch.products.flatMap(trendyolProductImageHits));
        changed = true;
        if (stillMissing.every((key) => map.has(normalizeMatchKey(key)))) break;
        if (batch.products.length === 0) break;
      } catch {
        break;
      }
    }
  }

  if (changed) await writeCache(map);
  return map;
}
