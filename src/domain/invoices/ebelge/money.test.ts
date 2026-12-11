import { describe, expect, it } from "vitest";

import {
  kurusToTry,
  splitGrossByVat,
  sumKurus,
  tryToKurus,
} from "@/domain/invoices/ebelge/money";
import {
  buildLinesFromPackage,
  resolveDocumentType,
  summarizeVat,
} from "@/domain/invoices/ebelge/build-document";
import type { InvoicePackageDetail } from "@/domain/invoices/ebelge/types";

describe("ebelge money", () => {
  it("rounds TRY to kuruş half-up", () => {
    expect(tryToKurus(10.005)).toBe(1001);
    expect(tryToKurus(19.99)).toBe(1999);
    expect(kurusToTry(1999)).toBe(19.99);
  });

  it("splits gross VAT included amounts", () => {
    const split = splitGrossByVat(12000, 20);
    expect(split).toEqual({ netKurus: 10000, vatKurus: 2000, grossKurus: 12000 });
  });

  it("sums kuruş without float drift", () => {
    expect(sumKurus([1001, 2002, 3003])).toBe(6006);
  });
});

describe("build-document", () => {
  it("chooses e-Fatura for VKN / company and e-Arşiv for TCKN", () => {
    expect(resolveDocumentType({ taxOrNationalId: "1234567890", isCompany: false })).toBe(
      "EFATURA",
    );
    expect(resolveDocumentType({ taxOrNationalId: "12345678901", isCompany: false })).toBe(
      "EARSIVFATURA",
    );
  });

  it("blocks line vs package kuruş mismatch > 1", () => {
    const detail: InvoicePackageDetail = {
      packageId: "1",
      orderNumber: "O1",
      trendyolStatus: "Created",
      invoiceStatus: "NotInvoiced",
      invoiceLink: null,
      orderDateIso: "2026-12-01T00:00:00.000Z",
      buyerName: "A",
      buyerTaxOrNationalId: "12345678901",
      buyerTaxOffice: null,
      buyerIsCompany: false,
      addressLines: [],
      city: null,
      district: null,
      country: "TR",
      email: null,
      phone: null,
      cargoProviderName: null,
      cargoTrackingNumber: null,
      lines: [
        {
          name: "X",
          quantity: 1,
          unitPriceGrossTry: 100,
          lineGrossTry: 100,
          vatRatePercent: 20,
          barcode: "",
          sku: "",
        },
      ],
      packageGrossTry: 150,
      storeFrontCode: "TR",
      missingFields: [],
    };
    const built = buildLinesFromPackage(detail);
    expect(built.mismatch).toMatch(/uyuşmuyor/);
  });

  it("summarizes VAT buckets from line gross", () => {
    const summary = summarizeVat([
      { name: "a", quantity: 1, unitPriceGrossKurus: 12000, vatRatePercent: 20 },
      { name: "b", quantity: 2, unitPriceGrossKurus: 1100, vatRatePercent: 10 },
    ]);
    expect(summary).toEqual([
      { vatRatePercent: 10, netKurus: 2000, vatKurus: 200, grossKurus: 2200 },
      { vatRatePercent: 20, netKurus: 10000, vatKurus: 2000, grossKurus: 12000 },
    ]);
  });
});
