import type { PrepLine } from "@/domain/shipping-labels/prep";

/**
 * Dedicated capsule art lives in /public/images/admin/trendyol-products/
 * Name files by barcode or SKU, then register the same lowercase key here.
 * Keys must be the exact variant barcode or SKU — never a product title.
 *
 * Examples:
 *   OCTO-FIL-001-KHV.webp → "octo-fil-001-khv": "/images/admin/trendyol-products/OCTO-FIL-001-KHV.webp"
 */
export const CAPSULE_ART_BY_KEY: Record<string, string> = {};

function normalizeKey(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

export function dedicatedCapsuleSrc(line: Pick<PrepLine, "barcode" | "sku">): string | null {
  const keys = [line.barcode, line.sku].map(normalizeKey).filter(Boolean);
  for (const key of keys) {
    const mapped = CAPSULE_ART_BY_KEY[key];
    if (mapped) return mapped;
  }
  return null;
}

export function capsuleImageSrc(line: Pick<PrepLine, "barcode" | "sku">): string {
  return dedicatedCapsuleSrc(line) || "";
}

export function capsuleMatchKeys(line: Pick<PrepLine, "barcode" | "sku">): string[] {
  return [line.barcode, line.sku].map(normalizeKey).filter(Boolean);
}
