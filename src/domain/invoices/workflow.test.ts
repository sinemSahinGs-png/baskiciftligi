import { describe, expect, it, vi } from "vitest";

import { probeInvoiceProviders } from "@/domain/invoices/providers";
import { attemptInvoiceIssue, retryInvoiceUpload } from "@/domain/invoices/workflow";

const base = {
  orderNumber: "ORD-9",
  packageIds: ["900"],
  buyerName: "Can",
  orderDate: "2026-11-01T08:00:00.000Z",
  amountTry: 120,
  trendyolInvoiceStatus: "NotInvoiced" as string | null,
  existing: null,
  confirm: true,
};

describe("invoice workflow", () => {
  it("reports live Fatura Kes blocked without Robom API", () => {
    const providers = probeInvoiceProviders();
    expect(providers.canIssueLive).toBe(false);
    expect(providers.robom.capabilities.draft_approve.supported).toBe(false);
  });

  it("blocks live issue without simulate", () => {
    const result = attemptInvoiceIssue({ ...base, confirm: true });
    expect(result.ok).toBe(false);
    expect(result.liveBlocked).toBe(true);
  });

  it("sandbox: pending draft → issue → upload", () => {
    const result = attemptInvoiceIssue({ ...base, simulate: "success" });
    expect(result.ok).toBe(true);
    expect(result.record?.status).toBe("trendyol_yuklendi");
    expect(result.record?.providerInvoiceId).toBeTruthy();
    expect(result.record?.uploadedAt).toBeTruthy();
  });

  it("sandbox: already issued in Robom is reused", () => {
    const result = attemptInvoiceIssue({ ...base, simulate: "already_issued" });
    expect(result.duplicateBlocked).toBe(true);
    expect(result.record?.status).toBe("fatura_kesildi");
    expect(result.record?.providerInvoiceId).toContain("robom-existing");
  });

  it("sandbox: double click does not create a second invoice", () => {
    const result = attemptInvoiceIssue({ ...base, simulate: "double_click" });
    expect(result.duplicateBlocked).toBe(true);
    expect(result.record?.providerInvoiceId).toMatch(/^sandbox-/);
  });

  it("sandbox: timeout leaves kesiliyor without provider id", () => {
    const result = attemptInvoiceIssue({ ...base, simulate: "timeout" });
    expect(result.ok).toBe(false);
    expect(result.record?.status).toBe("kesiliyor");
    expect(result.record?.providerInvoiceId).toBeNull();
  });

  it("upload failure then retry only uploads", async () => {
    const issued = attemptInvoiceIssue({ ...base, simulate: "upload_fail" });
    expect(issued.ok).toBe(true);
    expect(issued.record?.status).toBe("yukleme_basarisiz");
    expect(issued.record?.invoiceLink).toBeTruthy();

    const send = vi.fn(async () => ({ ok: true, alreadyPresent: false, error: null }));
    const retried = await retryInvoiceUpload({
      record: issued.record!,
      packageId: "900",
      send,
      actor: "sandbox",
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(retried.ok).toBe(true);
    expect(retried.record.status).toBe("trendyol_yuklendi");
  });

  it("reconciles Trendyol Invoiced without re-issue", () => {
    const result = attemptInvoiceIssue({
      ...base,
      trendyolInvoiceStatus: "Invoiced",
      simulate: "success",
    });
    expect(result.duplicateBlocked).toBe(true);
    expect(result.record?.status).toBe("trendyol_yuklendi");
  });
});
