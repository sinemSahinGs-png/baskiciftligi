import "server-only";

import type { EBelgeProvider } from "@/domain/invoices/ebelge/types";
import { createGenericHttpEBelgeProvider } from "@/providers/ebelge/generic-http";
import { createSandboxEBelgeProvider } from "@/providers/ebelge/sandbox";

export function resolveEBelgeProvider(): EBelgeProvider {
  const mode = (process.env.EBELGE_PROVIDER || "").trim().toLowerCase();
  if (mode === "sandbox" || process.env.INVOICE_SANDBOX === "1") {
    return createSandboxEBelgeProvider();
  }
  const generic = createGenericHttpEBelgeProvider();
  if (generic.configured) return generic;
  return {
    id: "none",
    displayName: "e-belge yok",
    configured: false,
    canIssueLive: false,
    async issue() {
      return {
        ok: false,
        providerInvoiceId: null,
        invoiceNumber: null,
        ettn: null,
        documentType: null,
        status: "failed",
        pdfReady: false,
        error:
          "Yetkili e-belge bağlayıcısı yok. EBELGE_PROVIDER=sandbox (test) veya API_URL+API_KEY girin.",
      };
    },
    async getStatus(id) {
      return {
        ok: false,
        providerInvoiceId: id,
        invoiceNumber: null,
        ettn: null,
        status: "failed",
        pdfReady: false,
        error: "e-belge yok",
      };
    },
    async downloadPdf() {
      return { ok: false, bytes: null, contentType: "application/pdf", error: "e-belge yok" };
    },
  };
}

export function readSellerProfileFromEnv() {
  const name =
    process.env.EBELGE_SELLER_TITLE?.trim() ||
    process.env.OCTO_SELLER_TITLE?.trim() ||
    "OCTO Studio";
  const taxOrNationalId =
    process.env.EBELGE_SELLER_VKN?.trim() || process.env.OCTO_SELLER_VKN?.trim() || "";
  const taxOffice =
    process.env.EBELGE_SELLER_TAX_OFFICE?.trim() ||
    process.env.OCTO_SELLER_TAX_OFFICE?.trim() ||
    null;
  const address =
    process.env.EBELGE_SELLER_ADDRESS?.trim() ||
    process.env.OCTO_SELLER_ADDRESS?.trim() ||
    "";
  return {
    name,
    taxOrNationalId,
    taxOffice,
    addressLines: address ? [address] : [],
    city: process.env.EBELGE_SELLER_CITY?.trim() || null,
    district: process.env.EBELGE_SELLER_DISTRICT?.trim() || null,
    phone: process.env.EBELGE_SELLER_PHONE?.trim() || null,
    email: process.env.EBELGE_SELLER_EMAIL?.trim() || null,
    webSite: process.env.EBELGE_SELLER_WEB?.trim() || "trendyol.com",
  };
}
