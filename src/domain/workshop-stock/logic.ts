import { remainingLabel } from "@/domain/shipping-labels/istanbul-clock";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { expandPrepLinesForPacking } from "@/domain/shipping-labels/kit-contents";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import { emptyCostConfig, hydrateCostConfig } from "@/domain/workshop-stock/costing";
import type {
  Filament,
  FilamentForecast,
  OpenDemandLine,
  PackagingRecipe,
  ProductRecipe,
  RailAlert,
  ShortageAlert,
  StockMovement,
  VariantStockCoverage,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";

const DEFAULT_SPOOL_GRAMS = 1000;

export function emptyWorkshopStock(): WorkshopStockState {
  return {
    filaments: [],
    supplies: [],
    recipes: [],
    packagingRecipes: [],
    finishedByVariant: {},
    partStockByVariant: {},
    movements: [],
    productionRuns: [],
    packedPackages: [],
    recipeDrafts: [],
    costConfig: emptyCostConfig(),
    importedSeedIds: [],
    appliedOpeningImports: [],
    filamentReviewIds: [],
  };
}

function asFiniteInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

function syncFilamentGrams(filament: Filament): Filament {
  const sealed = asFiniteInt(filament.sealedSpools);
  const per = Math.max(1, asFiniteInt(filament.gramsPerSealedSpool, DEFAULT_SPOOL_GRAMS));
  const open = asFiniteInt(filament.openGrams);
  return {
    ...filament,
    sealedSpools: sealed,
    gramsPerSealedSpool: per,
    openGrams: open,
    grams: sealed * per + open,
  };
}

function hydrateFilament(raw: unknown): Filament | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<Filament> & { grams?: number };
  if (!row.id || typeof row.id !== "string") return null;
  const legacyGrams = asFiniteInt(row.grams);
  const hasSpoolFields =
    row.sealedSpools != null || row.openGrams != null || row.gramsPerSealedSpool != null;
  const sealedSpools = hasSpoolFields ? asFiniteInt(row.sealedSpools) : 0;
  const gramsPerSealedSpool = Math.max(
    1,
    asFiniteInt(row.gramsPerSealedSpool, DEFAULT_SPOOL_GRAMS),
  );
  const openGrams = hasSpoolFields ? asFiniteInt(row.openGrams) : legacyGrams;
  const openCapacity =
    row.openCapacityGrams == null
      ? hasSpoolFields
        ? null
        : legacyGrams > 0
          ? legacyGrams
          : null
      : asFiniteInt(row.openCapacityGrams);
  return syncFilamentGrams({
    id: row.id,
    material: String(row.material ?? "PLA"),
    colorName: String(row.colorName ?? ""),
    colorHex: String(row.colorHex ?? ""),
    spoolSku: String(row.spoolSku ?? ""),
    brand: typeof row.brand === "string" ? row.brand : undefined,
    productLine: typeof row.productLine === "string" ? row.productLine : undefined,
    imagePath: typeof row.imagePath === "string" ? row.imagePath : undefined,
    grams: 0,
    sealedSpools,
    gramsPerSealedSpool,
    openGrams,
    openCapacityGrams: openCapacity,
    rateKind: row.rateKind === "gradient" ? "gradient" : row.rateKind === "solid" ? "solid" : undefined,
    purchaseTotalTry:
      row.purchaseTotalTry == null
        ? null
        : Number.isFinite(Number(row.purchaseTotalTry))
          ? Number(row.purchaseTotalTry)
          : null,
    purchaseCurrency: "TRY",
    costPerGramTry:
      row.costPerGramTry == null
        ? null
        : Number.isFinite(Number(row.costPerGramTry))
          ? Number(row.costPerGramTry)
          : null,
    purchaseLots: Array.isArray(row.purchaseLots) ? row.purchaseLots : undefined,
  });
}

export function hydrateWorkshopStock(raw: unknown): WorkshopStockState {
  const empty = emptyWorkshopStock();
  if (!raw || typeof raw !== "object") return empty;
  const row = raw as Partial<WorkshopStockState>;
  const filaments = Array.isArray(row.filaments)
    ? row.filaments.map(hydrateFilament).filter((item): item is Filament => Boolean(item))
    : [];
  return {
    filaments,
    supplies: Array.isArray(row.supplies) ? row.supplies : [],
    recipes: Array.isArray(row.recipes) ? row.recipes : [],
    packagingRecipes: Array.isArray(row.packagingRecipes) ? row.packagingRecipes : [],
    finishedByVariant:
      row.finishedByVariant && typeof row.finishedByVariant === "object" ? row.finishedByVariant : {},
    partStockByVariant:
      row.partStockByVariant && typeof row.partStockByVariant === "object"
        ? Object.fromEntries(
            Object.entries(row.partStockByVariant).map(([key, parts]) => [
              key,
              parts && typeof parts === "object"
                ? Object.fromEntries(
                    Object.entries(parts).map(([partId, qty]) => [partId, asFiniteInt(qty)]),
                  )
                : {},
            ]),
          )
        : {},
    movements: Array.isArray(row.movements) ? row.movements : [],
    productionRuns: Array.isArray(row.productionRuns) ? row.productionRuns : [],
    packedPackages: Array.isArray(row.packedPackages) ? row.packedPackages : [],
    recipeDrafts: Array.isArray(row.recipeDrafts) ? row.recipeDrafts : [],
    costConfig: hydrateCostConfig(row.costConfig),
    importedSeedIds: Array.isArray(row.importedSeedIds) ? row.importedSeedIds : [],
    appliedOpeningImports: Array.isArray(row.appliedOpeningImports) ? row.appliedOpeningImports : [],
    filamentReviewIds: Array.isArray(row.filamentReviewIds) ? row.filamentReviewIds : [],
  };
}

