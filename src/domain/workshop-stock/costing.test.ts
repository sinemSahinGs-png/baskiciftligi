import { describe, expect, it } from "vitest";

import {
  calculateRemainingAmount,
  filamentCostFromGrams,
  november26SampleBreakdown,
  projectedRemainingFromTurnover,
  SOLID_PLA_RATE_TL_PER_G,
  GRADIENT_PLA_RATE_TL_PER_G,
} from "@/domain/workshop-stock/costing";

describe("workshop costing", () => {
  it("uses solid and gradient reference rates", () => {
    expect(filamentCostFromGrams(71, "solid")).toBe(39.05);
    expect(filamentCostFromGrams(43, "solid")).toBe(23.65);
    expect(filamentCostFromGrams(114, "solid")).toBe(62.7);
    expect(filamentCostFromGrams(68, "gradient")).toBe(49.64);
    expect(SOLID_PLA_RATE_TL_PER_G).toBe(0.55);
    expect(GRADIENT_PLA_RATE_TL_PER_G).toBe(0.73);
  });

  it("returns the 26 November sample remaining amount and turnover projection", () => {
    const sample = november26SampleBreakdown();
    expect(sample.remainingTl).toBe(80.04);
    expect(sample.commissionTl).toBe(7.96);
    expect(projectedRemainingFromTurnover(120_000, sample)).toBe(48265);

    const manual = calculateRemainingAmount({
      postDiscountPriceTl: 199,
      filamentCostTl: 50,
      packagingTl: 5,
      shippingTl: 43,
      commissionRate: 0.04,
      fixedDeductionsTl: 13,
    });
    expect(manual.remainingTl).toBe(80.04);
  });

  it("keeps null grams distinct from zero", () => {
    expect(filamentCostFromGrams(null, "solid")).toBeNull();
    expect(filamentCostFromGrams(0, "solid")).toBe(0);
  });
});
