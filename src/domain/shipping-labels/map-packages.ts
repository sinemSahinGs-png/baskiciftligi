import {
  PROCESSING_STAGE_STATUS,
  TRENDYOL_EXPRESS_PROVIDER,
  type ExpressPackage,
  type PackageLine,
} from "@/domain/shipping-labels/types";
import { trackingNumberFromJsonValue } from "@/domain/shipping-labels/tracking";

const CANCELLED_STATUSES = new Set(["Cancelled", "UnSupplied"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isTrendyolExpress(provider: string): boolean {
  const name = provider.trim().toLocaleLowerCase("tr");
  const expected = TRENDYOL_EXPRESS_PROVIDER.toLocaleLowerCase("tr");
  return name === expected || name.startsWith(`${expected} `);
}

export function isCancelledTrendyolStatus(status: string): boolean {
  return CANCELLED_STATUSES.has(status);
}

export function isProcessingStageStatus(status: string): boolean {
  return status.trim() === PROCESSING_STAGE_STATUS;
}

function orderDateIso(row: Record<string, unknown>): string {
  const raw = row.orderDate ?? row.createdDate;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return new Date(raw).toISOString();
  }
  if (typeof raw === "string" && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000) {
      return new Date(asNum).toISOString();
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return "";
}

function verifiedTimestampIso(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 1_000_000_000_000) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "string" && /^\d{13}$/.test(value.trim())) {
    return verifiedTimestampIso(Number(value.trim()));
  }
  return null;
}

function dummySku(value: string): boolean {
  const key = value.trim().toLocaleLowerCase("tr-TR");
  return !key || key === "merchantsku" || key === "sku";
}

function lineSku(item: Record<string, unknown>): string {
  const stock = String(item.stockCode ?? "").trim();
  if (!dummySku(stock)) return stock;
  const merchant = String(item.merchantSku ?? "").trim();
  if (!dummySku(merchant)) return merchant;
  return "";
}

function lineImage(item: Record<string, unknown>): string {
  const direct = [
    item.productImage,
    item.imageUrl,
    item.image,
    item.productImageUrl,
  ];
  for (const value of direct) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const bags = [item.images, item.productImages, item.imageUrls];
  for (const bag of bags) {
    if (!Array.isArray(bag) || bag.length === 0) continue;
    const first = bag[0];
    if (typeof first === "string" && first.trim()) return first.trim();
    const record = asRecord(first);
    const url = String(record?.url ?? record?.imageUrl ?? "").trim();
    if (url) return url;
  }
  return "";
}

export function buyerNameFromShipment(row: Record<string, unknown>): string {
  const bags = [row.shipmentAddress, row.invoiceAddress, row.customer, row.deliveryAddress];
  for (const bag of bags) {
    const rec = asRecord(bag);
    if (!rec) continue;
    const full = String(rec.fullName ?? rec.full_name ?? rec.name ?? "").trim();
    if (full) return full;
    const first = String(rec.firstName ?? rec.first_name ?? "").trim();
    const last = String(rec.lastName ?? rec.last_name ?? "").trim();
    const joined = `${first} ${last}`.trim();
    if (joined) return joined;
  }
  return String(row.customerName ?? row.customerFullName ?? "").trim();
}

/** Short place line for 50×30 labels — district/city, not the full street. */
export function buyerAddressLineFromShipment(row: Record<string, unknown>): string {
  const bags = [row.shipmentAddress, row.deliveryAddress, row.invoiceAddress];
  for (const bag of bags) {
    const rec = asRecord(bag);
    if (!rec) continue;
    const district = String(rec.district ?? "").trim();
    const city = String(rec.city ?? "").trim();
    const neighborhood = String(rec.neighborhood ?? "").trim();
    if (district && city) {
      return district.toLocaleLowerCase("tr-TR") === city.toLocaleLowerCase("tr-TR")
        ? city
        : `${district} / ${city}`;
    }
    if (city) return neighborhood ? `${neighborhood} / ${city}` : city;
    if (district) return district;
    const full = String(rec.fullAddress ?? rec.address1 ?? "").trim();
    if (full) return full;
  }
  return "";
}

