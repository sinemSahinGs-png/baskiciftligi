import "server-only";

import type {
  EBelgeIssueRequest,
  EBelgeIssueResult,
  EBelgePdfResult,
  EBelgeProvider,
  EBelgeStatusResult,
  EBelgeXmlResult,
} from "@/domain/invoices/ebelge/types";

/**
 * Generic HTTP e-belge adapter.
 *
 * Requires env (no default/fake base URL):
 * - EBELGE_PROVIDER_API_URL  (absolute origin, e.g. https://api.vendor.example)
 * - EBELGE_PROVIDER_API_KEY
 *
 * Expected vendor contract (map via EBELGE_PATH_* overrides if needed):
 * - POST {base}{issuePath}  JSON body = EBelgeIssueRequest → { id, invoiceNumber, ettn, status, pdfReady }
 * - GET  {base}{statusPath}/{id} → same shape
 * - GET  {base}{pdfPath}/{id} → application/pdf bytes
 * - GET  {base}{xmlPath}/{id} → application/xml bytes (optional)
 */
export function createGenericHttpEBelgeProvider(): EBelgeProvider {
  const base = (process.env.EBELGE_PROVIDER_API_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.EBELGE_PROVIDER_API_KEY || "").trim();
  const issuePath = (process.env.EBELGE_PATH_ISSUE || "/v1/invoices").trim();
  const statusPath = (process.env.EBELGE_PATH_STATUS || "/v1/invoices").trim();
  const pdfPath = (process.env.EBELGE_PATH_PDF || "/v1/invoices").trim();
  const xmlPath = (process.env.EBELGE_PATH_XML || "/v1/invoices").trim();
  const liveFlag = (process.env.INVOICE_AUTO_LIVE || "").trim() === "1";
  const configured = Boolean(base && apiKey);

  async function apiJson(path: string, init?: RequestInit) {
    const response = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = { raw: text.slice(0, 200) };
    }
    return { response, json, text };
  }

  function mapIssue(json: Record<string, unknown>): Omit<EBelgeIssueResult, "ok" | "error"> {
    const statusRaw = String(json.status || json.state || "").toLowerCase();
    const status =
      statusRaw.includes("already")
        ? "already_issued"
        : statusRaw.includes("pend")
          ? "pending"
          : statusRaw.includes("fail")
            ? "failed"
            : "issued";
    return {
      providerInvoiceId: String(json.id ?? json.providerInvoiceId ?? ""),
      invoiceNumber: json.invoiceNumber ? String(json.invoiceNumber) : null,
      ettn: json.ettn || json.uuid ? String(json.ettn ?? json.uuid) : null,
      documentType: null,
      status,
      pdfReady: Boolean(
        json.pdfReady ?? (status === "issued" || status === "already_issued"),
      ),
    };
  }

  return {
    id: configured ? "generic_http" : "none",
    displayName: "Yetkili e-belge (HTTP)",
    configured,
    canIssueLive: configured && liveFlag && Boolean(base.startsWith("https://")),
    async issue(request: EBelgeIssueRequest): Promise<EBelgeIssueResult> {
      if (!configured) {
        return {
          ok: false,
          providerInvoiceId: null,
          invoiceNumber: null,
          ettn: null,
          documentType: null,
          status: "failed",
          pdfReady: false,
          error: "EBELGE_PROVIDER_API_URL / API_KEY tanımlı değil.",
        };
      }
      if (!liveFlag) {
        return {
          ok: false,
          providerInvoiceId: null,
          invoiceNumber: null,
          ettn: null,
          documentType: null,
          status: "failed",
          pdfReady: false,
          error: "Canlı kesim kapalı (INVOICE_AUTO_LIVE≠1).",
        };
      }
      const { response, json, text } = await apiJson(issuePath, {
        method: "POST",
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        return {
          ok: false,
          providerInvoiceId: null,
          invoiceNumber: null,
          ettn: null,
          documentType: request.documentType,
          status: "failed",
          pdfReady: false,
          error: `e-belge issue ${response.status}: ${text.slice(0, 180)}`,
        };
      }
      const mapped = mapIssue(json);
      if (!mapped.providerInvoiceId) {
        return {
          ok: false,
          providerInvoiceId: null,
          invoiceNumber: null,
          ettn: null,
          documentType: request.documentType,
          status: "failed",
          pdfReady: false,
          error: "e-belge yanıtında id yok.",
        };
      }
      return {
        ok: mapped.status !== "failed",
        ...mapped,
        documentType: request.documentType,
        error: mapped.status === "failed" ? "Sağlayıcı failed döndü." : null,
      };
    },
    async getStatus(providerInvoiceId: string): Promise<EBelgeStatusResult> {
      if (!configured) {
        return {
          ok: false,
          providerInvoiceId,
          invoiceNumber: null,
          ettn: null,
          status: "failed",
          pdfReady: false,
          error: "e-belge yapılandırılmamış.",
        };
      }
      const { response, json, text } = await apiJson(
        `${statusPath}/${encodeURIComponent(providerInvoiceId)}`,
      );
      if (!response.ok) {
        return {
          ok: false,
          providerInvoiceId,
          invoiceNumber: null,
          ettn: null,
          status: "failed",
          pdfReady: false,
          error: `e-belge status ${response.status}: ${text.slice(0, 180)}`,
        };
      }
      const mapped = mapIssue({ ...json, id: providerInvoiceId });
      return {
        ok: true,
        providerInvoiceId,
        invoiceNumber: mapped.invoiceNumber,
        ettn: mapped.ettn,
        status: mapped.status === "already_issued" ? "issued" : mapped.status,
        pdfReady: mapped.pdfReady,
        error: null,
      };
    },
    async downloadPdf(providerInvoiceId: string): Promise<EBelgePdfResult> {
      if (!configured) {
        return { ok: false, bytes: null, contentType: "application/pdf", error: "yapılandırılmamış" };
      }
      const response = await fetch(
        `${base}${pdfPath}/${encodeURIComponent(providerInvoiceId)}/pdf`,
        {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/pdf" },
          cache: "no-store",
        },
      );
      if (!response.ok) {
        return {
          ok: false,
          bytes: null,
          contentType: "application/pdf",
          error: `PDF ${response.status}`,
        };
      }
      const buf = new Uint8Array(await response.arrayBuffer());
      return { ok: true, bytes: buf, contentType: "application/pdf", error: null };
    },
    async downloadXml(providerInvoiceId: string): Promise<EBelgeXmlResult> {
      if (!configured) {
        return { ok: false, bytes: null, contentType: "application/xml", error: "yapılandırılmamış" };
      }
      const response = await fetch(
        `${base}${xmlPath}/${encodeURIComponent(providerInvoiceId)}/xml`,
        {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/xml" },
          cache: "no-store",
        },
      );
      if (!response.ok) {
        return {
          ok: false,
          bytes: null,
          contentType: "application/xml",
          error: `XML ${response.status}`,
        };
      }
      const buf = new Uint8Array(await response.arrayBuffer());
      return { ok: true, bytes: buf, contentType: "application/xml", error: null };
    },
  };
}
