import { describe, expect, it } from "vitest";

import { evaluateInvoiceEligibility } from "@/domain/invoices/ebelge/eligibility";
import type { InvoicePackageDetail } from "@/domain/invoices/ebelge/types";
import { invoiceIdempotencyKey } from "@/domain/invoices/queue";
import type { InvoiceRecord } from "@/domain/invoices/types";

function detail(overrides: Partial<InvoicePackageDetail> = {}): InvoicePackageDetail {
  return {
    packageId: "pkg-1",
    orderNumber: "ORD-100",
    trendyolStatus: "Created",
    invoiceStatus: "NotInvoiced",
    invoiceLink: null,
    orderDateIso: "2026-12-01T10:00:00.000Z",
    buyerName: "Test Alıcı",
    buyerTaxOrNationalId: "12345678901",
    buyerTaxOffice: null,
    buyerIsCompany: false,
    addressLines: ["Cadde 1"],
    city: "İstanbul",
    district: "Kadıköy",
    country: "Türkiye",
    email: null,
    phone: null,
    cargoProviderName: null,
    cargoTrackingNumber: null,
    lines: [
      {
        name: "Ürün",
        quantity: 1,
        unitPriceGrossTry: 100,
        lineGrossTry: 100,
        vatRatePercent: 20,
        barcode: "",
        sku: "SKU1",
      },
    ],
    packageGrossTry: 100,
    storeFrontCode: "TR",
    missingFields: [],
    ...overrides,
  };
}

function record(overrides: Partial<InvoiceRecord> = {}): InvoiceRecord {
  return {
    idempotencyKey: invoiceIdempotencyKey("ORD-100"),
    orderNumber: "ORD-100",
    packageIds: ["pkg-1"],
    buyerName: "Test Alıcı",
    orderDate: "2026-12-01T10:00:00.000Z",
    amountTry: 100,
    status: "kesilmemis",
    trendyolInvoiceStatus: "NotInvoiced",
    provider: "none",
    providerInvoiceId: null,
    invoiceNumber: null,
    invoiceLink: null,
    issuedAt: null,
    uploadedAt: null,
    lastError: null,
    audit: [],
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("evaluateInvoiceEligibility", () => {
  const since = Date.parse("2026-11-01T00:00:00.000Z");

  it("accepts new domestic Created packages without waiting for cargo", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail(),
      existing: null,
      autoSinceMs: since,
    });
    expect(gate).toEqual({ eligible: true, reason: null, waitingOnData: false });
  });

  it("skips cancelled packages", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail({ trendyolStatus: "Cancelled" }),
      existing: null,
      autoSinceMs: since,
    });
    expect(gate.eligible).toBe(false);
    expect(gate.waitingOnData).toBe(false);
  });

  it("skips Trendyol Invoiced packages", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail({ invoiceStatus: "Invoiced" }),
      existing: null,
      autoSinceMs: since,
    });
    expect(gate.eligible).toBe(false);
  });

  it("blocks duplicate local issuance", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail(),
      existing: record({
        status: "fatura_kesildi",
        providerInvoiceId: "inv-1",
        provider: "sandbox",
      }),
      autoSinceMs: since,
    });
    expect(gate.eligible).toBe(false);
    expect(gate.reason).toMatch(/mükerrer/i);
  });

  it("skips pre-watermark backlog", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail({ orderDateIso: "2026-10-01T00:00:00.000Z" }),
      existing: null,
      autoSinceMs: since,
    });
    expect(gate.eligible).toBe(false);
    expect(gate.reason).toMatch(/watermark/i);
  });

  it("marks missing data as waitingOnData", () => {
    const gate = evaluateInvoiceEligibility({
      detail: detail({ missingFields: ["buyerTaxOrNationalId"], packageGrossTry: null }),
      existing: null,
      autoSinceMs: since,
    });
    expect(gate.eligible).toBe(false);
    expect(gate.waitingOnData).toBe(true);
  });
});
