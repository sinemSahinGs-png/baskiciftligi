/** Filament reference rates (TL / g). Stored separately from recipes. */
export const SOLID_PLA_RATE_TL_PER_G = 0.55;
export const GRADIENT_PLA_RATE_TL_PER_G = 0.73;

export type FilamentRateKind = "solid" | "gradient";

export type WorkshopCostConfig = {
  solidPerGramTl: number;
  gradientPerGramTl: number;
  commissionRate: number;
  shippingTier: Array<{ id: string; label: string; maxPriceTl: number | null; shippingTl: number }>;
  packagingPerSaleTl: number;
  fixedDeductionsTl: number;
  /** Manual shipping fallback when tier missing. */
  manualShippingTl: number | null;
};

export type CostBreakdownInput = {
  postDiscountPriceTl: number;
  filamentCostTl: number;
  packagingTl: number;
  shippingTl: number;
  commissionRate: number;
  fixedDeductionsTl: number;
  shippingEstimated?: boolean;
};

export type CostBreakdown = {
  postDiscountPriceTl: number;
  filamentCostTl: number;
  packagingTl: number;
  shippingTl: number;
  commissionTl: number;
  fixedDeductionsTl: number;
  remainingTl: number;
  shippingEstimated: boolean;
  lines: Array<{ label: string; amountTl: number }>;
};

export function emptyCostConfig(): WorkshopCostConfig {
  return {
    solidPerGramTl: SOLID_PLA_RATE_TL_PER_G,
    gradientPerGramTl: GRADIENT_PLA_RATE_TL_PER_G,
    commissionRate: 0.04,
    shippingTier: [
      { id: "legacy-nov26", label: "26 Kasım örnek kademe", maxPriceTl: null, shippingTl: 43 },
    ],
    packagingPerSaleTl: 5,
    fixedDeductionsTl: 13,
    manualShippingTl: 43,
  };
}

export function hydrateCostConfig(raw: unknown): WorkshopCostConfig {
  const base = emptyCostConfig();
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Partial<WorkshopCostConfig>;
  return {
    solidPerGramTl:
      typeof row.solidPerGramTl === "number" && Number.isFinite(row.solidPerGramTl)
        ? row.solidPerGramTl
        : base.solidPerGramTl,
    gradientPerGramTl:
      typeof row.gradientPerGramTl === "number" && Number.isFinite(row.gradientPerGramTl)
        ? row.gradientPerGramTl
        : base.gradientPerGramTl,
    commissionRate:
      typeof row.commissionRate === "number" && Number.isFinite(row.commissionRate)
        ? row.commissionRate
        : base.commissionRate,
    shippingTier: Array.isArray(row.shippingTier) ? row.shippingTier : base.shippingTier,
    packagingPerSaleTl:
      typeof row.packagingPerSaleTl === "number" && Number.isFinite(row.packagingPerSaleTl)
        ? row.packagingPerSaleTl
        : base.packagingPerSaleTl,
    fixedDeductionsTl:
      typeof row.fixedDeductionsTl === "number" && Number.isFinite(row.fixedDeductionsTl)
        ? row.fixedDeductionsTl
        : base.fixedDeductionsTl,
    manualShippingTl:
      row.manualShippingTl === null
        ? null
        : typeof row.manualShippingTl === "number"
          ? row.manualShippingTl
          : base.manualShippingTl,
  };
}

export function rateForKind(config: WorkshopCostConfig, kind: FilamentRateKind): number {
  return kind === "gradient" ? config.gradientPerGramTl : config.solidPerGramTl;
}

export function filamentCostFromGrams(
  grams: number | null | undefined,
  kind: FilamentRateKind,
  config: WorkshopCostConfig = emptyCostConfig(),
): number | null {
  if (grams == null || !Number.isFinite(grams)) return null;
  return roundMoney(grams * rateForKind(config, kind));
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function resolveShippingTl(
  config: WorkshopCostConfig,
  postDiscountPriceTl: number,
): { shippingTl: number; estimated: boolean; tierId: string | null } {
  const tier = config.shippingTier.find((item) => {
    if (item.maxPriceTl == null) return true;
    return postDiscountPriceTl <= item.maxPriceTl;
  });
  if (tier) return { shippingTl: tier.shippingTl, estimated: false, tierId: tier.id };
  if (config.manualShippingTl != null) {
    return { shippingTl: config.manualShippingTl, estimated: true, tierId: null };
  }
  return { shippingTl: 0, estimated: true, tierId: null };
}

export function calculateRemainingAmount(input: CostBreakdownInput): CostBreakdown {
  const commissionTl = roundMoney(input.postDiscountPriceTl * input.commissionRate);
  const remainingTl = roundMoney(
    input.postDiscountPriceTl -
      input.filamentCostTl -
      input.packagingTl -
      input.shippingTl -
      commissionTl -
      input.fixedDeductionsTl,
  );
  return {
    postDiscountPriceTl: roundMoney(input.postDiscountPriceTl),
    filamentCostTl: roundMoney(input.filamentCostTl),
    packagingTl: roundMoney(input.packagingTl),
    shippingTl: roundMoney(input.shippingTl),
    commissionTl,
    fixedDeductionsTl: roundMoney(input.fixedDeductionsTl),
    remainingTl,
    shippingEstimated: Boolean(input.shippingEstimated),
    lines: [
      { label: "İndirim sonrası satış", amountTl: roundMoney(input.postDiscountPriceTl) },
      { label: "Filament", amountTl: -roundMoney(input.filamentCostTl) },
      { label: "Kutu / poşet", amountTl: -roundMoney(input.packagingTl) },
      { label: "Kargo", amountTl: -roundMoney(input.shippingTl) },
      {
        label: `Komisyon (%${roundMoney(input.commissionRate * 100)})`,
        amountTl: -commissionTl,
      },
      { label: "Sabit kesintiler", amountTl: -roundMoney(input.fixedDeductionsTl) },
      { label: "Kalan tutar", amountTl: remainingTl },
    ],
  };
}

/** Saved 26 November example (historical assumptions only). */
export function november26SampleBreakdown(): CostBreakdown {
  return calculateRemainingAmount({
    postDiscountPriceTl: 199,
    filamentCostTl: 50,
    packagingTl: 5,
    shippingTl: 43,
    commissionRate: 0.04,
    fixedDeductionsTl: 13,
    shippingEstimated: false,
  });
}

export function projectedRemainingFromTurnover(
  turnoverTl: number,
  breakdown: CostBreakdown,
): number {
  if (breakdown.postDiscountPriceTl <= 0) return 0;
  // Turnover projection is reported in whole TL (≈ 48.265 for the sample).
  return Math.round((turnoverTl * breakdown.remainingTl) / breakdown.postDiscountPriceTl);
}
