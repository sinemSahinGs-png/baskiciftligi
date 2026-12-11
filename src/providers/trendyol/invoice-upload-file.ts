import "server-only";

import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

const APIGW = "https://apigw.trendyol.com";

export type UploadInvoiceFileInput = {
  shipmentPackageId: string;
  pdfBytes: Uint8Array;
  fileName?: string;
};

export type UploadInvoiceFileResult = {
  ok: boolean;
  httpStatus: number;
  alreadyPresent: boolean;
  error: string | null;
  /** True when TY says invoice exists but we did not independently verify identity. */
  unverifiedAlreadyPresent: boolean;
};

function authHeaders(agentName: string, contentType?: string): HeadersInit {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const token = Buffer.from(
    `${serverEnv.TRENDYOL_API_KEY}:${serverEnv.TRENDYOL_API_SECRET}`,
    "utf8",
  ).toString("base64");
  const headers: Record<string, string> = {
    Authorization: `Basic ${token}`,
    "User-Agent": `${sellerId} - ${agentName}`,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    Accept: "application/json",
  };
  if (contentType) headers["Content-Type"] = contentType;
  return headers;
}

/**
 * Official Trendyol uploadInvoiceFile.
 * POST /integration/sellers/{sellerId}/seller-invoice-file
 * multipart: shipmentPackageId + invoiceFile (application/pdf)
 * Docs: https://developers.trendyol.com/reference/uploadinvoicefile
 *
 * 409 "already has invoice" is NOT treated as success unless caller reconciles.
 */
export async function uploadTrendyolInvoiceFile(
  input: UploadInvoiceFileInput,
): Promise<UploadInvoiceFileResult> {
  if (!isTrendyolConfigured()) {
    return {
      ok: false,
      httpStatus: 0,
      alreadyPresent: false,
      unverifiedAlreadyPresent: false,
      error: "Trendyol API bilgileri tanımlı değil.",
    };
  }

  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const packageId = String(input.shipmentPackageId || "").trim();
  if (!packageId) {
    return {
      ok: false,
      httpStatus: 0,
      alreadyPresent: false,
      unverifiedAlreadyPresent: false,
      error: "Geçersiz shipmentPackageId.",
    };
  }
  if (!input.pdfBytes?.byteLength) {
    return {
      ok: false,
      httpStatus: 0,
      alreadyPresent: false,
      unverifiedAlreadyPresent: false,
      error: "PDF boş.",
    };
  }

  const agents = [
    (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim() || "SelfIntegration",
    "SelfIntegration",
    "Self Integration",
  ].filter((name, index, all) => name.length > 0 && all.indexOf(name) === index);

  const url = `${APIGW}/integration/sellers/${sellerId}/seller-invoice-file`;
  let lastStatus = 0;
  let lastBody = "";

  for (const agent of agents) {
    const form = new FormData();
    form.append("shipmentPackageId", packageId);
    const blob = new Blob([Buffer.from(input.pdfBytes)], { type: "application/pdf" });
    form.append(
      "invoiceFile",
      blob,
      input.fileName || `invoice-${packageId}.pdf`,
    );

    const response = await fetch(url, {
      method: "POST",
      headers: authHeaders(agent),
      body: form,
      cache: "no-store",
    });
    lastStatus = response.status;
    lastBody = await response.text();

    if (response.status === 200 || response.status === 201) {
      return {
        ok: true,
        httpStatus: response.status,
        alreadyPresent: false,
        unverifiedAlreadyPresent: false,
        error: null,
      };
    }
    if (response.status === 409) {
      return {
        ok: false,
        httpStatus: 409,
        alreadyPresent: true,
        unverifiedAlreadyPresent: true,
        error:
          "Trendyol: pakette fatura zaten var — yerel kayıtla eşleşme doğrulanmadan başarı sayılmaz.",
      };
    }
    if (response.status !== 401 && response.status !== 403) break;
  }

  return {
    ok: false,
    httpStatus: lastStatus,
    alreadyPresent: false,
    unverifiedAlreadyPresent: false,
    error: `Trendyol PDF yükleme ${lastStatus}: ${lastBody.slice(0, 240) || "yanıt yok"}`,
  };
}
