import "server-only";

import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

const APIGW = "https://apigw.trendyol.com";

export type SendInvoiceLinkInput = {
  shipmentPackageId: string;
  invoiceLink: string;
  invoiceNumber?: string | null;
  invoiceDateTimeMs?: number | null;
};

export type SendInvoiceLinkResult = {
  ok: boolean;
  httpStatus: number;
  alreadyPresent: boolean;
  error: string | null;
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
    "Content-Type": "application/json",
  };
}

/**
 * Official Trendyol sendInvoiceLink.
 * POST /integration/sellers/{sellerId}/seller-invoice-links
 * Success: 201. Already linked: 409 (treated as verified upload present).
 */
export async function sendTrendyolInvoiceLink(
  input: SendInvoiceLinkInput,
): Promise<SendInvoiceLinkResult> {
  if (!isTrendyolConfigured()) {
    return {
      ok: false,
      httpStatus: 0,
      alreadyPresent: false,
      error: "Trendyol API bilgileri tanımlı değil.",
    };
  }

  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const packageId = Number(input.shipmentPackageId);
  if (!Number.isFinite(packageId)) {
    return {
      ok: false,
      httpStatus: 0,
      alreadyPresent: false,
      error: "Geçersiz shipmentPackageId.",
    };
  }

  const body: Record<string, unknown> = {
    invoiceLink: input.invoiceLink,
    shipmentPackageId: packageId,
  };
  if (input.invoiceNumber) body.invoiceNumber = input.invoiceNumber;
  if (input.invoiceDateTimeMs && input.invoiceDateTimeMs > 0) {
    body.invoiceDateTime = Math.floor(input.invoiceDateTimeMs);
  }

  const agents = [
    (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim() || "SelfIntegration",
    "SelfIntegration",
    "Self Integration",
  ].filter((name, index, all) => name.length > 0 && all.indexOf(name) === index);

  const url = `${APIGW}/integration/sellers/${sellerId}/seller-invoice-links`;
  let lastStatus = 0;
  let lastBody = "";

  for (const agent of agents) {
    const response = await fetch(url, {
      method: "POST",
      headers: authHeaders(agent),
      body: JSON.stringify(body),
      cache: "no-store",
    });
    lastStatus = response.status;
    lastBody = await response.text();
    if (response.status === 201) {
      return { ok: true, httpStatus: 201, alreadyPresent: false, error: null };
    }
    if (response.status === 409) {
      return {
        ok: true,
        httpStatus: 409,
        alreadyPresent: true,
        error: null,
      };
    }
    if (response.status !== 401 && response.status !== 403) break;
  }

  return {
    ok: false,
    httpStatus: lastStatus,
    alreadyPresent: false,
    error: `Trendyol fatura yükleme ${lastStatus}: ${lastBody.slice(0, 240) || "yanıt yok"}`,
  };
}
