import type { PrepLine } from "@/domain/shipping-labels/prep";

export type KitContentPart = {
  barcode: string;
  name: string;
  shortName: string;
  color: string;
  /** Pieces of this part per 1 kit sale. */
  quantity: number;
};

export type KitContents = {
  /** Match on barcode / sku (case-insensitive). */
  matchKeys: string[];
  label: string;
  parts: KitContentPart[];
};

/**
 * Assembled marketplace kits that Trendyol sends as qty×1 but pack as many pieces.
 * Packing tally / prep demand expands these into component rows.
 */
export const KIT_CONTENTS: KitContents[] = [
  {
    matchKeys: ["bc-yb-3lu-002", "bc_yb_3lu_002", "yb-3lu-002"],
    label: "Yılbaşı Anahtarlık 36'lı · Kahverengi",
    parts: [
      {
        barcode: "YKA-01-GYK",
        name: "Geyik Anahtarlık",
        shortName: "Geyik",
        color: "Kahverengi",
        quantity: 12,
      },
      {
        barcode: "YKA-01-NOEL",
        name: "Noel Baba Anahtarlık",
        shortName: "Noel Baba",
        color: "Kahverengi",
        quantity: 12,
      },
      {
        barcode: "YKA-01-KRBY",
        name: "Kurabiye Adam Anahtarlık",
        shortName: "Kurabiye",
        color: "Kahverengi",
        quantity: 12,
      },
    ],
  },
];

function normalizeKey(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR");
}

function matchesYilbasi36KitName(name: string) {
  const normalized = normalizeKey(name);
  if (!normalized) return false;
  if (/36\s*'?lı|36li|36’lı/.test(normalized) && /yılbaşı|yilbasi|anahtarlık|anahtarlik/.test(normalized)) {
    return true;
  }
  // Short display titles from Trendyol/prep (“Yılbaşı · Kahverengi”).
  return /yılbaşı|yilbasi/.test(normalized) && /kahverengi/.test(normalized);
}

export function findKitContents(line: Pick<PrepLine, "barcode" | "sku" | "name">): KitContents | null {
  const keys = [line.barcode, line.sku]
    .map((value) => normalizeKey(value || ""))
    .filter(Boolean);
  for (const kit of KIT_CONTENTS) {
    if (kit.matchKeys.some((key) => keys.includes(normalizeKey(key)))) return kit;
  }
  if (matchesYilbasi36KitName(line.name || "")) {
    return KIT_CONTENTS[0] ?? null;
  }
  return null;
}

/** Expand kit sale lines into piece lines for packing demand. Non-kits pass through. */
export function expandPrepLinesForPacking(items: PrepLine[]): PrepLine[] {
  const out: PrepLine[] = [];
  for (const item of items) {
    const kit = findKitContents(item);
    const saleQty = Math.max(1, item.quantity || 1);
    if (!kit) {
      out.push(item);
      continue;
    }
    for (const part of kit.parts) {
      out.push({
        ...item,
        name: part.name,
        shortName: part.shortName,
        barcode: part.barcode,
        sku: part.barcode,
        color: part.color || item.color,
        variant: part.color || item.variant,
        quantity: part.quantity * saleQty,
      });
    }
  }
  return out;
}

export function kitPieceTotal(kit: KitContents): number {
  return kit.parts.reduce((sum, part) => sum + part.quantity, 0);
}
