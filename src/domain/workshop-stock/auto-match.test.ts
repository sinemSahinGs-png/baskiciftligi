import { describe, expect, it } from "vitest";

import { autoMatchWorkshopRecipes, normalizeColorToken } from "@/domain/workshop-stock/auto-match";
import { emptyCostConfig } from "@/domain/workshop-stock/costing";
import type { WorkshopStockState } from "@/domain/workshop-stock/types";

function baseState(partial: Partial<WorkshopStockState> = {}): WorkshopStockState {
  return {
    filaments: [
      {
        id: "fil-metalik-siyah",
        material: "PLA",
        colorName: "Siyah",
        colorHex: "#111",
        spoolSku: "FILAMER-MET-SIYAH",
        brand: "Filamer",
        productLine: "Metalik",
        grams: 1000,
        sealedSpools: 1,
        gramsPerSealedSpool: 1000,
        openGrams: 0,
        openCapacityGrams: null,
        costPerGramTry: 0.5,
      },
      {
        id: "fil-rhino-siyah",
        material: "PLA",
        colorName: "Siyah",
        colorHex: "#111",
        spoolSku: "RHINO-MATTE-SIYAH",
        brand: "RhinoLab",
        productLine: "Matte",
        grams: 1000,
        sealedSpools: 1,
        gramsPerSealedSpool: 1000,
        openGrams: 0,
        openCapacityGrams: null,
        costPerGramTry: 0.4,
      },
      {
        id: "fil-kahve",
        material: "PLA",
        colorName: "Kahverengi",
        colorHex: "#6b3",
        spoolSku: "BROWN",
        brand: "Filamer",
        grams: 2000,
        sealedSpools: 2,
        gramsPerSealedSpool: 1000,
        openGrams: 0,
        openCapacityGrams: null,
        costPerGramTry: 0.45,
      },
      {
        id: "fil-fildisi",
        material: "PLA",
        colorName: "Fildişi",
        colorHex: "#eee",
        spoolSku: "IVORY",
        brand: "Filamer",
        grams: 2000,
        sealedSpools: 2,
        gramsPerSealedSpool: 1000,
        openGrams: 0,
        openCapacityGrams: null,
        costPerGramTry: 0.45,
      },
      {
        id: "fil-legacy-kahve",
        material: "PLA",
        colorName: "Kahve",
        colorHex: "",
        spoolSku: "",
        grams: 0,
        sealedSpools: 0,
        gramsPerSealedSpool: 1000,
        openGrams: 0,
        openCapacityGrams: null,
      },
    ],
    supplies: [],
    recipes: [],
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

describe("autoMatchWorkshopRecipes", () => {
  it("normalizes Ivory/Black aliases", () => {
    expect(normalizeColorToken("Ivory")).toBe("fildisi");
    expect(normalizeColorToken("Black")).toBe("siyah");
    expect(normalizeColorToken("Fildişi")).toBe("fildisi");
  });

  it("keeps product match but requires filament choice for two black spools", () => {
    const state = baseState({
      recipeDrafts: [
        {
          seedId: "seed-black",
          label: "Siyah figür",
          status: "color_pending",
          matchSuggestions: [{ variantKey: "bc:111", label: "Siyah", reason: "barkod" }],
          components: [
            {
              id: "c1",
              label: "Gövde",
              role: "single",
              colorHint: "Siyah",
              grams: 40,
              minutes: null,
              filamentId: null,
              rateKind: "solid",
            },
          ],
          minutesPerUnit: null,
          historicalSellingPriceTl: null,
          historicalNotes: [],
          excludeActive: false,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const { state: next, report } = autoMatchWorkshopRecipes(state, [
      {
        variantKey: "bc:111",
        name: "Siyah figür",
        variantLabel: "Siyah",
        barcode: "111",
        sku: "BLK",
      },
    ]);
    const recipe = next.recipes.find((row) => row.variantKey === "bc:111");
    expect(recipe).toBeTruthy();
    expect(recipe?.components?.[0]?.filamentId).toBeNull();
    expect(report.alerts.some((row) => row.kind === "filament_choice")).toBe(true);
  });

  it("keeps Fil recipe conflict visible", () => {
    const state = baseState({
      recipes: [
        {
          variantKey: "bc:fil",
          label: "Fil set",
          lines: [
            { filamentId: "fil-kahve", gramsPerUnit: 40 },
            { filamentId: "fil-fildisi", gramsPerUnit: 12 },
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
              grams: 40,
              minutes: null,
              filamentId: "fil-kahve",
              rateKind: "solid",
            },
            {
              id: "b",
              label: "Küçük",
              role: "small",
              colorHint: "Fildişi",
              grams: 12,
              minutes: null,
              filamentId: "fil-fildisi",
              rateKind: "solid",
            },
          ],
          conflicts: [
            {
              field: "grams",
              existing: "40+12",
              incoming: "71+43",
              note: "Fil set çakışması",
            },
          ],
          mappingVerified: true,
          autoDeductEnabled: true,
          status: "ready",
        },
      ],
    });
    const { report } = autoMatchWorkshopRecipes(state, [
      {
        variantKey: "bc:fil",
        name: "Fil",
        variantLabel: "Kahverengi · Fildişi",
        barcode: "fil",
        sku: "FIL",
      },
    ]);
    expect(report.alerts.some((row) => row.kind === "recipe_conflict")).toBe(true);
    expect(state.recipes[0]!.components?.[0]?.grams).toBe(40);
  });

  it("does not invent missing grams", () => {
    const state = baseState({
      recipeDrafts: [
        {
          seedId: "seed-key",
          label: "Anahtarlık",
          status: "recipe_missing",
          matchSuggestions: [{ variantKey: "bc:key", label: "Anahtarlık", reason: "sku" }],
          components: [
            {
              id: "c1",
              label: "Parça",
              role: "single",
              colorHint: "Siyah",
              grams: null,
              minutes: null,
              filamentId: null,
              rateKind: "solid",
            },
          ],
          minutesPerUnit: null,
          historicalSellingPriceTl: null,
          historicalNotes: [],
          excludeActive: false,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const { state: next, report } = autoMatchWorkshopRecipes(state, [
      {
        variantKey: "bc:key",
        name: "Anahtarlık",
        variantLabel: "Siyah",
        barcode: "key",
        sku: "KEY",
      },
    ]);
    expect(next.recipes.some((row) => row.variantKey === "bc:key")).toBe(false);
    expect(report.alerts.some((row) => row.kind === "grams_missing")).toBe(true);
  });
});
