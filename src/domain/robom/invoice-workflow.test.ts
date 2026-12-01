import { describe, expect, it } from "vitest";

import { attemptInvoiceIssue, buildFaturalarStubRows } from "@/domain/robom/invoice-workflow";
import { probeRobomCapabilities } from "@/domain/robom/capabilities";

describe("Robom invoice workflow", () => {
  it("reports missing issuance API", () => {
    const caps = probeRobomCapabilities();
    expect(caps.canIssueFromAdmin).toBe(false);
    expect(caps.capabilities.draft_approve.supported).toBe(false);
    expect(caps.capabilities.open_dashboard.supported).toBe(true);
  });

  it("blocks live issue without confirm and without API", () => {
    const [row] = buildFaturalarStubRows([
      { packageId: "p1", orderNumber: "1", buyerName: "A" },
    ]);
    const denied = attemptInvoiceIssue({
      row: row!,
      confirm: true,
      existingProviderIds: new Set(),
    });
    expect(denied.ok).toBe(false);
    expect(denied.error).toMatch(/API/i);
  });

  it("prevents duplicate invoices on retry", () => {
    const [row] = buildFaturalarStubRows([
      { packageId: "p2", orderNumber: "2", buyerName: "B" },
    ]);
    const first = attemptInvoiceIssue({
      row: row!,
      confirm: true,
      simulate: "success",
      existingProviderIds: new Set(),
    });
    expect(first.ok).toBe(true);
    const second = attemptInvoiceIssue({
      row: { ...row!, providerInvoiceId: first.providerInvoiceId, invoiceStatus: "kesildi" },
      confirm: true,
      simulate: "success",
      existingProviderIds: new Set([first.providerInvoiceId!]),
    });
    expect(second.duplicateBlocked).toBe(true);
  });

  it("handles timeout and upload retry without second issue", () => {
    const [row] = buildFaturalarStubRows([
      { packageId: "p3", orderNumber: "3", buyerName: "C" },
    ]);
    const timeout = attemptInvoiceIssue({
      row: row!,
      confirm: true,
      simulate: "timeout",
      existingProviderIds: new Set(),
    });
    expect(timeout.state).toBe("kesiliyor");
    const uploadFail = attemptInvoiceIssue({
      row: row!,
      confirm: true,
      simulate: "upload_fail",
      existingProviderIds: new Set(),
    });
    expect(uploadFail.state).toBe("yukleme_basarisiz");
    expect(uploadFail.providerInvoiceId).toBeTruthy();
  });
});
