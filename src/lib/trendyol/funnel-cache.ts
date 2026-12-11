import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  buildFunnelSnapshot,
  parseFunnelCsv,
  type FunnelProductRow,
  type FunnelSnapshot,
  EMPTY_FUNNEL,
} from "@/domain/trendyol/rapor-funnel";

const CACHE_DIR = path.join(process.cwd(), ".data");
const CACHE_FILE = path.join(CACHE_DIR, "trendyol-funnel-cache.json");

type CachePayload = {
  importedAt: string;
  products: FunnelProductRow[];
};

export async function readFunnelCache(): Promise<FunnelSnapshot> {
  try {
    const raw = await readFile(CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw) as CachePayload;
    if (!Array.isArray(parsed.products)) return EMPTY_FUNNEL;
    return buildFunnelSnapshot(parsed.products, parsed.importedAt ?? null);
  } catch {
    return EMPTY_FUNNEL;
  }
}

export async function writeFunnelCache(products: FunnelProductRow[]): Promise<FunnelSnapshot> {
  const importedAt = new Date().toISOString();
  await mkdir(CACHE_DIR, { recursive: true });
  const payload: CachePayload = { importedAt, products };
  await writeFile(CACHE_FILE, JSON.stringify(payload), "utf8");
  return buildFunnelSnapshot(products, importedAt);
}

export async function importFunnelCsvText(text: string): Promise<FunnelSnapshot> {
  const products = parseFunnelCsv(text);
  if (!products.length) {
    throw new Error(
      "Favori & Görüntülenme satırı okunamadı. Panelden Excel indirip CSV olarak yükle veya tabloyu yapıştır.",
    );
  }
  return writeFunnelCache(products);
}
