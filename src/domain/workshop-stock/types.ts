import type { FilamentRateKind, WorkshopCostConfig } from "@/domain/workshop-stock/costing";

export type FilamentPurchaseLot = {
  id: string;
  label: string;
  sealedSpools: number;
  /** Exact purchase line total in TRY */
  totalTry: number;
  currency: "TRY";
  note?: string;
};

export type Filament = {
  id: string;
  material: string;
  colorName: string;
  /** CSS color for meters/swatches; empty falls back to neutral. */
  colorHex: string;
  spoolSku: string;
  brand?: string;
  productLine?: string;
  /** Optional swatch/photo under /images/admin/filaments/… */
  imagePath?: string;
  /**
   * Net available grams (sealed × gramsPerSealedSpool + openGrams).
   * Kept in sync for older consumers and movement totals.
   */
  grams: number;
  sealedSpools: number;
  gramsPerSealedSpool: number;
  openGrams: number;
  /** Original capacity of the open spool(s); null when unknown. */
  openCapacityGrams: number | null;
  /** solid | gradient reference rate selection */
  rateKind?: FilamentRateKind;
  /** Exact purchase total TRY for current cost basis */
  purchaseTotalTry?: number | null;
  purchaseCurrency?: "TRY";
  /** Full-precision TRY per net gram from purchaseTotalTry / (spools × gramsPerSealed) */
  costPerGramTry?: number | null;
  purchaseLots?: FilamentPurchaseLot[];
};

export type PackagingSupply = {
  id: string;
  name: string;
  units: number;
  /** Optional artwork path under /images/admin/stock/… */
  imagePath?: string;
};

export type RecipeLine = {
  filamentId: string;
  gramsPerUnit: number;
};

export type RecipeComponent = {
  id: string;
  label: string;
  role: "large" | "small" | "pair" | "single" | "unknown";
  colorHint: string;
  /** null = unknown; 0 = confirmed zero */
  grams: number | null;
  minutes: number | null;
  filamentId: string | null;
  rateKind: FilamentRateKind;
};

export type RecipeConflict = {
  field: string;
  existing: string;
  incoming: string;
  note: string;
};

export type RecipeStatus =
  | "ready"
  | "recipe_missing"
  | "color_pending"
  | "product_pending";

export type ProductRecipe = {
  variantKey: string;
  label: string;
  lines: RecipeLine[];
  minutesPerUnit: number | null;
  unitsPerPlate: number | null;
  minutesPerPlate: number | null;
  seedId?: string;
  components?: RecipeComponent[];
  mappingVerified?: boolean;
  autoDeductEnabled?: boolean;
  status?: RecipeStatus;
  historicalSellingPriceTl?: number | null;
  historicalNotes?: string[];
  conflicts?: RecipeConflict[];
  excludeActive?: boolean;
};

export type RecipeDraft = {
  seedId: string;
  label: string;
  status: RecipeStatus;
  matchSuggestions: Array<{ variantKey: string; label: string; reason: string }>;
  components: RecipeComponent[];
  minutesPerUnit: number | null;
  historicalSellingPriceTl: number | null;
  historicalNotes: string[];
  excludeActive: boolean;
  updatedAt: string;
};

export type PackagingRecipeLine = {
  supplyId: string;
  quantity: number;
};

export type PackagingRecipe = {
  id: string;
  variantKey: string;
  label: string;
  apply: "item" | "package";
  lines: PackagingRecipeLine[];
};

export type StockMovement = {
  id: string;
  at: string;
  kind: "filament" | "packaging" | "finished";
  targetId: string;
  delta: number;
  reason: "add" | "count" | "production" | "pack" | "adjust";
  note: string;
  packageId?: string;
  runId?: string;
  previousGrams?: number;
  nextGrams?: number;
  /** Snapshot of per-gram TRY used at production time */
  costPerGramTry?: number | null;
  openingImportId?: string;
};

export type ProductionRun = {
  runId: string;
  variantKey: string;
  quantity: number;
  at: string;
};

export type PackConfirm = {
  runId: string;
  packageId: string;
  at: string;
};

export type WorkshopStockState = {
  filaments: Filament[];
  supplies: PackagingSupply[];
  recipes: ProductRecipe[];
  packagingRecipes: PackagingRecipe[];
  finishedByVariant: Record<string, number>;
  /**
   * İkili ürünlerde tamamlanmamış parça stokları.
   * Örn. { [variantKey]: { large: 1, small: 0 } } — ikisi de ≥1 olunca 1 bitmiş ürüne döner.
   */
  partStockByVariant: Record<string, Record<string, number>>;
  movements: StockMovement[];
  productionRuns: ProductionRun[];
  packedPackages: PackConfirm[];
  recipeDrafts: RecipeDraft[];
  costConfig: WorkshopCostConfig;
  importedSeedIds: string[];
  /** Stable opening-count import IDs already applied (idempotent). */
  appliedOpeningImports: string[];
  /** Filament IDs that need operator review after opening import. */
  filamentReviewIds: string[];
};

export type OpenDemandLine = {
  packageId: string;
  orderNumber: string;
  lastDispatchAt: string | null;
  variantKey: string;
  name: string;
  quantity: number;
};

export type ShortageAlert = {
  packageId: string;
  orderNumber: string;
  variantKey: string;
  name: string;
  missingQty: number;
  remainingMs: number | null;
  printMinutes: number | null;
  slackMs: number | null;
  recipeMissing: boolean;
  filamentOk: boolean;
  filamentGaps: Array<{ filamentId: string; colorName: string; missingGrams: number }>;
  priority: boolean;
  summary: string;
};

export type VariantStockCoverage = {
  variantKey: string;
  physical: number;
  reserved: number;
  available: number;
  demand: number;
  shortage: number;
};

export type RailAlert = {
  id: string;
  tone: "amber" | "coral" | "mint";
  text: string;
  sortMs: number;
};

export type FilamentForecast = {
  filamentId: string;
  gramsPerDay: number | null;
  daysLeft: number | null;
  basisLabel: string;
  pendingProductionGrams: number;
  pendingShortageGrams: number;
  partial: boolean;
};

export type SalesWindowMeta = {
  available: boolean;
  fromIso: string | null;
  toIso: string | null;
  label: string;
  source: "trendyol" | "cache" | "none";
  note: string | null;
};

export type RecipeImportReport = {
  matched: Array<{ seedId: string; variantKey: string; label: string }>;
  drafts: Array<{ seedId: string; label: string; status: RecipeStatus }>;
  conflicts: Array<{ seedId: string; variantKey: string; fields: RecipeConflict[] }>;
  excluded: Array<{ seedId: string; label: string }>;
  skippedUnchanged: string[];
};
