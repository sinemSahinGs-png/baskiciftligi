import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { BuyboxPrevRow, BuyboxStateRow } from "@/domain/trendyol/rapor-buybox";

const CACHE_DIR = path.join(process.cwd(), ".data");
const CACHE_FILE = path.join(CACHE_DIR, "trendyol-buybox-cache.json");

type CachePayload = {
  checkedAt: string;
  rows: Array<{
    barcode: string;
    buyboxOrder: number | null;
    productName?: string;
  }>;
};

export async function readBuyboxPrevious(): Promise<BuyboxPrevRow[]> {
  try {
    const raw = await readFile(CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw) as CachePayload;
    if (!Array.isArray(parsed.rows)) return [];
    return parsed.rows.map((row) => ({
      barcode: String(row.barcode ?? "").trim(),
      buyboxOrder:
        row.buyboxOrder != null && Number.isFinite(Number(row.buyboxOrder))
          ? Number(row.buyboxOrder)
          : null,
    }));
  } catch {
    return [];
  }
}

export async function writeBuyboxCache(rows: BuyboxStateRow[]): Promise<void> {
  const payload: CachePayload = {
    checkedAt: new Date().toISOString(),
    rows: rows.map((row) => ({
      barcode: row.barcode,
      buyboxOrder: row.buyboxOrder,
      productName: row.productName,
    })),
  };
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(CACHE_FILE, JSON.stringify(payload), "utf8");
}
