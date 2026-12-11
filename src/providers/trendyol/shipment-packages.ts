import "server-only";

import {
  mapAllShipmentPackagesPayload,
  mapShipmentPackagesPayload,
} from "@/domain/shipping-labels/map-packages";
import { parseTrendyolShipmentJson } from "@/domain/shipping-labels/tracking";
import {
  NEW_STAGE_STATUS,
  PROCESSING_STAGE_STATUS,
  type ExpressPackage,
} from "@/domain/shipping-labels/types";
import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";
import { nextRateLimitWaitMs, shouldServeStale } from "@/providers/trendyol/rate-limit";

const APIGW = "https://apigw.trendyol.com";
const PAGE_SIZE = 200;
const MAX_PAGES = 50;

export class TrendyolShipmentError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus: number) {
    super(message);
    this.name = "TrendyolShipmentError";
    this.httpStatus = httpStatus;
  }
}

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

export type TrendyolExpressFetch = {
  packages: ExpressPackage[];
  allPicking: ExpressPackage[];
  watchPackages: ExpressPackage[];
  httpStatus: number;
  rawOrderCount: number;
  processingCount: number;
  fresh: boolean;
  rateLimited: boolean;
  retryAfterMs: number | null;
};

function userAgents(): string[] {
  const integrator = (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim();
  return [integrator, "SelfIntegration", "Self Integration"].filter(
    (name, index, all) => name.length > 0 && all.indexOf(name) === index,
  );
}

let inflight: Promise<TrendyolExpressFetch> | null = null;
let lastSuccess: TrendyolExpressFetch | null = null;
let backoffUntilMs = 0;
let consecutive429 = 0;
let lastFetchWasFresh = false;

export function trendyolPackagesAreFresh(): boolean {
  return lastFetchWasFresh && Date.now() >= backoffUntilMs;
}

function staleCopy(rateLimited: boolean, retryAfterMs: number | null): TrendyolExpressFetch {
  if (!lastSuccess) {
    throw new TrendyolShipmentError("Trendyol sipariş API 429. Önceki liste yok.", 429);
  }
  return {
    ...lastSuccess,
    fresh: false,
    rateLimited,
    retryAfterMs,
    httpStatus: 429,
  };
}

/** Official getShipmentPackages by status. No 7-day window. Read-only. */
export async function fetchTrendyolExpressPackages(): Promise<TrendyolExpressFetch> {
  if (!isTrendyolConfigured()) {
    throw new TrendyolShipmentError("Trendyol API bilgileri tanımlı değil.", 0);
  }
  const now = Date.now();
  if (shouldServeStale(now, backoffUntilMs, Boolean(lastSuccess))) {
    lastFetchWasFresh = false;
    return staleCopy(true, Math.max(0, backoffUntilMs - now));
  }
  if (inflight) return inflight;
  inflight = fetchTrendyolExpressPackagesUncached()
    .then((result) => {
      consecutive429 = 0;
      lastFetchWasFresh = true;
      lastSuccess = { ...result, fresh: true, rateLimited: false, retryAfterMs: null };
      return lastSuccess;
    })
    .catch((error: unknown) => {
      lastFetchWasFresh = false;
      const http = error instanceof TrendyolShipmentError ? error.httpStatus : 0;
      if (http === 429) {
        consecutive429 += 1;
        if (lastSuccess) {
          return staleCopy(true, Math.max(0, backoffUntilMs - Date.now()));
        }
      }
      throw error;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

async function fetchTrendyolExpressPackagesUncached(): Promise<TrendyolExpressFetch> {

  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const agents = userAgents();

  const ordersUrl = (status: string, page: number) =>
    `${APIGW}/integration/order/sellers/${sellerId}/v2/orders` +
    `?status=${encodeURIComponent(status)}` +
    `&orderByField=CreatedDate&orderByDirection=DESC&size=${PAGE_SIZE}&page=${page}`;

  async function getPage(
    status: string,
    page: number,
  ): Promise<{ status: number; payload: unknown }> {
    let response: Response | null = null;
    let body = "";
    for (const agent of agents) {
      response = await fetch(ordersUrl(status, page), {
        headers: authHeaders(agent),
        cache: "no-store",
        method: "GET",
      });
      body = await response.text();
      if (response.ok) break;
      if (response.status === 429) {
        const wait = nextRateLimitWaitMs(
          consecutive429 + 1,
          response.headers.get("retry-after"),
        );
        backoffUntilMs = Date.now() + wait;
        throw new TrendyolShipmentError(
          `Trendyol sipariş API 429. ${Math.ceil(wait / 1000)} sn sonra tekrar.`,
          429,
        );
      }
      if (response.status !== 401 && response.status !== 403) break;
    }
    if (!response || !response.ok) {
      const status = response?.status ?? 0;
      const authHint =
        status === 401 || status === 403
          ? " Vercel Production’da TRENDYOL_SELLER_ID / API_KEY / API_SECRET’ı Trendyol satıcı paneli Entegrasyon bilgileriyle güncelleyip Redeploy edin."
          : "";
      throw new TrendyolShipmentError(
        `Trendyol sipariş API ${status}.${authHint} Demo pakete geçilmedi.`,
        status,
      );
    }
    try {
      return {
        status: response.status,
        payload: parseTrendyolShipmentJson(body || "{}"),
      };
    } catch {
      throw new TrendyolShipmentError(
        `Trendyol sipariş API yanıtı okunamadı (${response.status}). Demo pakete geçilmedi.`,
        response.status,
      );
    }
  }

  async function fetchStatus(
    status: string,
    expressOnly: boolean,
  ): Promise<{
    httpStatus: number;
    packages: ExpressPackage[];
    totalElements: number;
  }> {
    const first = await getPage(status, 0);
    const root =
      first.payload && typeof first.payload === "object" && !Array.isArray(first.payload)
        ? (first.payload as {
            content?: unknown;
            totalElements?: unknown;
            totalPages?: unknown;
          })
        : null;
    const totalPagesRaw = Number(root?.totalPages);
    const totalPages =
      Number.isFinite(totalPagesRaw) && totalPagesRaw > 0
        ? Math.min(Math.floor(totalPagesRaw), MAX_PAGES)
        : 1;
    const payloads: unknown[] = [first.payload];
    for (let page = 1; page < totalPages; page += 1) {
      const next = await getPage(status, page);
      payloads.push(next.payload);
    }
    const packages: ExpressPackage[] = [];
    const seen = new Set<string>();
    const mapper = expressOnly ? mapShipmentPackagesPayload : mapAllShipmentPackagesPayload;
    for (const payload of payloads) {
      for (const pkg of mapper(payload)) {
        if (seen.has(pkg.packageId)) continue;
        seen.add(pkg.packageId);
        packages.push(pkg);
      }
    }
    const totalElements = Number(root?.totalElements);
    return {
      httpStatus: first.status,
      packages,
      totalElements: Number.isFinite(totalElements) ? totalElements : packages.length,
    };
  }

  // Picking + Created: all carriers (Yurtiçi, Aras, Express…).
  // B1 prints cargoTrackingNumber as Code128 for any provider with a valid tracking no.
  const pickingAll = await fetchStatus(PROCESSING_STAGE_STATUS, false);
  const created = await fetchStatus(NEW_STAGE_STATUS, false);
  return {
    packages: pickingAll.packages,
    allPicking: pickingAll.packages,
    watchPackages: created.packages,
    httpStatus: pickingAll.httpStatus,
    rawOrderCount: pickingAll.totalElements,
    processingCount: pickingAll.packages.length,
    fresh: true,
    rateLimited: false,
    retryAfterMs: null,
  };
}
