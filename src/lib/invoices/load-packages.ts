import "server-only";

import type { InvoicePackageInput } from "@/domain/invoices/queue";
import { mapAllShipmentPackagesPayload } from "@/domain/shipping-labels/map-packages";
import { parseTrendyolShipmentJson } from "@/domain/shipping-labels/tracking";
import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

const INVOICE_STATUSES = [
  "Created",
  "Picking",
  "Invoiced",
  "Shipped",
  "Delivered",
] as const;
const PAGE_SIZE = 200;
const MAX_PAGES = 6;
/** Look back ~45 days for open invoice work. */
const LOOKBACK_MS = 45 * 24 * 60 * 60 * 1000;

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

async function fetchStatusPackages(
  status: string,
  startDate: number,
  endDate: number,
): Promise<InvoicePackageInput[]> {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const agent =
    (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim() || "SelfIntegration";
  const out: InvoicePackageInput[] = [];
  const seen = new Set<string>();

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url =
      `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
      `?status=${encodeURIComponent(status)}` +
      `&startDate=${startDate}&endDate=${endDate}` +
      `&orderByField=CreatedDate&orderByDirection=DESC&size=${PAGE_SIZE}&page=${page}`;
    const response = await fetch(url, { headers: authHeaders(agent), cache: "no-store" });
    if (response.status === 429) throw new Error("Trendyol sipariş API 429.");
    if (!response.ok) break;
    const body = await response.text();
    const payload = parseTrendyolShipmentJson(body || "{}");
    const mapped = mapAllShipmentPackagesPayload(payload);
    for (const pkg of mapped) {
      if (seen.has(pkg.packageId)) continue;
      seen.add(pkg.packageId);
      out.push({
        packageId: pkg.packageId,
        orderNumber: pkg.orderNumber,
        buyerName: pkg.buyerName ?? "",
        orderDate: pkg.orderDate,
        trendyolStatus: pkg.trendyolStatus,
        invoiceStatus: pkg.invoiceStatus ?? null,
        invoiceLink: pkg.invoiceLink ?? null,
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
  return out;
}

export async function loadInvoicePackages(nowMs = Date.now()): Promise<{
  packages: InvoicePackageInput[];
  source: string;
  note: string;
}> {
  if (!isTrendyolConfigured()) {
    return {
      packages: [],
      source: "none",
      note: "Trendyol bağlı değil — fatura kuyruğu boş.",
    };
  }

  const startDate = nowMs - LOOKBACK_MS;
  try {
    const bags = await Promise.all(
      INVOICE_STATUSES.map((status) =>
        fetchStatusPackages(status, startDate, nowMs).catch(() => [] as InvoicePackageInput[]),
      ),
    );
    const merged: InvoicePackageInput[] = [];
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
      note: `${merged.length} paket · son 45 gün · ${INVOICE_STATUSES.join(", ")}`,
    };
  } catch (error) {
    return {
      packages: [],
      source: "error",
      note: error instanceof Error ? error.message : "Fatura paketleri alınamadı.",
    };
  }
}
