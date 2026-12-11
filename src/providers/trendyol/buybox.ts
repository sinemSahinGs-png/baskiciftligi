import "server-only";

import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

const APIGW = "https://apigw.trendyol.com";

export type TrendyolBuyboxRow = {
  barcode: string;
  buyboxOrder: number | null;
  buyboxPrice: number | null;
  hasMultipleSeller: boolean;
  secondBuyboxPrice: number | null;
  thirdBuyboxPrice: number | null;
};

function authHeaders(): HeadersInit {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const token = Buffer.from(
    `${serverEnv.TRENDYOL_API_KEY}:${serverEnv.TRENDYOL_API_SECRET}`,
    "utf8",
  ).toString("base64");
  return {
    Authorization: `Basic ${token}`,
    "User-Agent": `${sellerId} - SelfIntegration`,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function fetchBuyboxBatch(barcodes: string[]): Promise<TrendyolBuyboxRow[]> {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const url = `${APIGW}/integration/product/sellers/${sellerId}/products/buybox-information`;
  const response = await fetch(url, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ barcodes }),
    cache: "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Buybox API ${response.status}: ${text.slice(0, 220)}`);
  }
  let payload: { buyboxInfo?: Array<Record<string, unknown>> } = {};
  try {
    payload = text ? (JSON.parse(text) as typeof payload) : {};
  } catch {
    throw new Error("Buybox yanıtı okunamadı.");
  }
  const rows = Array.isArray(payload.buyboxInfo) ? payload.buyboxInfo : [];
  return rows.map((row) => {
    const order = Number(row.buyboxOrder);
    const price = Number(row.buyboxPrice);
    const second = Number(row.secondBuyboxPrice);
    const third = Number(row.thirdBuyboxPrice);
    return {
      barcode: String(row.barcode ?? "").trim(),
      buyboxOrder: Number.isFinite(order) && order > 0 ? order : null,
      buyboxPrice: Number.isFinite(price) && price > 0 ? price : null,
      hasMultipleSeller: Boolean(row.hasMultipleSeller),
      secondBuyboxPrice: Number.isFinite(second) && second > 0 ? second : null,
      thirdBuyboxPrice: Number.isFinite(third) && third > 0 ? third : null,
    };
  });
}

/** Max 10 barcode / request — official Product Buybox Check. */
export async function fetchBuyboxInformation(
  barcodes: string[],
): Promise<TrendyolBuyboxRow[]> {
  if (!isTrendyolConfigured()) {
    throw new Error("Trendyol API bilgileri tanımlı değil.");
  }
  const unique = [
    ...new Set(
      barcodes.map((b) => b.trim()).filter(Boolean),
    ),
  ].slice(0, 120);
  if (!unique.length) return [];

  const out: TrendyolBuyboxRow[] = [];
  for (const group of chunk(unique, 10)) {
    const batch = await fetchBuyboxBatch(group);
    out.push(...batch);
  }
  return out;
}
