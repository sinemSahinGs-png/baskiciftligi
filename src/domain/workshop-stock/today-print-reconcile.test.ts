import { describe, expect, it } from "vitest";

import { reconcileTodaysPrintedFilament } from "@/domain/workshop-stock/today-print-reconcile";
import { emptyCostConfig } from "@/domain/workshop-stock/costing";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import type { WorkshopStockState } from "@/domain/workshop-stock/types";

const DAY = "2026-12-01T12:00:00+03:00";
const NOW = Date.parse(DAY);

function filament(id: string, grams: number, cost = 0.5) {
  return {
    id,
    material: "PLA",
    colorName: id.includes("brown") ? "Kahverengi" : id.includes("ivory") ? "Fildişi" : "Siyah",
    colorHex: "",
    spoolSku: id,
    brand: "Test",
    grams,
    sealedSpools: Math.floor(grams / 1000),
    gramsPerSealedSpool: 1000,
    openGrams: grams % 1000,
    openCapacityGrams: 1000,
    costPerGramTry: cost,
  };
}

function state(partial: Partial<WorkshopStockState> = {}): WorkshopStockState {
  return {
    filaments: [
      filament("brown", 5000),
      filament("ivory", 5000),
      filament("black-a", 100),
      filament("black-b", 5000),
    ],
    supplies: [],
    recipes: [
      {
        variantKey: "bc:set",
        label: "Fil set",
        lines: [
          { filamentId: "brown", gramsPerUnit: 71 },
          { filamentId: "ivory", gramsPerUnit: 43 },
        ],
        minutesPerUnit: null,
        unitsPerPlate: null,
        minutesPerPlate: null,
        components: [
          {
            id: "a",
            label: "Büyük",
            role: "large",
            colorHint: "Kahverengi",
            grams: 71,
            minutes: null,
            filamentId: "brown",
            rateKind: "solid",
          },
          {
            id: "b",
            label: "Küçük",
            role: "small",
            colorHint: "Fildişi",
            grams: 43,
            minutes: null,
            filamentId: "ivory",
            rateKind: "solid",
          },
        ],
        mappingVerified: true,
        autoDeductEnabled: true,
        status: "ready",
      },
      {
        variantKey: "bc:duo",
        label: "Çift renk",
        lines: [
          { filamentId: "black-a", gramsPerUnit: 80 },
          { filamentId: "brown", gramsPerUnit: 20 },
        ],
        minutesPerUnit: null,
        unitsPerPlate: null,
        minutesPerPlate: null,
        components: [
          {
            id: "a",
            label: "A",
            role: "large",
            colorHint: "Siyah",
            grams: 80,
            minutes: null,
            filamentId: "black-a",
            rateKind: "solid",
          },
          {
            id: "b",
            label: "B",
            role: "small",
            colorHint: "Kahverengi",
            grams: 20,
            minutes: null,
            filamentId: "brown",
            rateKind: "solid",
          },
        ],
        mappingVerified: true,
        autoDeductEnabled: true,
        status: "ready",
      },
    ],
    packagingRecipes: [],
    finishedByVariant: {},
    partStockByVariant: {},
    movements: [],
    productionRuns: [],
    packedPackages: [],
    importedSeedIds: [],
    recipeDrafts: [],
    appliedOpeningImports: [],
    filamentReviewIds: [],
    costConfig: emptyCostConfig(),
    ...partial,
  };
}

function pkg(partial: Partial<PrepCard> & Pick<PrepCard, "packageId" | "items">): PrepCard {
  return {
    orderNumber: partial.orderNumber ?? "O-1",
    orderDate: partial.orderDate ?? DAY,
    cargoProvider: "",
    cargoTrackingNumber: "",
    trendyolStatus: "Picking",
    warehouseLabel: "",
    urgency: "normal",
    missing: false,
    ...partial,
  } as PrepCard;
}

describe("reconcileTodaysPrintedFilament", () => {
  it("deducts canceled-safe quantities and stays idempotent", () => {
    const packages = [
      pkg({
        packageId: "p1",
        items: [
          {
            name: "Fil",
            quantity: 2,
            sku: "SET",
            barcode: "set",
            color: "",
            variant: "",
            imageUrl: "",
            shortName: "Fil",
            imageSource: "",
            imageMiss: "",
          },
        ],
      }),
    ];
    const first = reconcileTodaysPrintedFilament(state(), packages, NOW);
    expect(first.report.processed).toBe(1);
    expect(first.report.deductedByFilament.find((row) => row.filamentId === "brown")?.grams).toBe(142);
    const second = reconcileTodaysPrintedFilament(first.state, packages, NOW);
    expect(second.report.lines.every((line) => line.status === "skipped")).toBe(true);
    expect(second.state.filaments.find((row) => row.id === "brown")?.grams).toBe(
      first.state.filaments.find((row) => row.id === "brown")?.grams,
    );
  });

  it("leaves multi-color line pending when one filament is short", () => {
    const packages = [
      pkg({
        packageId: "p2",
        items: [
          {
            name: "Duo",
            quantity: 2,
            sku: "DUO",
            barcode: "duo",
            color: "",
            variant: "",
            imageUrl: "",
            shortName: "Duo",
            imageSource: "",
            imageMiss: "",
          },
        ],
      }),
    ];
    // black-a only has 100g; need 160g
    const result = reconcileTodaysPrintedFilament(state(), packages, NOW);
    const line = result.report.lines.find((row) => row.packageId === "p2");
    expect(line?.status).toBe("pending");
    expect(line?.reason).toMatch(/gereken 160 g/);
    expect(result.state.filaments.find((row) => row.id === "black-a")?.grams).toBe(100);
  });

  it("holds deductions when opening count is same Istanbul day", () => {
    const packages = [
      pkg({
        packageId: "p3",
        items: [
          {
            name: "Fil",
            quantity: 1,
            sku: "SET",
            barcode: "set",
            color: "",
            variant: "",
            imageUrl: "",
            shortName: "Fil",
            imageSource: "",
            imageMiss: "",
          },
        ],
      }),
    ];
    const blocked = reconcileTodaysPrintedFilament(
      state({
        appliedOpeningImports: ["opening-filament-2026-12-01"],
        movements: [
          {
            id: "m1",
            at: DAY,
            kind: "filament",
            targetId: "brown",
            delta: 1000,
            reason: "adjust",
            note: "opening",
            openingImportId: "opening-filament-2026-12-01",
          },
        ],
      }),
      packages,
      NOW,
    );
    expect(blocked.report.openingConflict).toBe(true);
    expect(blocked.report.pending).toBe(1);

    const applied = reconcileTodaysPrintedFilament(
      blocked.state,
      packages,
      NOW,
      { openingBaseline: "before_prints" },
    );
    expect(applied.report.openingConflict).toBe(false);
    expect(applied.report.processed).toBe(1);

    const reflected = reconcileTodaysPrintedFilament(
      state({
        appliedOpeningImports: ["opening-filament-2026-12-01"],
        movements: [
          {
            id: "m1",
            at: DAY,
            kind: "filament",
            targetId: "brown",
            delta: 1000,
            reason: "adjust",
            note: "opening",
            openingImportId: "opening-filament-2026-12-01",
          },
        ],
      }),
      packages,
      NOW,
      { openingBaseline: "after_prints" },
    );
    expect(reflected.report.processed).toBe(0);
    expect(reflected.report.lines.every((line) => line.status === "skipped")).toBe(true);
  });
});
