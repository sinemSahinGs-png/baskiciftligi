import "server-only";

import type { InvoicePackageDetail } from "@/domain/invoices/ebelge/types";
import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function money(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function authHeaders(): HeadersInit {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const token = Buffer.from(
    `${serverEnv.TRENDYOL_API_KEY}:${serverEnv.TRENDYOL_API_SECRET}`,
    "utf8",
  ).toString("base64");
  const agent =
    (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim() || "SelfIntegration";
  return {
    Authorization: `Basic ${token}`,
    "User-Agent": `${sellerId} - ${agent}`,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    Accept: "application/json",
  };
}

function addressLinesFrom(addr: Record<string, unknown> | null): string[] {
  if (!addr) return [];
  const parts = [
    addr.fullAddress,
    addr.address1,
    addr.address2,
    addr.neighborhood,
    addr.addressLines,
  ]
    .flatMap((value) => {
      if (Array.isArray(value)) return value.map(String);
      if (typeof value === "string" && value.trim()) return [value.trim()];
      return [];
    })
    .filter(Boolean);
  return [...new Set(parts)];
}

function buyerFromPackage(row: Record<string, unknown>): {
  buyerName: string;
  buyerTaxOrNationalId: string | null;
  buyerTaxOffice: string | null;
  buyerIsCompany: boolean;
  addressLines: string[];
  city: string | null;
  district: string | null;
  country: string | null;
  email: string | null;
  phone: string | null;
} {
  const invoiceAddress = asRecord(row.invoiceAddress);
  const shipmentAddress = asRecord(row.shipmentAddress);
  const addr = invoiceAddress || shipmentAddress;
  const first = String(addr?.firstName ?? "").trim();
  const last = String(addr?.lastName ?? "").trim();
  const company = String(addr?.company ?? addr?.companyName ?? row.commercialName ?? "").trim();
  const buyerName =
    company ||
    `${first} ${last}`.trim() ||
    String(row.customerFullName ?? row.customerName ?? "").trim() ||
    "Alıcı";

  const taxId = String(
    addr?.taxNumber ??
      addr?.taxNo ??
      row.taxNumber ??
      addr?.identityNumber ??
      row.identityNumber ??
      "",
  )
    .replace(/\D/g, "")
    .trim();

  const buyerIsCompany = Boolean(company) || taxId.length === 10;

  return {
    buyerName,
    buyerTaxOrNationalId: taxId || null,
    buyerTaxOffice: String(addr?.taxOffice ?? row.taxOffice ?? "").trim() || null,
    buyerIsCompany,
    addressLines: addressLinesFrom(addr),
    city: String(addr?.city ?? "").trim() || null,
    district: String(addr?.district ?? "").trim() || null,
    country: String(addr?.countryCode ?? addr?.country ?? "TR").trim() || "TR",
    email: String(addr?.email ?? row.customerEmail ?? "").trim() || null,
    phone: String(addr?.phone ?? row.customerPhone ?? "").trim() || null,
  };
}

function mapDetail(row: Record<string, unknown>): InvoicePackageDetail {
  const packageId = String(row.shipmentPackageId ?? row.id ?? "").trim();
  const orderNumber = String(row.orderNumber ?? "").trim();
  const linesRaw = Array.isArray(row.lines) ? row.lines : [];
  const lines = linesRaw.map((raw) => {
    const line = asRecord(raw) || {};
    const quantity = Number(line.quantity ?? 1);
    const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
    const unit =
      money(line.price) ?? money(line.amount) ?? money(line.lineUnitPrice) ?? null;
    const lineGross =
      money(line.lineTotalPrice) ??
      money(line.amount) ??
      (unit != null ? unit * qty : null);
    const vatRate =
      money(line.vatRate) ?? money(line.vatPercent) ?? money(line.salesTaxRate) ?? 20;
    return {
      name: String(line.productName ?? "Ürün").trim() || "Ürün",
      quantity: qty,
      unitPriceGrossTry: unit,
      lineGrossTry: lineGross,
      vatRatePercent: vatRate,
      barcode: String(line.barcode ?? "").trim(),
      sku: String(line.merchantSku ?? line.stockCode ?? line.sku ?? "").trim(),
    };
  });

  const buyer = buyerFromPackage(row);
  const packageGrossTry =
    money(row.totalPrice) ??
    money(row.packageTotalPrice) ??
    money(row.grossAmount) ??
    lines.reduce<number | null>((sum, line) => {
      if (line.lineGrossTry == null) return sum;
      return (sum ?? 0) + line.lineGrossTry;
    }, null);

  const missingFields: string[] = [];
  if (!buyer.buyerName || buyer.buyerName === "Alıcı") missingFields.push("alıcı adı");
  if (!buyer.addressLines.length) missingFields.push("fatura adresi");
  if (!lines.length) missingFields.push("kalemler");
  if (packageGrossTry == null || packageGrossTry <= 0) missingFields.push("paket tutarı");
  if (lines.some((line) => line.lineGrossTry == null && line.unitPriceGrossTry == null)) {
    missingFields.push("kalem fiyatı");
  }

  return {
    packageId,
    orderNumber,
    trendyolStatus: String(row.status ?? "").trim(),
    invoiceStatus: String(row.invoiceStatus ?? "").trim() || null,
    invoiceLink: String(row.invoiceLink ?? "").trim() || null,
    orderDateIso: new Date(
      Number(row.orderDate) || Date.parse(String(row.orderDate ?? "")) || Date.now(),
    ).toISOString(),
    ...buyer,
    cargoProviderName: String(row.cargoProviderName ?? "").trim() || null,
    cargoTrackingNumber: String(row.cargoTrackingNumber ?? "").trim() || null,
    lines,
    packageGrossTry,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    missingFields: [...new Set(missingFields)],
  };
}

/** Fetch one shipment package by id from recent order windows. */
export async function loadInvoicePackageDetail(
  shipmentPackageId: string,
): Promise<InvoicePackageDetail | null> {
  if (!isTrendyolConfigured()) return null;
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const endDate = Date.now();
  const startDate = endDate - 45 * 24 * 60 * 60 * 1000;
  const statuses = ["Created", "Picking", "Invoiced", "Shipped", "Delivered"];

  for (const status of statuses) {
    for (let page = 0; page < 4; page += 1) {
      const url =
        `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
        `?status=${encodeURIComponent(status)}` +
        `&startDate=${startDate}&endDate=${endDate}` +
        `&orderByField=CreatedDate&orderByDirection=DESC&size=200&page=${page}`;
      const response = await fetch(url, { headers: authHeaders(), cache: "no-store" });
      if (!response.ok) break;
      const json = (await response.json()) as { content?: unknown[]; totalPages?: number };
      const content = Array.isArray(json.content) ? json.content : [];
      for (const row of content) {
        const rec = asRecord(row);
        if (!rec) continue;
        if (String(rec.shipmentPackageId ?? rec.id) === String(shipmentPackageId)) {
          return mapDetail(rec);
        }
      }
      const totalPages = Number(json.totalPages ?? 1);
      if (page + 1 >= totalPages) break;
    }
  }
  return null;
}

export function mapInvoicePackageDetailFromRaw(raw: unknown): InvoicePackageDetail | null {
  const row = asRecord(raw);
  if (!row) return null;
  const detail = mapDetail(row);
  if (!detail.packageId || !detail.orderNumber) return null;
  return detail;
}
