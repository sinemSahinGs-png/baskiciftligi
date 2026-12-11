import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type {
  EBelgeIssueRequest,
  EBelgeIssueResult,
  EBelgePdfResult,
  EBelgeProvider,
  EBelgeStatusResult,
  EBelgeXmlResult,
} from "@/domain/invoices/ebelge/types";

type SandboxRow = {
  request: EBelgeIssueRequest;
  invoiceNumber: string;
  ettn: string;
  status: "issued" | "pending" | "failed";
  pdfReady: boolean;
  createdAt: string;
};

const memory = new Map<string, SandboxRow>();
const byIdempotency = new Map<string, string>();

function pdfBytesFor(row: SandboxRow): Uint8Array {
  // Minimal valid-ish PDF bytes for upload tests — not a real GIB document.
  const title = `OCTO-SANDBOX ${row.invoiceNumber}`;
  const body = `%PDF-1.4
1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj
2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj
3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj
4 0 obj<< /Length 68 >>stream
BT /F1 12 Tf 50 780 Td (${title.replace(/[()\\]/g, "")}) Tj ET
endstream
endobj
5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000266 00000 n 
0000000385 00000 n 
trailer<< /Size 6 /Root 1 0 R >>
startxref
462
%%EOF
`;
  return new TextEncoder().encode(body);
}

function invoiceNumberFor(key: string): string {
  const digest = createHash("sha256").update(key).digest("hex").slice(0, 8).toUpperCase();
  return `SBX${digest}`;
}

export function createSandboxEBelgeProvider(options?: {
  /** Force first issue to stay pending until getStatus polled. */
  pendingFirstMs?: number;
}): EBelgeProvider {
  const pendingFirstMs = options?.pendingFirstMs ?? 0;

  return {
    id: "sandbox",
    displayName: "OCTO sandbox e-belge",
    configured: true,
    canIssueLive: false,
    async issue(request: EBelgeIssueRequest): Promise<EBelgeIssueResult> {
      const existingId = byIdempotency.get(request.idempotencyKey);
      if (existingId) {
        const row = memory.get(existingId)!;
        return {
          ok: true,
          providerInvoiceId: existingId,
          invoiceNumber: row.invoiceNumber,
          ettn: row.ettn,
          documentType: request.documentType,
          status: "already_issued",
          pdfReady: row.pdfReady,
          error: null,
        };
      }

      const id = `sandbox-${randomUUID()}`;
      const ettn = randomUUID();
      const invoiceNumber = invoiceNumberFor(request.idempotencyKey);
      const pending = pendingFirstMs > 0;
      const row: SandboxRow = {
        request,
        invoiceNumber,
        ettn,
        status: pending ? "pending" : "issued",
        pdfReady: !pending,
        createdAt: new Date().toISOString(),
      };
      memory.set(id, row);
      byIdempotency.set(request.idempotencyKey, id);

      if (pending) {
        setTimeout(() => {
          const current = memory.get(id);
          if (!current) return;
          current.status = "issued";
          current.pdfReady = true;
        }, pendingFirstMs).unref?.();
      }

      return {
        ok: true,
        providerInvoiceId: id,
        invoiceNumber,
        ettn,
        documentType: request.documentType,
        status: pending ? "pending" : "issued",
        pdfReady: !pending,
        error: null,
      };
    },
    async getStatus(providerInvoiceId: string): Promise<EBelgeStatusResult> {
      const row = memory.get(providerInvoiceId);
      if (!row) {
        return {
          ok: false,
          providerInvoiceId,
          invoiceNumber: null,
          ettn: null,
          status: "failed",
          pdfReady: false,
          error: "Sandbox kayıt bulunamadı.",
        };
      }
      return {
        ok: true,
        providerInvoiceId,
        invoiceNumber: row.invoiceNumber,
        ettn: row.ettn,
        status: row.status === "pending" ? "pending" : "issued",
        pdfReady: row.pdfReady,
        error: null,
      };
    },
    async downloadPdf(providerInvoiceId: string): Promise<EBelgePdfResult> {
      const row = memory.get(providerInvoiceId);
      if (!row || !row.pdfReady) {
        return {
          ok: false,
          bytes: null,
          contentType: "application/pdf",
          error: "PDF henüz hazır değil.",
        };
      }
      return {
        ok: true,
        bytes: pdfBytesFor(row),
        contentType: "application/pdf",
        error: null,
      };
    },
    async downloadXml(providerInvoiceId: string): Promise<EBelgeXmlResult> {
      const row = memory.get(providerInvoiceId);
      if (!row || !row.pdfReady) {
        return {
          ok: false,
          bytes: null,
          contentType: "application/xml",
          error: "XML henüz hazır değil.",
        };
      }
      const xml = `<?xml version="1.0" encoding="UTF-8"?><Invoice><ID>${row.invoiceNumber}</ID><UUID>${row.ettn}</UUID></Invoice>`;
      return {
        ok: true,
        bytes: new TextEncoder().encode(xml),
        contentType: "application/xml",
        error: null,
      };
    },
  };
}

/** Test helper — clear in-memory sandbox state. */
export function resetSandboxEBelgeMemory() {
  memory.clear();
  byIdempotency.clear();
}
