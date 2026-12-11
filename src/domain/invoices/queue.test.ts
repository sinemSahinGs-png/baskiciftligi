import { describe, expect, it } from "vitest";

import { buildInvoiceQueue, invoiceIdempotencyKey } from "@/domain/invoices/queue";
import type { InvoiceRecord } from "@/domain/invoices/types";

const basePkg = {
  packageId: "100",
  orderNumber: "ORD-1",
  buyerName: "Ayşe",
  orderDate: "2026-11-20T10:00:00.000Z",
  trendyolStatus: "Shipped",
  totalPriceTry: 250,
};

describe("invoice queue", () => {
  it("defaults Kesilmemiş and puts oldest first", () => {
    const { rows, counts } = buildInvoiceQueue({
      filter: "kesilmemis",
      packages: [
        { ...basePkg, orderNumber: "B", packageId: "2", orderDate: "2026-11-25T10:00:00.000Z", invoiceStatus: "NotInvoiced" },
        { ...basePkg, orderNumber: "A", packageId: "1", orderDate: "2026-11-10T10:00:00.000Z", invoiceStatus: "NotInvoiced" },
        { ...basePkg, orderNumber: "C", packageId: "3", orderDate: "2026-11-01T10:00:00.000Z", invoiceStatus: "Invoiced" },
      ],
      records: [],
    });
    expect(counts.kesilmemis).toBe(2);
    expect(rows.map((row) => row.orderNumber)).toEqual(["A", "B"]);
  });

  it("keeps Durum doğrulanamadı out of Kesilmemiş", () => {
    const { rows, counts } = buildInvoiceQueue({
      filter: "kesilmemis",
      packages: [
        { ...basePkg, invoiceStatus: null },
        { ...basePkg, orderNumber: "ORD-2", packageId: "101", invoiceStatus: "NotInvoiced" },
      ],
      records: [],
    });
    expect(counts.kesilmemis).toBe(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("kesilmemis");

    const all = buildInvoiceQueue({
      filter: "all",
      packages: [
        { ...basePkg, invoiceStatus: null },
        { ...basePkg, orderNumber: "ORD-2", packageId: "101", invoiceStatus: "NotInvoiced" },
      ],
      records: [],
    });
    expect(all.rows.some((row) => row.status === "durum_dogrulanamadi")).toBe(true);
  });

  it("groups packages by order idempotency key", () => {
    const { rows } = buildInvoiceQueue({
      filter: "all",
      packages: [
        { ...basePkg, packageId: "a", invoiceStatus: "NotInvoiced", totalPriceTry: 100 },
        { ...basePkg, packageId: "b", invoiceStatus: "NotInvoiced", totalPriceTry: 50 },
      ],
      records: [],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.idempotencyKey).toBe(invoiceIdempotencyKey("ORD-1"));
    expect(rows[0]?.packageIds).toEqual(["a", "b"]);
    expect(rows[0]?.amountTry).toBe(150);
  });

  it("places issued-but-not-uploaded under Yükleme bekliyor", () => {
    const record: InvoiceRecord = {
      idempotencyKey: invoiceIdempotencyKey("ORD-1"),
      orderNumber: "ORD-1",
      packageIds: ["100"],
      buyerName: "Ayşe",
      orderDate: basePkg.orderDate,
      amountTry: 250,
      status: "fatura_kesildi",
      trendyolInvoiceStatus: "Received",
      provider: "sandbox",
      providerInvoiceId: "inv-1",
      invoiceNumber: "SBX1",
      invoiceLink: "https://sandbox.local/a.pdf",
      issuedAt: "2026-11-21T00:00:00.000Z",
      uploadedAt: null,
      lastError: null,
      audit: [],
      updatedAt: "2026-11-21T00:00:00.000Z",
    };
    const { rows } = buildInvoiceQueue({
      filter: "yukleme_bekliyor",
      packages: [{ ...basePkg, invoiceStatus: "Received", invoiceLink: record.invoiceLink }],
      records: [record],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.canRetryUpload).toBe(true);
    expect(rows[0]?.status).toBe("yukleme_bekliyor");
    expect(rows[0]?.invoiceNumber).toBe("SBX1");
  });

  it("allows retry/download from stored e-belge artifact without invoiceLink", () => {
    const record: InvoiceRecord = {
      idempotencyKey: invoiceIdempotencyKey("ORD-1"),
      orderNumber: "ORD-1",
      packageIds: ["100"],
      buyerName: "Ayşe",
      orderDate: basePkg.orderDate,
      amountTry: 250,
      status: "yukleme_basarisiz",
      trendyolInvoiceStatus: "NotInvoiced",
      provider: "ebelge",
      providerInvoiceId: "inv-9",
      invoiceNumber: "EAR20260001",
      invoiceLink: null,
      pdfArtifactKey: "ORD-1/inv-9.pdf",
      issuedAt: "2026-11-21T00:00:00.000Z",
      uploadedAt: null,
      lastError: "Trendyol PDF yükleme 500",
      audit: [],
      updatedAt: "2026-11-21T00:00:00.000Z",
    };
    const { rows } = buildInvoiceQueue({
      filter: "yukleme_bekliyor",
      packages: [{ ...basePkg, invoiceStatus: "NotInvoiced" }],
      records: [record],
    });
    expect(rows[0]?.canRetryUpload).toBe(true);
    expect(rows[0]?.canDownloadPdf).toBe(true);
    expect(rows[0]?.lastError).toMatch(/500/);
  });
});