function mapLine(line: unknown): PackageLine[] {
  const item = asRecord(line);
  if (!item) return [];
  const name = String(item.productName ?? "Ürün").trim() || "Ürün";
  const quantity = Number(item.quantity ?? 1);
  return [
    {
      name,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
      sku: lineSku(item),
      barcode: String(item.barcode ?? "").trim(),
      color: String(item.productColor ?? "").trim(),
      variant: String(item.productSize ?? "").trim(),
      imageUrl: lineImage(item),
    },
  ];
}

function moneyTry(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function packageTotalTry(row: Record<string, unknown>, lines: unknown[]): number | null {
  const direct = [
    row.totalPrice,
    row.packageTotalPrice,
    row.grossAmount,
    row.totalAmount,
    row.packageAmount,
  ];
  for (const value of direct) {
    const hit = moneyTry(value);
    if (hit != null) return hit;
  }
  let sum = 0;
  let any = false;
  for (const line of lines) {
    const item = asRecord(line);
    if (!item) continue;
    const qty = Number(item.quantity ?? 1);
    const unit =
      moneyTry(item.price) ??
      moneyTry(item.amount) ??
      moneyTry(item.lineTotalPrice) ??
      moneyTry(item.vatBaseAmount);
    if (unit == null) continue;
    any = true;
    sum += unit * (Number.isFinite(qty) && qty > 0 ? qty : 1);
  }
  return any ? Math.round(sum * 100) / 100 : null;
}

export function mapShipmentPackage(
  raw: unknown,
  options?: { expressOnly?: boolean },
): ExpressPackage | null {
  const row = asRecord(raw);
  if (!row) return null;

  const packageId = trackingNumberFromJsonValue(
    row.shipmentPackageId ?? row.id,
  );
  const orderNumber = trackingNumberFromJsonValue(row.orderNumber);
  if (!packageId || !orderNumber) return null;

  const cargoProviderName = String(row.cargoProviderName ?? "").trim();
  const expressOnly = options?.expressOnly !== false;
  if (expressOnly && !isTrendyolExpress(cargoProviderName)) return null;

  const linesRaw = Array.isArray(row.lines) ? row.lines : [];
  const items = linesRaw.flatMap(mapLine);
  const invoiceStatus = String(row.invoiceStatus ?? "").trim() || null;
  const invoiceLink = String(row.invoiceLink ?? "").trim() || null;

  return {
    packageId,
    orderNumber,
    items,
    cargoTrackingNumber: trackingNumberFromJsonValue(row.cargoTrackingNumber),
    cargoProviderName,
    trendyolStatus: String(row.status ?? ""),
    orderDate: orderDateIso(row),
    origin: "trendyol",
    lastDispatchAt: verifiedTimestampIso(row.agreedDeliveryDate),
    buyerName: buyerNameFromShipment(row),
    buyerAddressLine: buyerAddressLineFromShipment(row),
    invoiceStatus,
    invoiceLink,
    totalPriceTry: packageTotalTry(row, linesRaw),
  };
}

function mapPayload(payload: unknown, expressOnly: boolean): ExpressPackage[] {
  const root = asRecord(payload);
  const content = root && Array.isArray(root.content) ? root.content : [];
  const mapped: ExpressPackage[] = [];
  const seen = new Set<string>();
  for (const row of content) {
    const pkg = mapShipmentPackage(row, { expressOnly });
    if (!pkg || seen.has(pkg.packageId)) continue;
    seen.add(pkg.packageId);
    mapped.push(pkg);
  }
  return mapped;
}

export function mapShipmentPackagesPayload(payload: unknown): ExpressPackage[] {
  return mapPayload(payload, true);
}

export function mapAllShipmentPackagesPayload(payload: unknown): ExpressPackage[] {
  return mapPayload(payload, false);
}
