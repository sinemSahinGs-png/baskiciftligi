import type { PrepCard, PrepLine } from "@/domain/shipping-labels/prep";
import { expandPrepLinesForPacking } from "@/domain/shipping-labels/kit-contents";
import { deriveShortProductName, matchedColor } from "@/domain/shipping-labels/label-summary";

export type VariantTallyRow = {
  key: string;
  name: string;
  variantLabel: string;
  imageUrl: string;
  required: number;
  packageIds: string[];
  sample: PrepLine;
};

export function variantIdentity(line: PrepLine): string {
  const barcode = line.barcode.trim().toLocaleLowerCase("tr-TR");
  if (barcode) return `bc:${barcode}`;
  const sku = line.sku.trim().toLocaleLowerCase("tr-TR");
  if (sku) return `sku:${sku}`;
  const name = line.name.trim().toLocaleLowerCase("tr-TR");
  const color = line.color.trim().toLocaleLowerCase("tr-TR");
  const variant = line.variant.trim().toLocaleLowerCase("tr-TR");
  return `n:${name}|${color}|${variant}`;
}

export function variantDisplayName(line: PrepLine): string {
  return deriveShortProductName(line.name, line.shortName) || line.name.trim() || "Ürün";
}

export function variantLabel(line: PrepLine): string {
  return matchedColor(line) || line.variant.trim() || line.color.trim();
}

export function tallyFillPercent(counted: number, required: number): number {
  if (required <= 0) return 0;
  return Math.min(100, (counted / required) * 100);
}

export function packingQueueTotals(
  rows: Array<{ key: string; required: number }>,
  counts: Record<string, number>,
): { ready: number; missing: number } {
  let ready = 0;
  let missing = 0;
  for (const row of rows) {
    const counted = counts[row.key] ?? 0;
    ready += Math.min(counted, row.required);
    missing += Math.max(row.required - counted, 0);
  }
  return { ready, missing };
}

export function tallyRemainder(counted: number, required: number): {
  remaining: number;
  surplus: number;
  complete: boolean;
} {
  const remaining = Math.max(0, required - counted);
  const surplus = Math.max(0, counted - required);
  return { remaining, surplus, complete: required > 0 && counted >= required };
}

export function aggregatePickingVariants(packages: PrepCard[]): VariantTallyRow[] {
  const rows = new Map<string, VariantTallyRow>();
  for (const pkg of packages) {
    // Kargo hazır paketler paketleme ihtiyacına sayılmaz.
    if (pkg.cargoReady) continue;
    // Kits (e.g. Yılbaşı 36'lı) expand to piece demand for packing.
    for (const line of expandPrepLinesForPacking(pkg.items)) {
      const key = variantIdentity(line);
      const qty = Math.max(1, line.quantity || 1);
      const current = rows.get(key);
      if (current) {
        current.required += qty;
        if (!current.packageIds.includes(pkg.packageId)) {
          current.packageIds.push(pkg.packageId);
        }
        if (!current.imageUrl && line.imageUrl) current.imageUrl = line.imageUrl;
        continue;
      }
      rows.set(key, {
        key,
        name: variantDisplayName(line),
        variantLabel: variantLabel(line),
        imageUrl: line.imageUrl,
        required: qty,
        packageIds: [pkg.packageId],
        sample: line,
      });
    }
  }
  return [...rows.values()].sort((a, b) => {
    const name = a.name.localeCompare(b.name, "tr");
    if (name !== 0) return name;
    const variant = a.variantLabel.localeCompare(b.variantLabel, "tr");
    if (variant !== 0) return variant;
    return a.key.localeCompare(b.key, "en");
  });
}
