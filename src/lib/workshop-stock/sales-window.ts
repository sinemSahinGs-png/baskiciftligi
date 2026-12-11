import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  aggregateSalesByVariant,
  emptySalesWindow,
  type SalesLineInput,
  type SalesWindowResult,
} from "@/domain/workshop-stock/sales";
import { parseTrendyolShipmentJson } from "@/domain/shipping-labels/tracking";
import { mapAllShipmentPackagesPayload } from "@/domain/shipping-labels/map-packages";
import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

const cacheFile = () =>
  path.join(/* turbopackIgnore: true */ process.cwd(), ".octo-data", "trendyol-sales-30d.json");

const SALES_STATUSES = ["Shipped", "Delivered", "Invoiced", "Picking"] as const;
const PAGE_SIZE = 200;
const MAX_PAGES = 8;
const CACHE_TTL_MS = 30 * 60_000;

type CacheFile = {
  updatedAt: string;
  byVariant: Record<string, number>;
  fromIso: string;
  toIso: string;
  packageCount: number;
};

function authHeaders(agentName: string): HeadersInit {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const token = Buffer.from(
    `${serverEnv.TRENDYOL_API_KEY}:${serverEnv.TRENDYOL_API_SECRET}`,
    "utf8",
  ).toString("base64");
  return {
    Authorization: `Basic ${token}`,
    "User-Agent": `${sellerId} - ${agentName}`,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    Accept: "application/json",
  };
}

async function readCache(): Promise<CacheFile | null> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ cacheFile(), "utf8");
    return JSON.parse(raw) as CacheFile;
  } catch {
    return null;
  }
}

async function writeCache(payload: CacheFile) {
  await mkdir(/* turbopackIgnore: true */ path.dirname(cacheFile()), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ cacheFile(), JSON.stringify(payload, null, 2), "utf8");
}

async function fetchStatusPackages(status: string, startDate: number, endDate: number) {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const agent = (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim() || "SelfIntegration";
  const packages: SalesLineInput[] = [];
  const seen = new Set<string>();

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url =
      `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
      `?status=${encodeURIComponent(status)}` +
      `&startDate=${startDate}&endDate=${endDate}` +
      `&orderByField=CreatedDate&orderByDirection=DESC&size=${PAGE_SIZE}&page=${page}`;
    const response = await fetch(url, { headers: authHeaders(agent), cache: "no-store" });
    if (response.status === 429) throw new Error("rate-limited");
    if (!response.ok) break;
    const body = await response.text();
    const payload = parseTrendyolShipmentJson(body || "{}");
    const mapped = mapAllShipmentPackagesPayload(payload);
    for (const pkg of mapped) {
      if (seen.has(pkg.packageId)) continue;
      seen.add(pkg.packageId);
      packages.push({
        packageId: pkg.packageId,
        orderNumber: pkg.orderNumber,
        orderDate: pkg.orderDate,
        trendyolStatus: pkg.trendyolStatus,
        items: pkg.items,
        lastDispatchAt: pkg.lastDispatchAt ?? null,
        totalPriceTry: pkg.totalPriceTry ?? null,
      });
    }
    const root =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as { totalPages?: unknown })
        : null;
    const totalPages = Number(root?.totalPages);
    if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
  }
  return packages;
}

/** Raw packages for muhasebe / period reconciliation (bypasses 30g variant aggregate cache). */
export async function loadSalesPackagesForWindow(
  fromMs: number,
  toMs: number,
): Promise<{ packages: SalesLineInput[]; source: string; note: string }> {
  if (!isTrendyolConfigured()) {
    return {
      packages: [],
      source: "none",
      note: "Trendyol bağlı değil.",
    };
  }
  try {
    const bags = await Promise.all(
      SALES_STATUSES.map((status) =>
        fetchStatusPackages(status, fromMs, toMs).catch(() => [] as SalesLineInput[]),
      ),
    );
    const merged: SalesLineInput[] = [];
    const seen = new Set<string>();
    for (const bag of bags) {
      for (const pkg of bag) {
        if (seen.has(pkg.packageId)) continue;
        seen.add(pkg.packageId);
        merged.push(pkg);
      }
    }
    return {
      packages: merged,
      source: "trendyol-v2-orders",
      note: `${merged.length} paket · status: ${SALES_STATUSES.join(", ")}`,
    };
  } catch (error) {
    return {
      packages: [],
      source: "error",
      note: error instanceof Error ? error.message : "Satış paketleri alınamadı.",
    };
  }
}

export async function loadSalesWindow(nowMs = Date.now()): Promise<SalesWindowResult> {
  const cached = await readCache();
  if (cached) {
    const age = nowMs - Date.parse(cached.updatedAt);
    if (Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS) {
      return {
        byVariant: cached.byVariant,
        meta: {
          available: true,
          fromIso: cached.fromIso,
          toIso: cached.toIso,
          label: "Son 30 gün · Europe/Istanbul",
          source: "cache",
          note: `Önbellek · ${cached.packageCount} paket`,
        },
      };
    }
  }

  if (!isTrendyolConfigured()) {
    if (cached) {
      return {
        byVariant: cached.byVariant,
        meta: {
          available: true,
          fromIso: cached.fromIso,
          toIso: cached.toIso,
          label: "Son 30 gün · Europe/Istanbul",
          source: "cache",
          note: "Trendyol bağlı değil; son önbellek kullanıldı.",
        },
      };
    }
    return emptySalesWindow();
  }

  try {
    const endDate = nowMs;
    const startDate = nowMs - 30 * 86_400_000;
    const bags = await Promise.all(
      SALES_STATUSES.map((status) => fetchStatusPackages(status, startDate, endDate).catch(() => [])),
    );
    const merged: SalesLineInput[] = [];
    const seen = new Set<string>();
    for (const bag of bags) {
      for (const pkg of bag) {
        if (seen.has(pkg.packageId)) continue;
        seen.add(pkg.packageId);
        merged.push(pkg);
      }
    }
    if (merged.length === 0 && cached) {
      return {
        byVariant: cached.byVariant,
        meta: {
          available: true,
          fromIso: cached.fromIso,
          toIso: cached.toIso,
          label: "Son 30 gün · Europe/Istanbul",
          source: "cache",
          note: "Canlı satış çekilemedi; son önbellek kullanıldı.",
        },
      };
    }
    const result = aggregateSalesByVariant(merged, nowMs, 30);
    await writeCache({
      updatedAt: new Date(nowMs).toISOString(),
      byVariant: result.byVariant,
      fromIso: result.meta.fromIso ?? new Date(startDate).toISOString(),
      toIso: result.meta.toIso ?? new Date(endDate).toISOString(),
      packageCount: merged.length,
    });
    return {
      ...result,
      meta: {
        ...result.meta,
        note: `${merged.length} paket tarandı`,
      },
    };
  } catch {
    if (cached) {
      return {
        byVariant: cached.byVariant,
        meta: {
          available: true,
          fromIso: cached.fromIso,
          toIso: cached.toIso,
          label: "Son 30 gün · Europe/Istanbul",
          source: "cache",
          note: "Satış API hatası; son önbellek kullanıldı.",
        },
      };
    }
    return emptySalesWindow();
  }
}