export function filamentAvailableGrams(filament: Filament): number {
  return syncFilamentGrams(filament).grams;
}

export function filamentCapacityGrams(filament: Filament): number | null {
  const synced = syncFilamentGrams(filament);
  if (synced.openCapacityGrams == null && synced.sealedSpools === 0 && synced.openGrams === 0) {
    return null;
  }
  if (synced.openCapacityGrams == null && synced.sealedSpools === 0) return null;
  const openCap = synced.openCapacityGrams ?? synced.openGrams;
  return synced.sealedSpools * synced.gramsPerSealedSpool + openCap;
}

export function filamentFillPercent(filament: Filament): number | null {
  const available = filamentAvailableGrams(filament);
  const capacity = filamentCapacityGrams(filament);
  if (capacity == null || capacity <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((available / capacity) * 100)));
}

export function recipeComplete(recipe: ProductRecipe | undefined): boolean {
  if (!recipe) return false;
  if (recipe.excludeActive) return false;
  const hasLines =
    recipe.lines.length > 0 &&
    !recipe.lines.some((line) => !line.filamentId || line.gramsPerUnit <= 0);
  const components = recipe.components ?? [];
  const hasCompleteComponents =
    components.length > 0 &&
    components.every(
      (part) => part.grams != null && part.grams >= 0 && (!part.colorHint || part.filamentId),
    );
  if (!hasLines && !hasCompleteComponents) return false;
  const unit = recipe.minutesPerUnit != null && recipe.minutesPerUnit > 0;
  const plate =
    recipe.unitsPerPlate != null &&
    recipe.unitsPerPlate > 0 &&
    recipe.minutesPerPlate != null &&
    recipe.minutesPerPlate > 0;
  const componentMinutes = components.some((part) => part.minutes != null && part.minutes > 0);
  return unit || plate || componentMinutes;
}

/** Production may deduct only when mapping is verified and recipe is complete. */
export function recipeAllowsAutoDeduct(recipe: ProductRecipe | undefined): boolean {
  if (!recipeComplete(recipe) || !recipe) return false;
  if (recipe.excludeActive) return false;
  if (recipe.autoDeductEnabled === false) return false;
  if (recipe.mappingVerified === false) return false;
  if (recipe.status === "color_pending" || recipe.status === "product_pending") return false;
  if ((recipe.components?.length ?? 0) > 0 && !recipe.mappingVerified) return false;
  return recipe.lines.length > 0;
}

