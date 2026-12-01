import { describe, expect, it } from "vitest";

import { recipeReferenceFilamentCost } from "@/domain/workshop-stock/import-recipes";
import { emptyCostConfig } from "@/domain/workshop-stock/costing";
import { emptyWorkshopStock, upsertFilament } from "@/domain/workshop-stock/logic";
import {
  FILAMENT_OPENING_IMPORT_ID,
  FILAMENT_OPENING_PACK,
  applyOpeningFilamentCount,
  costPerGramFromPurchase,
} from "@/domain/workshop-stock/opening-filament";

describe("opening filament count", () => {
  it("matches expected totals and per-gram costs", () => {
    const totals = FILAMENT_OPENING_PACK.reduce(
      (acc, line) => ({
        sealed: acc.sealed + line.sealedSpools,
        grams: acc.grams + line.sealedSpools * line.gramsPerSealedSpool,
        try: acc.try + line.purchaseTotalTry,
      }),
      { sealed: 0, grams: 0, try: 0 },
    );
    expect(totals.sealed).toBe(17);
    expect(totals.grams).toBe(17_000);
    expect(Number(totals.try.toFixed(2))).toBe(9626.85);

    expect(costPerGramFromPurchase(998, 2, 1000)).toBe(0.499);
    expect(costPerGramFromPurchase(3576, 6, 1000)).toBe(0.596);
    expect(costPerGramFromPurchase(2692.34, 5, 1000)).toBeCloseTo(0.538468, 6);
    expect(costPerGramFromPurchase(1192, 2, 1000)).toBe(0.596);
    expect(costPerGramFromPurchase(669.51, 1, 1000)).toBeCloseTo(0.66951, 5);
    expect(costPerGramFromPurchase(499, 1, 1000)).toBe(0.499);
  });

  it("keeps Filamer and RhinoLab black filaments separate and preserves RhinoLab lots", () => {
    const first = applyOpeningFilamentCount(emptyWorkshopStock());
    const blacks = first.state.filaments.filter((item) => item.colorName === "Siyah");
    expect(blacks).toHaveLength(2);
    expect(blacks.map((item) => item.brand).sort()).toEqual(["Filamer", "RhinoLab"]);
    const rhino = blacks.find((item) => item.brand === "RhinoLab")!;
    expect(rhino.sealedSpools).toBe(6);
    expect(rhino.purchaseTotalTry).toBe(3576);
    expect(rhino.purchaseLots).toHaveLength(2);
    expect(rhino.purchaseLots?.map((lot) => lot.sealedSpools).sort()).toEqual([2, 4]);
    expect(rhino.purchaseLots?.reduce((sum, lot) => sum + lot.totalTry, 0)).toBe(3576);
  });

  it("uses brown line total as cost basis", () => {
    const state = applyOpeningFilamentCount(emptyWorkshopStock()).state;
    const brown = state.filaments.find((item) => item.colorName === "Kahverengi")!;
    expect(brown.purchaseTotalTry).toBe(2692.34);
    expect(brown.costPerGramTry).toBeCloseTo(0.538468, 6);
    expect(brown.sealedSpools).toBe(5);
  });

  it("calculates multi-color product cost from linked purchase rates", () => {
    const state = applyOpeningFilamentCount(emptyWorkshopStock()).state;
    const haki = state.filaments.find((item) => item.colorName === "Haki Yeşil")!;
    const beyaz = state.filaments.find((item) => item.colorName === "Beyaz")!;
    const cost = recipeReferenceFilamentCost(
      {
        variantKey: "bc:tree",
        label: "Çam",
        lines: [
          { filamentId: haki.id, gramsPerUnit: 80 },
          { filamentId: beyaz.id, gramsPerUnit: 58 },
        ],
        minutesPerUnit: 330,
        unitsPerPlate: null,
        minutesPerPlate: null,
        components: [
          {
            id: "khaki-pair",
            label: "İki haki ağaç",
            role: "pair",
            colorHint: "Haki Yeşil",
            grams: 80,
            minutes: 180,
            filamentId: haki.id,
            rateKind: "solid",
          },
          {
            id: "white-pair",
            label: "İki beyaz ağaç",
            role: "pair",
            colorHint: "Beyaz",
            grams: 58,
            minutes: 150,
            filamentId: beyaz.id,
            rateKind: "solid",
          },
        ],
        mappingVerified: true,
        autoDeductEnabled: true,
        status: "ready",
      },
      emptyCostConfig(),
      state.filaments,
    );
    expect(cost.totalTry).toBe(74.49);
    expect(cost.estimated).toBe(false);
    expect(80 * 0.499 + 58 * 0.596).toBeCloseTo(74.488, 3);
  });

  it("does not double stock or overwrite later consumption on re-import", () => {
    let state = emptyWorkshopStock();
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Kahve",
      spoolSku: "OLD-KHV",
      grams: 460,
      mode: "add",
    });
    const first = applyOpeningFilamentCount(state);
    expect(first.report.applied).toBe(true);
    expect(first.report.totals.sealedSpools).toBe(17);
    expect(first.report.zeroedOutside.some((row) => row.label.includes("Kahve"))).toBe(true);

    // Simulate later consumption on RhinoLab black
    const rhinoId = first.state.filaments.find(
      (item) => item.brand === "RhinoLab" && item.colorName === "Siyah",
    )!.id;
    state = {
      ...first.state,
      filaments: first.state.filaments.map((item) =>
        item.id === rhinoId
          ? { ...item, sealedSpools: 5, openGrams: 0, grams: 5000 }
          : item,
      ),
    };

    const second = applyOpeningFilamentCount(state);
    expect(second.report.skippedDuplicate).toBe(true);
    expect(second.state.appliedOpeningImports).toContain(FILAMENT_OPENING_IMPORT_ID);
    const rhinoAfter = second.state.filaments.find((item) => item.id === rhinoId)!;
    expect(rhinoAfter.grams).toBe(5000);
    expect(rhinoAfter.sealedSpools).toBe(5);
  });

  it("keeps Beyaz separate from Fildişi and Peach Blush from other gradients", () => {
    let state = emptyWorkshopStock();
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Fildişi",
      spoolSku: "OLD-FIL",
      grams: 488,
      mode: "add",
    });
    const result = applyOpeningFilamentCount(state);
    expect(result.state.filaments.some((item) => item.colorName === "Beyaz" && item.sealedSpools === 2)).toBe(
      true,
    );
    expect(
      result.state.filaments.some(
        (item) => item.colorName === "Fildişi" && item.grams === 0 && item.id,
      ),
    ).toBe(true);
    expect(
      result.state.filaments.filter((item) => item.colorName === "Peach Blush"),
    ).toHaveLength(1);
  });
});
