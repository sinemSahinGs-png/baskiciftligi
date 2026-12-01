import type { FilamentRateKind } from "@/domain/workshop-stock/costing";
import type {
  Filament,
  FilamentPurchaseLot,
  StockMovement,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";

function availableGrams(filament: Filament): number {
  return Math.max(0, filament.sealedSpools) * Math.max(1, filament.gramsPerSealedSpool || 1000) +
    Math.max(0, filament.openGrams);
}

export const FILAMENT_OPENING_IMPORT_ID = "opening-filament-2026-12-01";
export const OPENING_SPOOL_GRAMS = 1000;

export type OpeningFilamentLot = {
  id: string;
  label: string;
  sealedSpools: number;
  totalTry: number;
  note?: string;
};

export type OpeningFilamentLine = {
  seedId: string;
  brand: string;
  productLine: string;
  material: string;
  colorName: string;
  colorHex: string;
  sealedSpools: number;
  gramsPerSealedSpool: number;
  openGrams: number;
  purchaseTotalTry: number;
  rateKind: FilamentRateKind;
  spoolSku: string;
  lots: OpeningFilamentLot[];
};

export const FILAMENT_OPENING_PACK: OpeningFilamentLine[] = [
  {
    seedId: "filamer-metalik-pla-siyah",
    brand: "Filamer",
    productLine: "Metalik",
    material: "PLA",
    colorName: "Siyah",
    colorHex: "#1a1a1a",
    sealedSpools: 2,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 998,
    rateKind: "solid",
    spoolSku: "FILAMER-METALIK-PLA-SIYAH",
    lots: [
      {
        id: "filamer-metalik-siyah-2",
        label: "Filamer Metalik PLA Siyah · 2 makara",
        sealedSpools: 2,
        totalTry: 998,
      },
    ],
  },
  {
    seedId: "rhinolab-matte-pla-siyah",
    brand: "RhinoLab",
    productLine: "Matte",
    material: "PLA",
    colorName: "Siyah",
    colorHex: "#111111",
    sealedSpools: 6,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 3576,
    rateKind: "solid",
    spoolSku: "RHINOLAB-MATTE-PLA-SIYAH",
    lots: [
      {
        id: "rhinolab-matte-siyah-2",
        label: "RhinoLab Matte PLA Siyah · 2 × 596,00 TL",
        sealedSpools: 2,
        totalTry: 1192,
        note: "2 × 596,00 TRY",
      },
      {
        id: "rhinolab-matte-siyah-4",
        label: "RhinoLab Matte PLA Siyah · 4 × 596,00 TL",
        sealedSpools: 4,
        totalTry: 2384,
        note: "4 × 596,00 TRY",
      },
    ],
  },
  {
    seedId: "rhinolab-premium-hs-pla-plus-kahverengi",
    brand: "RhinoLab",
    productLine: "Premium Hyper Speed",
    material: "PLA+",
    colorName: "Kahverengi",
    colorHex: "#6b3f2a",
    sealedSpools: 5,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 2692.34,
    rateKind: "solid",
    spoolSku: "RHINOLAB-PREMIUM-HS-PLA-PLUS-KAHVE",
    lots: [
      {
        id: "rhinolab-premium-kahve-5",
        label: "RhinoLab Premium Hyper Speed PLA+ Kahverengi · 5 makara",
        sealedSpools: 5,
        totalTry: 2692.34,
        note: "Ekran birim 538,47 TL; satır toplamı 2.692,34 TL esas alınır",
      },
    ],
  },
  {
    seedId: "rhinolab-matte-pla-beyaz",
    brand: "RhinoLab",
    productLine: "Matte",
    material: "PLA",
    colorName: "Beyaz",
    colorHex: "#f4f7f7",
    sealedSpools: 2,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 1192,
    rateKind: "solid",
    spoolSku: "RHINOLAB-MATTE-PLA-BEYAZ",
    lots: [
      {
        id: "rhinolab-matte-beyaz-2",
        label: "RhinoLab Matte PLA Beyaz · 2 makara",
        sealedSpools: 2,
        totalTry: 1192,
      },
    ],
  },
  {
    seedId: "apex3d-rainbow-pla-peach-blush",
    brand: "Apex3D",
    productLine: "Rainbow",
    material: "PLA",
    colorName: "Peach Blush",
    colorHex: "#f5c6b8",
    sealedSpools: 1,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 669.51,
    rateKind: "gradient",
    spoolSku: "APEX3D-RAINBOW-PLA-PEACH-BLUSH",
    lots: [
      {
        id: "apex-peach-1",
        label: "Apex3D Rainbow PLA Peach Blush · 1 makara",
        sealedSpools: 1,
        totalTry: 669.51,
      },
    ],
  },
  {
    seedId: "filamer-hyper-premium-pla-plus-haki",
    brand: "Filamer",
    productLine: "Hyper Premium",
    material: "PLA+",
    colorName: "Haki Yeşil",
    colorHex: "#6b7a3a",
    sealedSpools: 1,
    gramsPerSealedSpool: OPENING_SPOOL_GRAMS,
    openGrams: 0,
    purchaseTotalTry: 499,
    rateKind: "solid",
    spoolSku: "FILAMER-HYPER-PREMIUM-PLA-PLUS-HAKI",
    lots: [
      {
        id: "filamer-haki-1",
        label: "Filamer Hyper Premium PLA+ Haki Yeşil · 1 makara",
        sealedSpools: 1,
        totalTry: 499,
      },
    ],
  },
];

export type OpeningFilamentReport = {
  importId: string;
  applied: boolean;
  skippedDuplicate: boolean;
  totals: { sealedSpools: number; grams: number; purchaseTry: number };
  appliedRows: Array<{
    seedId: string;
    filamentId: string;
    label: string;
    previousGrams: number;
    nextGrams: number;
    costPerGramTry: number;
  }>;
  zeroedOutside: Array<{ filamentId: string; label: string; previousGrams: number }>;
  unresolved: Array<{ filamentId: string; label: string; reason: string }>;
};

function norm(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

export function costPerGramFromPurchase(
  purchaseTotalTry: number,
  sealedSpools: number,
  gramsPerSealedSpool: number,
): number {
  const grams = sealedSpools * gramsPerSealedSpool;
  if (grams <= 0) return 0;
  return purchaseTotalTry / grams;
}

export function filamentDisplayLabel(filament: Pick<Filament, "brand" | "productLine" | "material" | "colorName">): string {
  return [filament.brand, filament.productLine, filament.material, filament.colorName]
    .filter(Boolean)
    .join(" · ");
}

function matchOpeningLine(filaments: Filament[], line: OpeningFilamentLine): Filament | null {
  const exact = filaments.filter(
    (item) =>
      norm(item.brand ?? "") === norm(line.brand) &&
      norm(item.productLine ?? "") === norm(line.productLine) &&
      norm(item.material) === norm(line.material) &&
      norm(item.colorName) === norm(line.colorName),
  );
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) return null;

  const bySku = filaments.filter((item) => norm(item.spoolSku) === norm(line.spoolSku));
  if (bySku.length === 1) return bySku[0]!;
  return null;
}

function ambiguousCandidates(filaments: Filament[], line: OpeningFilamentLine): Filament[] {
  return filaments.filter(
    (item) =>
      norm(item.colorName) === norm(line.colorName) &&
      norm(item.material).replace("+", "") === norm(line.material).replace("+", ""),
  );
}

function movement(
  partial: Omit<StockMovement, "id" | "at"> & { id?: string; at?: string },
): StockMovement {
  return {
    id: partial.id ?? crypto.randomUUID(),
    at: partial.at ?? new Date().toISOString(),
    kind: partial.kind,
    targetId: partial.targetId,
    delta: partial.delta,
    reason: partial.reason,
    note: partial.note,
    packageId: partial.packageId,
    runId: partial.runId,
    previousGrams: partial.previousGrams,
    nextGrams: partial.nextGrams,
    costPerGramTry: partial.costPerGramTry,
    openingImportId: partial.openingImportId,
  };
}

function toLots(line: OpeningFilamentLine): FilamentPurchaseLot[] {
  return line.lots.map((lot) => ({
    id: lot.id,
    label: lot.label,
    sealedSpools: lot.sealedSpools,
    totalTry: lot.totalTry,
    currency: "TRY" as const,
    note: lot.note,
  }));
}

function buildFilamentFromLine(line: OpeningFilamentLine, id: string): Filament {
  const costPerGramTry = costPerGramFromPurchase(
    line.purchaseTotalTry,
    line.sealedSpools,
    line.gramsPerSealedSpool,
  );
  return {
    id,
    brand: line.brand,
    productLine: line.productLine,
    material: line.material,
    colorName: line.colorName,
    colorHex: line.colorHex,
    spoolSku: line.spoolSku,
    grams: line.sealedSpools * line.gramsPerSealedSpool + line.openGrams,
    sealedSpools: line.sealedSpools,
    gramsPerSealedSpool: line.gramsPerSealedSpool,
    openGrams: line.openGrams,
    openCapacityGrams: null,
    rateKind: line.rateKind,
    purchaseTotalTry: line.purchaseTotalTry,
    purchaseCurrency: "TRY",
    costPerGramTry,
    purchaseLots: toLots(line),
  };
}

/**
 * Apply opening filament recount. Idempotent on importId.
 * Does not touch packaging or finished product balances.
 */
export function applyOpeningFilamentCount(
  state: WorkshopStockState,
  pack: OpeningFilamentLine[] = FILAMENT_OPENING_PACK,
  importId = FILAMENT_OPENING_IMPORT_ID,
): { state: WorkshopStockState; report: OpeningFilamentReport } {
  const totals = pack.reduce(
    (acc, line) => ({
      sealedSpools: acc.sealedSpools + line.sealedSpools,
      grams: acc.grams + line.sealedSpools * line.gramsPerSealedSpool + line.openGrams,
      purchaseTry: acc.purchaseTry + line.purchaseTotalTry,
    }),
    { sealedSpools: 0, grams: 0, purchaseTry: 0 },
  );

  const emptyReport = (extra: Partial<OpeningFilamentReport> = {}): OpeningFilamentReport => ({
    importId,
    applied: false,
    skippedDuplicate: false,
    totals,
    appliedRows: [],
    zeroedOutside: [],
    unresolved: [],
    ...extra,
  });

  if ((state.appliedOpeningImports ?? []).includes(importId)) {
    return {
      state,
      report: emptyReport({ skippedDuplicate: true }),
    };
  }

  let filaments = [...state.filaments];
  const movements: StockMovement[] = [];
  const appliedRows: OpeningFilamentReport["appliedRows"] = [];
  const unresolved: OpeningFilamentReport["unresolved"] = [];
  const matchedIds = new Set<string>();

  for (const line of pack) {
    const hit = matchOpeningLine(filaments, line);
    if (!hit) {
      const ambiguous = ambiguousCandidates(filaments, line).filter((item) => !matchedIds.has(item.id));
      if (ambiguous.length > 0) {
        for (const item of ambiguous) {
          unresolved.push({
            filamentId: item.id,
            label: filamentDisplayLabel(item) || item.colorName,
            reason: `${line.brand} ${line.productLine} ${line.colorName} için güvenilir eşleşme yok — inceleyin`,
          });
        }
      }
      const created = buildFilamentFromLine(line, crypto.randomUUID());
      filaments.push(created);
      matchedIds.add(created.id);
      movements.push(
        movement({
          kind: "filament",
          targetId: created.id,
          delta: created.grams,
          reason: "count",
          note: `Açılış sayımı · ${filamentDisplayLabel(created)} · 0 → ${created.grams} g`,
          previousGrams: 0,
          nextGrams: created.grams,
          costPerGramTry: created.costPerGramTry,
          openingImportId: importId,
        }),
      );
      appliedRows.push({
        seedId: line.seedId,
        filamentId: created.id,
        label: filamentDisplayLabel(created),
        previousGrams: 0,
        nextGrams: created.grams,
        costPerGramTry: created.costPerGramTry ?? 0,
      });
      continue;
    }

    const previousGrams = availableGrams(hit);
    const next = buildFilamentFromLine(line, hit.id);
    filaments = filaments.map((item) => (item.id === hit.id ? next : item));
    matchedIds.add(hit.id);
    const delta = next.grams - previousGrams;
    movements.push(
      movement({
        kind: "filament",
        targetId: hit.id,
        delta,
        reason: "count",
        note: `Açılış sayımı · ${filamentDisplayLabel(next)} · ${previousGrams} → ${next.grams} g`,
        previousGrams,
        nextGrams: next.grams,
        costPerGramTry: next.costPerGramTry,
        openingImportId: importId,
      }),
    );
    appliedRows.push({
      seedId: line.seedId,
      filamentId: hit.id,
      label: filamentDisplayLabel(next),
      previousGrams,
      nextGrams: next.grams,
      costPerGramTry: next.costPerGramTry ?? 0,
    });
  }

  const zeroedOutside: OpeningFilamentReport["zeroedOutside"] = [];
  filaments = filaments.map((item) => {
    if (matchedIds.has(item.id)) return item;
    const previousGrams = availableGrams(item);
    if (previousGrams <= 0) return item;
    // Outside opening list: audited zero, keep identity for recipe links.
    zeroedOutside.push({
      filamentId: item.id,
      label: filamentDisplayLabel(item) || item.colorName,
      previousGrams,
    });
    unresolved.push({
      filamentId: item.id,
      label: filamentDisplayLabel(item) || item.colorName,
      reason: "Açılış listesinde yok — bakiye sıfırlandı, reçete bağlantısı korundu",
    });
    movements.push(
      movement({
        kind: "filament",
        targetId: item.id,
        delta: -previousGrams,
        reason: "adjust",
        note: `Açılış dışı bakiye sıfırlandı · ${previousGrams} → 0 g`,
        previousGrams,
        nextGrams: 0,
        openingImportId: importId,
      }),
    );
    return {
      ...item,
      sealedSpools: 0,
      openGrams: 0,
      grams: 0,
      openCapacityGrams: item.openCapacityGrams,
    };
  });

  return {
    state: {
      ...state,
      filaments,
      movements: [...movements, ...state.movements],
      appliedOpeningImports: [...(state.appliedOpeningImports ?? []), importId],
      filamentReviewIds: [...new Set([...(state.filamentReviewIds ?? []), ...unresolved.map((row) => row.filamentId)])],
    },
    report: {
      importId,
      applied: true,
      skippedDuplicate: false,
      totals,
      appliedRows,
      zeroedOutside,
      unresolved,
    },
  };
}