export function printMinutesForQuantity(recipe: ProductRecipe | undefined, qty: number): number | null {
  if (!recipeComplete(recipe) || qty <= 0 || !recipe) return null;
  if (recipe.unitsPerPlate && recipe.unitsPerPlate > 0 && recipe.minutesPerPlate) {
    return Math.ceil(qty / recipe.unitsPerPlate) * recipe.minutesPerPlate;
  }
  if (recipe.minutesPerUnit && recipe.minutesPerUnit > 0) {
    return recipe.minutesPerUnit * qty;
  }
  return null;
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

function deductFilamentGrams(filament: Filament, need: number): Filament {
  let remaining = Math.max(0, Math.round(need));
  let sealed = filament.sealedSpools;
  let open = filament.openGrams;
  let openCap = filament.openCapacityGrams;
  const per = Math.max(1, filament.gramsPerSealedSpool || DEFAULT_SPOOL_GRAMS);

  if (open >= remaining) {
    open -= remaining;
    remaining = 0;
  } else {
    remaining -= open;
    open = 0;
    while (remaining > 0 && sealed > 0) {
      sealed -= 1;
      openCap = per;
      if (remaining <= per) {
        open = per - remaining;
        remaining = 0;
      } else {
        remaining -= per;
        open = 0;
      }
    }
  }

  return syncFilamentGrams({
    ...filament,
    sealedSpools: sealed,
    openGrams: open,
    openCapacityGrams: openCap,
  });
}

export function upsertFilament(
  state: WorkshopStockState,
  input: {
    id?: string;
    material: string;
    colorName: string;
    spoolSku: string;
    colorHex?: string;
    grams?: number;
    sealedSpools?: number;
    gramsPerSealedSpool?: number;
    openGrams?: number;
    openCapacityGrams?: number | null;
    mode: "add" | "count";
  },
): WorkshopStockState {
  const existing =
    (input.id ? state.filaments.find((item) => item.id === input.id) : undefined) ??
    state.filaments.find(
      (item) =>
        item.colorName.trim().toLocaleLowerCase("tr-TR") ===
          input.colorName.trim().toLocaleLowerCase("tr-TR") &&
        item.material.trim().toLocaleLowerCase("tr-TR") ===
          input.material.trim().toLocaleLowerCase("tr-TR") &&
        item.spoolSku.trim().toLocaleLowerCase("tr-TR") ===
          input.spoolSku.trim().toLocaleLowerCase("tr-TR"),
    );

  const per = Math.max(
    1,
    asFiniteInt(input.gramsPerSealedSpool, existing?.gramsPerSealedSpool ?? DEFAULT_SPOOL_GRAMS),
  );

  if (existing) {
    let next: Filament;
    if (input.mode === "count") {
      const sealed =
        input.sealedSpools != null ? asFiniteInt(input.sealedSpools) : existing.sealedSpools;
      const open =
        input.openGrams != null
          ? asFiniteInt(input.openGrams)
          : input.grams != null
            ? asFiniteInt(input.grams) - sealed * per
            : existing.openGrams;
      next = syncFilamentGrams({
        ...existing,
        material: input.material.trim(),
        colorName: input.colorName.trim(),
        spoolSku: input.spoolSku.trim(),
        colorHex: input.colorHex?.trim() || existing.colorHex,
        sealedSpools: sealed,
        gramsPerSealedSpool: per,
        openGrams: Math.max(0, open),
        openCapacityGrams:
          input.openCapacityGrams === undefined
            ? existing.openCapacityGrams
            : input.openCapacityGrams == null
              ? null
              : asFiniteInt(input.openCapacityGrams),
      });
    } else {
      const addSealed = asFiniteInt(input.sealedSpools);
      const addOpen =
        input.openGrams != null
          ? asFiniteInt(input.openGrams)
          : input.grams != null
            ? asFiniteInt(input.grams)
            : 0;
      next = syncFilamentGrams({
        ...existing,
        material: input.material.trim(),
        colorName: input.colorName.trim(),
        spoolSku: input.spoolSku.trim(),
        colorHex: input.colorHex?.trim() || existing.colorHex,
        sealedSpools: existing.sealedSpools + addSealed,
        gramsPerSealedSpool: per,
        openGrams: existing.openGrams + addOpen,
        openCapacityGrams:
          input.openCapacityGrams === undefined
            ? existing.openCapacityGrams ?? (addOpen > 0 ? per : existing.openCapacityGrams)
            : input.openCapacityGrams == null
              ? null
              : asFiniteInt(input.openCapacityGrams),
      });
    }
    const delta = next.grams - existing.grams;
    return {
      ...state,
      filaments: state.filaments.map((item) => (item.id === existing.id ? next : item)),
      movements: [
        movement({
          kind: "filament",
          targetId: existing.id,
          delta,
          reason: input.mode === "count" ? "count" : "add",
          note: input.mode === "count" ? "Fiziksel sayım" : "Filament eklendi",
        }),
        ...state.movements,
      ],
    };
  }

  const sealed = asFiniteInt(input.sealedSpools);
  const open =
    input.openGrams != null
      ? asFiniteInt(input.openGrams)
      : input.grams != null
        ? asFiniteInt(input.grams) - sealed * per
        : 0;
  const id = crypto.randomUUID();
  const created = syncFilamentGrams({
    id,
    material: input.material.trim(),
    colorName: input.colorName.trim(),
    colorHex: input.colorHex?.trim() || "",
    spoolSku: input.spoolSku.trim(),
    grams: 0,
    sealedSpools: sealed,
    gramsPerSealedSpool: per,
    openGrams: Math.max(0, open),
    openCapacityGrams:
      input.openCapacityGrams == null
        ? open > 0
          ? per
          : null
        : asFiniteInt(input.openCapacityGrams),
  });
  return {
    ...state,
    filaments: [...state.filaments, created],
    movements: [
      movement({
        kind: "filament",
        targetId: id,
        delta: created.grams,
        reason: "add",
        note: "Yeni filament",
      }),
      ...state.movements,
    ],
  };
}

export function upsertProductRecipe(state: WorkshopStockState, recipe: ProductRecipe): WorkshopStockState {
  const existing = state.recipes.find((item) => item.variantKey === recipe.variantKey.trim());
  const next: ProductRecipe = {
    ...existing,
    ...recipe,
    variantKey: recipe.variantKey.trim(),
    label: recipe.label.trim(),
    lines: recipe.lines.filter((line) => line.filamentId && line.gramsPerUnit > 0),
    components: recipe.components ?? existing?.components,
    seedId: recipe.seedId ?? existing?.seedId,
    mappingVerified: recipe.mappingVerified ?? existing?.mappingVerified,
    autoDeductEnabled: recipe.autoDeductEnabled ?? existing?.autoDeductEnabled,
    status: recipe.status ?? existing?.status,
    historicalSellingPriceTl:
      recipe.historicalSellingPriceTl !== undefined
        ? recipe.historicalSellingPriceTl
        : existing?.historicalSellingPriceTl,
    historicalNotes: recipe.historicalNotes ?? existing?.historicalNotes,
    conflicts: recipe.conflicts ?? existing?.conflicts,
    excludeActive: recipe.excludeActive ?? existing?.excludeActive,
  };
  const exists = Boolean(existing);
  return {
    ...state,
    recipes: exists
      ? state.recipes.map((item) => (item.variantKey === next.variantKey ? next : item))
      : [...state.recipes, next],
  };
}

export function adjustFinished(
  state: WorkshopStockState,
  input: {
    variantKey: string;
    mode: "add" | "count" | "delta";
    quantity: number;
    note?: string;
    at?: string;
  },
): { state: WorkshopStockState; error: string | null } {
  const key = input.variantKey.trim();
  if (!key) return { state, error: "Varyant gerekli." };
  const current = asFiniteInt(state.finishedByVariant[key]);
  let next = current;
  if (input.mode === "count") next = asFiniteInt(input.quantity);
  else if (input.mode === "add") next = current + asFiniteInt(input.quantity);
  else next = Math.max(0, current + Math.trunc(input.quantity));
  next = Math.max(0, next);
  const delta = next - current;
  if (delta === 0) return { state, error: null };
  return {
    state: {
      ...state,
      finishedByVariant: { ...state.finishedByVariant, [key]: next },
      movements: [
        movement({
          kind: "finished",
          targetId: key,
          delta,
          reason: input.mode === "count" ? "count" : "adjust",
          note: input.note?.trim() || (input.mode === "count" ? "Sayımı düzelt" : "Fiziksel stok"),
          at: input.at,
        }),
        ...state.movements,
      ],
    },
    error: null,
  };
}

/** İkili reçetede sayılacak parçalar (large/small/pair veya 2+ bileşen). */
export function dualRecipeParts(recipe: ProductRecipe | undefined): NonNullable<ProductRecipe["components"]> {
  if (!recipe?.components?.length) return [];
  const parts = recipe.components.filter(
    (part) => part.role === "large" || part.role === "small" || part.role === "pair",
  );
  if (parts.length >= 2) return parts;
  if (recipe.components.length >= 2) return recipe.components;
  return [];
}

export function isDualRecipe(recipe: ProductRecipe | undefined): boolean {
  return dualRecipeParts(recipe).length >= 2;
}

/**
 * İkili ürün parçası +/−. Her parçadan en az 1 olunca 1 bitmiş ürüne çevirir (filament düşümü dahil).
 */
export function adjustPartStock(
  state: WorkshopStockState,
  input: {
    variantKey: string;
    componentId: string;
    delta: number;
    note?: string;
    at?: string;
  },
): { state: WorkshopStockState; error: string | null; completed: number } {
  const key = input.variantKey.trim();
  const partId = input.componentId.trim();
  if (!key || !partId) return { state, error: "Parça gerekli.", completed: 0 };
  const recipe = state.recipes.find((item) => item.variantKey === key);
  const parts = dualRecipeParts(recipe);
  if (parts.length < 2) return { state, error: "Bu ürün ikili değil.", completed: 0 };
  if (!parts.some((part) => part.id === partId)) {
    return { state, error: "Parça bulunamadı.", completed: 0 };
  }

  const currentParts = { ...(state.partStockByVariant[key] ?? {}) };
  for (const part of parts) {
    if (currentParts[part.id] == null) currentParts[part.id] = 0;
  }
  const nextPart = Math.max(0, asFiniteInt(currentParts[partId]) + Math.trunc(input.delta));
  currentParts[partId] = nextPart;

  let working: WorkshopStockState = {
    ...state,
    partStockByVariant: { ...state.partStockByVariant, [key]: currentParts },
  };
  let completed = 0;

  while (parts.every((part) => asFiniteInt(working.partStockByVariant[key]?.[part.id]) >= 1)) {
    const afterConsume = { ...(working.partStockByVariant[key] ?? {}) };
    for (const part of parts) {
      afterConsume[part.id] = Math.max(0, asFiniteInt(afterConsume[part.id]) - 1);
    }
    working = {
      ...working,
      partStockByVariant: { ...working.partStockByVariant, [key]: afterConsume },
    };
    const produced = adjustFinishedWithRecipe(working, {
      variantKey: key,
      mode: "delta",
      quantity: 1,
      note: input.note?.trim() || "İkili parça tamamlandı",
      at: input.at,
      runId: `part-complete-${key}-${Date.now()}-${completed}`,
    });
    if (produced.error) return { state: working, error: produced.error, completed };
    working = produced.state;
    completed += 1;
  }

  return { state: working, error: null, completed };
}

/**
 * Elde +1 → reçete varsa filament düşer (üretim).
 * Elde −1 / sayım → yalnızca ürün adedi; filament dokunulmaz.
 */
export function adjustFinishedWithRecipe(
  state: WorkshopStockState,
  input: {
    variantKey: string;
    mode: "add" | "count" | "delta";
    quantity: number;
    note?: string;
    runId?: string;
    at?: string;
  },
): { state: WorkshopStockState; error: string | null } {
  const key = input.variantKey.trim();
  if (!key) return { state, error: "Varyant gerekli." };
  const current = asFiniteInt(state.finishedByVariant[key]);
  let next = current;
  if (input.mode === "count") next = asFiniteInt(input.quantity);
  else if (input.mode === "add") next = current + asFiniteInt(input.quantity);
  else next = Math.max(0, current + Math.trunc(input.quantity));
  next = Math.max(0, next);
  const delta = next - current;
  if (delta === 0) return { state, error: null };

  if (delta > 0 && input.mode !== "count") {
    const recipe = state.recipes.find((item) => item.variantKey === key);
    if (recipeComplete(recipe) && recipeAllowsAutoDeduct(recipe)) {
      return confirmProduction(state, {
        runId: input.runId?.trim() || `stock-plus-${key}-${Date.now()}`,
        variantKey: key,
        quantity: delta,
        at: input.at,
      });
    }
  }

  return adjustFinished(state, {
    variantKey: key,
    mode: input.mode === "count" ? "count" : "delta",
    quantity: input.mode === "count" ? next : delta,
    note: input.note,
    at: input.at,
  });
}

export function confirmProduction(
  state: WorkshopStockState,
  input: {
    runId: string;
    variantKey: string;
    quantity: number;
    actualUsage?: Array<{ filamentId: string; grams: number }>;
    at?: string;
  },
): { state: WorkshopStockState; error: string | null; duplicate: boolean } {
  if (state.productionRuns.some((run) => run.runId === input.runId)) {
    return { state, error: null, duplicate: true };
  }
  const quantity = Math.max(0, Math.floor(input.quantity));
  if (quantity <= 0) return { state, error: "Üretim adedi girin.", duplicate: false };
  const recipe = state.recipes.find((item) => item.variantKey === input.variantKey);
  if (!recipeComplete(recipe) || !recipe) {
    return { state, error: "Reçete eksik", duplicate: false };
  }
  if (!recipeAllowsAutoDeduct(recipe)) {
    return {
      state,
      error: "Renk eşleşmesi bekliyor — otomatik filament düşümü için eşleşmeyi doğrulayın.",
      duplicate: false,
    };
  }
  const planned = recipe.lines.map((line) => ({
    filamentId: line.filamentId,
    grams: line.gramsPerUnit * quantity,
  }));
  const usage = input.actualUsage?.length ? input.actualUsage : planned;
  for (const row of usage) {
    const filament = state.filaments.find((item) => item.id === row.filamentId);
    const need = Math.max(0, Math.round(row.grams));
    if (!filament) return { state, error: "Reçetedeki filament bulunamadı.", duplicate: false };
    if (filamentAvailableGrams(filament) < need) {
      return {
        state,
        error: `${filament.colorName}: ${need - filamentAvailableGrams(filament)} g eksik. Önce stok düzeltin.`,
        duplicate: false,
      };
    }
  }
  let filaments = state.filaments;
  const movements: StockMovement[] = [];
  for (const row of usage) {
    const need = Math.max(0, Math.round(row.grams));
    const before = filaments.find((item) => item.id === row.filamentId)!;
    const previousGrams = filamentAvailableGrams(before);
    filaments = filaments.map((item) =>
      item.id === row.filamentId ? deductFilamentGrams(item, need) : item,
    );
    const after = filaments.find((item) => item.id === row.filamentId)!;
    movements.push(
      movement({
        kind: "filament",
        targetId: row.filamentId,
        delta: -need,
        reason: "production",
        note: `Üretim ${quantity} adet`,
        runId: input.runId,
        previousGrams,
        nextGrams: filamentAvailableGrams(after),
        costPerGramTry: before.costPerGramTry ?? null,
      }),
    );
  }
  const finished = (state.finishedByVariant[input.variantKey] ?? 0) + quantity;
  movements.push(
    movement({
      kind: "finished",
      targetId: input.variantKey,
      delta: quantity,
      reason: "production",
      note: "Bitmiş ürün",
      runId: input.runId,
    }),
  );
  return {
    state: {
      ...state,
      filaments,
      finishedByVariant: { ...state.finishedByVariant, [input.variantKey]: finished },
      movements: [...movements, ...state.movements],
      productionRuns: [
        {
          runId: input.runId,
          variantKey: input.variantKey,
          quantity,
          at: input.at ?? new Date().toISOString(),
        },
        ...state.productionRuns,
      ],
    },
    error: null,
    duplicate: false,
  };
}

export function demandFromPackages(packages: PrepCard[]): OpenDemandLine[] {
  const rows: OpenDemandLine[] = [];
  for (const pkg of packages) {
    if (pkg.cargoReady) continue;
    for (const line of expandPrepLinesForPacking(pkg.items)) {
      rows.push({
        packageId: pkg.packageId,
        orderNumber: pkg.orderNumber,
        lastDispatchAt: pkg.lastDispatchAt,
        variantKey: variantIdentity(line),
        name: line.shortName || line.name,
        quantity: Math.max(1, line.quantity || 1),
      });
    }
  }
  return rows.sort((a, b) => {
    const aDue = a.lastDispatchAt ? Date.parse(a.lastDispatchAt) : Number.POSITIVE_INFINITY;
    const bDue = b.lastDispatchAt ? Date.parse(b.lastDispatchAt) : Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.packageId.localeCompare(b.packageId, "en");
  });
}

export function allocateFinished(
  demand: OpenDemandLine[],
  finishedByVariant: Record<string, number>,
): Array<OpenDemandLine & { missingQty: number; reservedQty: number }> {
  const remaining = { ...finishedByVariant };
  return demand.map((row) => {
    const have = remaining[row.variantKey] ?? 0;
    const take = Math.min(have, row.quantity);
    remaining[row.variantKey] = have - take;
    return { ...row, reservedQty: take, missingQty: row.quantity - take };
  });
}

export function buildVariantCoverage(
  state: WorkshopStockState,
  packages: PrepCard[],
): Record<string, VariantStockCoverage> {
  const demand = demandFromPackages(packages);
  const allocated = allocateFinished(demand, state.finishedByVariant);
  const byKey = new Map<string, VariantStockCoverage>();

  const touch = (key: string) => {
    const physical = asFiniteInt(state.finishedByVariant[key]);
    if (!byKey.has(key)) {
      byKey.set(key, {
        variantKey: key,
        physical,
        reserved: 0,
        available: physical,
        demand: 0,
        shortage: 0,
      });
    }
    return byKey.get(key)!;
  };

  for (const key of Object.keys(state.finishedByVariant)) touch(key);
  for (const row of allocated) {
    const entry = touch(row.variantKey);
    entry.demand += row.quantity;
    entry.reserved += row.reservedQty;
    entry.shortage += row.missingQty;
  }
  for (const entry of byKey.values()) {
    entry.available = Math.max(0, entry.physical - entry.reserved);
  }
  return Object.fromEntries(byKey);
}

function formatHours(minutes: number | null): string {
  if (minutes == null) return "süre bilinmiyor";
  const hours = minutes / 60;
  if (hours >= 10) return `${Math.round(hours)} sa`;
  if (hours >= 1) return `${hours.toFixed(1).replace(/\.0$/, "")} sa`;
  return `${Math.round(minutes)} dk`;
}

export function buildShortageAlerts(
  state: WorkshopStockState,
  packages: PrepCard[],
  nowMs: number,
): ShortageAlert[] {
  const allocated = allocateFinished(demandFromPackages(packages), state.finishedByVariant);
  const alerts: ShortageAlert[] = [];
  for (const row of allocated) {
    if (row.missingQty <= 0) continue;
    const recipe = state.recipes.find((item) => item.variantKey === row.variantKey);
    const missingRecipe = !recipeComplete(recipe);
    const printMinutes = printMinutesForQuantity(recipe, row.missingQty);
    const due = row.lastDispatchAt ? Date.parse(row.lastDispatchAt) : NaN;
    const remainingMs = Number.isFinite(due) ? due - nowMs : null;
    const slackMs =
      remainingMs != null && printMinutes != null ? remainingMs - printMinutes * 60_000 : null;
    const filamentGaps: ShortageAlert["filamentGaps"] = [];
    let filamentOk = !missingRecipe;
    if (recipe && !missingRecipe) {
      for (const line of recipe.lines) {
        const filament = state.filaments.find((item) => item.id === line.filamentId);
        const need = line.gramsPerUnit * row.missingQty;
        const have = filament ? filamentAvailableGrams(filament) : 0;
        if (have < need) {
          filamentOk = false;
          filamentGaps.push({
            filamentId: line.filamentId,
            colorName: filament?.colorName || "Filament",
            missingGrams: Math.round(need - have),
          });
        }
      }
    }
    const dueText = remainingMs == null ? "son gönderim yok" : remainingLabel(remainingMs);
    const printText = missingRecipe ? "tahmini baskı yok" : `Tahmini baskı ${formatHours(printMinutes)}`;
    const priority = slackMs != null && slackMs < 6 * 60 * 60 * 1000;
    const summary = `${row.missingQty} adet eksik · ${printText} · Kargoya ${dueText}${priority ? " · Öncelikli" : ""}`;
    alerts.push({
      packageId: row.packageId,
      orderNumber: row.orderNumber,
      variantKey: row.variantKey,
      name: row.name,
      missingQty: row.missingQty,
      remainingMs,
      printMinutes,
      slackMs,
      recipeMissing: missingRecipe,
      filamentOk,
      filamentGaps,
      priority,
      summary,
    });
  }
  return alerts.sort((a, b) => {
    const aSlack = a.slackMs ?? Number.POSITIVE_INFINITY;
    const bSlack = b.slackMs ?? Number.POSITIVE_INFINITY;
    if (aSlack !== bSlack) return aSlack - bSlack;
    return a.packageId.localeCompare(b.packageId, "en");
  });
}

export function forecastFilaments(
  state: WorkshopStockState,
  salesByVariant: Record<string, number>,
  windowDays = 30,
): FilamentForecast[] {
  const days = Math.max(1, windowDays);
  return state.filaments.map((filament) => {
    let gramsPerDay = 0;
    let coveredSales = 0;
    let totalSales = 0;
    for (const [variantKey, sold] of Object.entries(salesByVariant)) {
      totalSales += sold;
      const recipe = state.recipes.find((item) => item.variantKey === variantKey);
      if (!recipe || recipe.excludeActive) continue;
      if (!recipeAllowsAutoDeduct(recipe)) {
        // Incomplete / unverified recipes keep forecast partial — do not treat as zero consumption.
        continue;
      }
      const line = recipe.lines.find((item) => item.filamentId === filament.id);
      if (!line) continue;
      coveredSales += sold;
      gramsPerDay += (sold / days) * line.gramsPerUnit;
    }
    const partial = totalSales > 0 && coveredSales < totalSales;
    const available = filamentAvailableGrams(filament);
    const coverage = buildVariantCoverage(state, []);
    void coverage;
    let pendingProductionGrams = 0;
    for (const recipe of state.recipes) {
      const line = recipe.lines.find((item) => item.filamentId === filament.id);
      if (!line) continue;
      // pending shortages computed by caller with packages; keep 0 here for pure sales forecast
      void line;
      pendingProductionGrams += 0;
    }
    const gramsPerDayRounded = gramsPerDay > 0 ? Math.round(gramsPerDay) : null;
    return {
      filamentId: filament.id,
      gramsPerDay: gramsPerDayRounded,
      daysLeft: gramsPerDay > 0 ? Math.floor(available / gramsPerDay) : null,
      basisLabel:
        gramsPerDay > 0
          ? `Son ${days} gün · ${Math.round(gramsPerDay)} g/gün`
          : totalSales > 0 && coveredSales === 0
            ? `Son ${days} gün · reçete eksik (kısmi)`
            : partial
              ? `Son ${days} gün · kısmi reçete`
              : `Son ${days} gün · satış yok`,
      pendingProductionGrams: 0,
      pendingShortageGrams: 0,
      partial: partial || (totalSales > 0 && coveredSales === 0),
    };
  });
}

export function forecastFilamentsWithDemand(
  state: WorkshopStockState,
  packages: PrepCard[],
  salesByVariant: Record<string, number>,
  windowDays = 30,
): FilamentForecast[] {
  const base = forecastFilaments(state, salesByVariant, windowDays);
  const coverage = buildVariantCoverage(state, packages);
  return base.map((row) => {
    let pending = 0;
    for (const recipe of state.recipes) {
      if (!recipeAllowsAutoDeduct(recipe)) continue;
      const line = recipe.lines.find((item) => item.filamentId === row.filamentId);
      if (!line) continue;
      const shortage = coverage[recipe.variantKey]?.shortage ?? 0;
      pending += shortage * line.gramsPerUnit;
    }
    return {
      ...row,
      pendingProductionGrams: Math.round(pending),
      pendingShortageGrams: Math.round(pending),
    };
  });
}

export function buildRailAlerts(
  state: WorkshopStockState,
  packages: PrepCard[],
  nowMs: number,
  forecasts: FilamentForecast[],
  lowSupplyThreshold = 5,
): RailAlert[] {
  const alerts: RailAlert[] = [];
  const shortages = buildShortageAlerts(state, packages, nowMs);
  const productionByVariant = new Map<string, ShortageAlert>();
  for (const row of shortages) {
    const prev = productionByVariant.get(row.variantKey);
    if (!prev || row.missingQty > prev.missingQty) productionByVariant.set(row.variantKey, row);
  }
  for (const row of productionByVariant.values()) {
    alerts.push({
      id: `prod-${row.variantKey}`,
      tone: row.priority ? "coral" : "amber",
      text: `Üretim gerekli · ${row.name} · ${row.missingQty} adet`,
      sortMs: row.slackMs ?? Number.POSITIVE_INFINITY / 2,
    });
  }
  const earliestDue = shortages
    .filter((row) => row.remainingMs != null)
    .sort((a, b) => (a.remainingMs ?? 0) - (b.remainingMs ?? 0))[0];
  if (earliestDue && earliestDue.remainingMs != null) {
    alerts.push({
      id: `ship-${earliestDue.packageId}`,
      tone: earliestDue.priority ? "coral" : "amber",
      text: `Sonraki kargo · ${remainingLabel(earliestDue.remainingMs)} · ${
        earliestDue.printMinutes == null
          ? "Tahmini baskı yok"
          : `Tahmini baskı ${formatHours(earliestDue.printMinutes)}`
      }`,
      sortMs: earliestDue.remainingMs,
    });
  }
  for (const forecast of forecasts) {
    const filament = state.filaments.find((item) => item.id === forecast.filamentId);
    if (!filament || forecast.daysLeft == null) continue;
    if (forecast.daysLeft <= 3) {
      alerts.push({
        id: `fil-${forecast.filamentId}`,
        tone: forecast.daysLeft <= 1 ? "coral" : "amber",
        text: `${filament.material} ${filament.colorName} · Tahmini ${forecast.daysLeft} gün kaldı`,
        sortMs: forecast.daysLeft * 86_400_000,
      });
    }
    if (forecast.pendingShortageGrams > filamentAvailableGrams(filament)) {
      const missing = forecast.pendingShortageGrams - filamentAvailableGrams(filament);
      alerts.push({
        id: `fil-short-${forecast.filamentId}`,
        tone: "coral",
        text: `${filament.colorName} · Bekleyen üretim için ${missing} g eksik`,
        sortMs: 0,
      });
    }
  }
  for (const supply of state.supplies) {
    if (supply.units <= lowSupplyThreshold) {
      alerts.push({
        id: `sup-${supply.id}`,
        tone: supply.units <= 2 ? "coral" : "amber",
        text: `${supply.name} · ${supply.units} adet kaldı`,
        sortMs: supply.units * 60_000,
      });
    }
  }
  const seen = new Set<string>();
  return alerts
    .filter((row) => {
      if (seen.has(row.text)) return false;
      seen.add(row.text);
      return true;
    })
    .sort((a, b) => a.sortMs - b.sortMs)
    .slice(0, 8);
}

export function suggestedPackLines(
  recipes: PackagingRecipe[],
  pkg: PrepCard,
): Array<{ supplyId: string; quantity: number }> {
  const totals = new Map<string, number>();
  for (const line of pkg.items) {
    const key = variantIdentity(line);
    const matches = recipes.filter((recipe) => recipe.variantKey === key);
    for (const recipe of matches) {
      const factor = recipe.apply === "item" ? Math.max(1, line.quantity) : 1;
      for (const part of recipe.lines) {
        totals.set(part.supplyId, (totals.get(part.supplyId) ?? 0) + part.quantity * factor);
      }
    }
  }
  return [...totals.entries()].map(([supplyId, quantity]) => ({ supplyId, quantity }));
}

export function confirmPack(
  state: WorkshopStockState,
  input: {
    runId: string;
    packageId: string;
    lines: Array<{ supplyId: string; quantity: number }>;
    finishedLines?: Array<{ variantKey: string; quantity: number }>;
    at?: string;
  },
): { state: WorkshopStockState; error: string | null; duplicate: boolean } {
  if (state.packedPackages.some((row) => row.packageId === input.packageId || row.runId === input.runId)) {
    return { state, error: null, duplicate: true };
  }
  for (const line of input.lines) {
    const supply = state.supplies.find((item) => item.id === line.supplyId);
    const need = Math.max(0, Math.round(line.quantity));
    if (!supply) return { state, error: "Ambalaj kalemi bulunamadı.", duplicate: false };
    if (supply.units < need) {
      return {
        state,
        error: `${supply.name}: ${need - supply.units} adet eksik. Önce stok düzeltin.`,
        duplicate: false,
      };
    }
  }
  const finishedLines = input.finishedLines ?? [];
  for (const line of finishedLines) {
    const have = asFiniteInt(state.finishedByVariant[line.variantKey]);
    const need = Math.max(0, Math.round(line.quantity));
    if (have < need) {
      return {
        state,
        error: `${line.variantKey}: bitmiş stok ${need - have} adet eksik.`,
        duplicate: false,
      };
    }
  }

  let supplies = state.supplies;
  let finishedByVariant = { ...state.finishedByVariant };
  const movements: StockMovement[] = [];
  for (const line of input.lines) {
    const need = Math.max(0, Math.round(line.quantity));
    if (need <= 0) continue;
    supplies = supplies.map((item) =>
      item.id === line.supplyId ? { ...item, units: item.units - need } : item,
    );
    movements.push(
      movement({
        kind: "packaging",
        targetId: line.supplyId,
        delta: -need,
        reason: "pack",
        note: "Paket onaylandı",
        packageId: input.packageId,
        runId: input.runId,
      }),
    );
  }
  for (const line of finishedLines) {
    const need = Math.max(0, Math.round(line.quantity));
    if (need <= 0) continue;
    finishedByVariant[line.variantKey] = asFiniteInt(finishedByVariant[line.variantKey]) - need;
    movements.push(
      movement({
        kind: "finished",
        targetId: line.variantKey,
        delta: -need,
        reason: "pack",
        note: "Paket onayı · bitmiş ürün",
        packageId: input.packageId,
        runId: input.runId,
      }),
    );
  }
  return {
    state: {
      ...state,
      supplies,
      finishedByVariant,
      movements: [...movements, ...state.movements],
      packedPackages: [
        {
          runId: input.runId,
          packageId: input.packageId,
          at: input.at ?? new Date().toISOString(),
        },
        ...state.packedPackages,
      ],
    },
    error: null,
    duplicate: false,
  };
}

export function finishedLinesFromPackage(pkg: PrepCard): Array<{ variantKey: string; quantity: number }> {
  const totals = new Map<string, number>();
  for (const line of pkg.items) {
    const key = variantIdentity(line);
    totals.set(key, (totals.get(key) ?? 0) + Math.max(1, line.quantity || 1));
  }
  return [...totals.entries()].map(([variantKey, quantity]) => ({ variantKey, quantity }));
}

export function upsertSupply(
  state: WorkshopStockState,
  input: { id?: string; name: string; units: number; mode: "add" | "count"; imagePath?: string },
): WorkshopStockState {
  const units = Math.max(0, Math.round(input.units));
  const existing = input.id ? state.supplies.find((item) => item.id === input.id) : undefined;
  if (existing) {
    const next = input.mode === "count" ? units : existing.units + units;
    const delta = next - existing.units;
    return {
      ...state,
      supplies: state.supplies.map((item) =>
        item.id === existing.id
          ? {
              ...item,
              name: input.name.trim(),
              units: next,
              imagePath: input.imagePath ?? item.imagePath,
            }
          : item,
      ),
      movements: [
        movement({
          kind: "packaging",
          targetId: existing.id,
          delta,
          reason: input.mode === "count" ? "count" : "add",
          note: input.mode === "count" ? "Fiziksel sayım" : "Ambalaj eklendi",
        }),
        ...state.movements,
      ],
    };
  }
  const id = crypto.randomUUID();
  return {
    ...state,
    supplies: [
      ...state.supplies,
      { id, name: input.name.trim(), units, imagePath: input.imagePath },
    ],
    movements: [
      movement({
        kind: "packaging",
        targetId: id,
        delta: units,
        reason: "add",
        note: "Yeni ambalaj",
      }),
      ...state.movements,
    ],
  };
}

export function upsertPackagingRecipe(
  state: WorkshopStockState,
  recipe: PackagingRecipe,
): WorkshopStockState {
  const next = {
    ...recipe,
    variantKey: recipe.variantKey.trim(),
    label: recipe.label.trim(),
    lines: recipe.lines.filter((line) => line.supplyId && line.quantity > 0),
  };
  const exists = state.packagingRecipes.some((item) => item.id === next.id);
  return {
    ...state,
    packagingRecipes: exists
      ? state.packagingRecipes.map((item) => (item.id === next.id ? next : item))
      : [...state.packagingRecipes, next],
  };
}

export function formatGramsTr(value: number): string {
  return new Intl.NumberFormat("tr-TR").format(Math.round(value));
}

export function packingCoverageLabel(coverage: VariantStockCoverage | undefined, required: number): string {
  const physical = coverage?.physical ?? 0;
  const shortage = Math.max(0, required - physical);
  if (shortage <= 0) {
    return `${required} adet paketlenecek · ${Math.min(physical, required)} stokta`;
  }
  return `${required} adet paketlenecek · ${physical} stokta · ${shortage} üretim gerekli`;
}
