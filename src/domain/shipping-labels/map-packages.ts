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
