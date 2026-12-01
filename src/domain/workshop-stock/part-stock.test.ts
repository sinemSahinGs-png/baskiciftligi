import { describe, expect, it } from "vitest";

import { adjustPartStock, emptyWorkshopStock, upsertProductRecipe } from "@/domain/workshop-stock/logic";
import type { ProductRecipe } from "@/domain/workshop-stock/types";

const dualRecipe: ProductRecipe = {
  variantKey: "fil-test",
  label: "Fil ikili",
  lines: [
    { filamentId: "octo-pla-fildisi", gramsPerUnit: 71 },
    { filamentId: "octo-pla-kahverengi", gramsPerUnit: 43 },
  ],
  minutesPerUnit: null,
  unitsPerPlate: null,
  minutesPerPlate: null,
  mappingVerified: true,
  autoDeductEnabled: true,
  status: "ready",
  components: [
    {
      id: "large",
      label: "Büyük",
      role: "large",
      colorHint: "Fildişi",
      grams: 71,
      minutes: null,
      filamentId: "octo-pla-fildisi",
      rateKind: "solid",
    },
    {
      id: "small",
      label: "Küçük",
      role: "small",
      colorHint: "Kahverengi",
      grams: 43,
      minutes: null,
      filamentId: "octo-pla-kahverengi",
      rateKind: "solid",
    },
  ],
};

describe("adjustPartStock", () => {
  it("keeps unfinished parts until both sides exist, then completes one finished unit", () => {
    let state = emptyWorkshopStock();
    state = upsertProductRecipe(state, dualRecipe);
    state = {
      ...state,
      filaments: [
        {
          id: "octo-pla-fildisi",
          material: "PLA",
          colorName: "Fildişi",
          colorHex: "#f3e6c8",
          spoolSku: "A",
          sealedSpools: 2,
          gramsPerSealedSpool: 1000,
          openGrams: 0,
          openCapacityGrams: null,
          grams: 2000,
        },
        {
          id: "octo-pla-kahverengi",
          material: "PLA",
          colorName: "Kahverengi",
          colorHex: "#6b3f2a",
          spoolSku: "B",
          sealedSpools: 2,
          gramsPerSealedSpool: 1000,
          openGrams: 0,
          openCapacityGrams: null,
          grams: 2000,
        },
      ],
    };

    const onlyLarge = adjustPartStock(state, {
      variantKey: "fil-test",
      componentId: "large",
      delta: 1,
    });
    expect(onlyLarge.error).toBeNull();
    expect(onlyLarge.completed).toBe(0);
    expect(onlyLarge.state.finishedByVariant["fil-test"] ?? 0).toBe(0);
    expect(onlyLarge.state.partStockByVariant["fil-test"]?.large).toBe(1);

    const both = adjustPartStock(onlyLarge.state, {
      variantKey: "fil-test",
      componentId: "small",
      delta: 1,
    });
    expect(both.error).toBeNull();
    expect(both.completed).toBe(1);
    expect(both.state.finishedByVariant["fil-test"]).toBe(1);
    expect(both.state.partStockByVariant["fil-test"]?.large ?? 0).toBe(0);
    expect(both.state.partStockByVariant["fil-test"]?.small ?? 0).toBe(0);
  });
});
