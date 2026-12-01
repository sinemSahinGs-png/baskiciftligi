import { emptyCostConfig, filamentCostFromGrams } from "@/domain/workshop-stock/costing";
import {
  WORKSHOP_RECIPE_PACK,
  barcodeKeyAliases,
  normalizeCatalogKey,
  type RecipePackEntry,
} from "@/domain/workshop-stock/recipe-pack";
import type {
  Filament,
  ProductRecipe,
  RecipeComponent,
  RecipeConflict,
  RecipeDraft,
  RecipeImportReport,
  RecipeStatus,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";

export type CatalogMatchHint = {
  variantKey: string;
  name: string;
  variantLabel: string;
  barcode: string;
  sku: string;
};

function colorNorm(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replaceAll("kahverengi", "kahve")
    .replaceAll("fildişi", "fildisi")
    .replaceAll("ivory", "fildisi")
    .replaceAll("white", "beyaz")
    .replaceAll("black", "siyah")
    .replaceAll("marble", "mermer")
    .replaceAll("haki yeşil", "haki")
    .replaceAll("haki yesil", "haki")
    .replaceAll("gradient", "gecis")
    .replaceAll("geçiş", "gecis");
}

export function findFilamentByColorHint(
  filaments: Filament[],
  colorHint: string,
): Filament | undefined {
  const want = colorNorm(colorHint);
  if (!want) return undefined;
  const ranked = [...filaments].sort((a, b) => {
    const aShop = a.id.startsWith("octo-pla-") ? 0 : 1;
    const bShop = b.id.startsWith("octo-pla-") ? 0 : 1;
    if (aShop !== bShop) return aShop - bShop;
    return a.id.localeCompare(b.id, "en");
  });
  const exact = ranked.find((item) => colorNorm(item.colorName) === want);
  if (exact) return exact;
  // Avoid "Mavi" → "Mavi Pembe Karışık" / "Kahve" → "Açık Kahve" false hits.
  return ranked.find((item) => {
    const have = colorNorm(item.colorName);
    if (have === want) return true;
    const haveTokens = have.split(/\s+/);
    const wantTokens = want.split(/\s+/);
    if (wantTokens.length === 1) {
      return haveTokens.length === 1 && (have.includes(want) || want.includes(have));
    }
    return have.includes(want) || want.includes(have);
  });
}

function catalogKeyBag(catalog: CatalogMatchHint[]) {
  const map = new Map<string, CatalogMatchHint>();
  for (const row of catalog) {
    for (const raw of [row.variantKey, row.barcode, row.sku]) {
      for (const alias of barcodeKeyAliases(raw)) {
        if (alias) map.set(alias, row);
      }
    }
  }
  return map;
}

function resolveMatch(
  entry: RecipePackEntry,
  catalog: CatalogMatchHint[],
): { hit: CatalogMatchHint | null; suggestions: CatalogMatchHint[] } {
  const map = catalogKeyBag(catalog);
  for (const key of entry.matchKeys) {
    for (const alias of barcodeKeyAliases(key)) {
      const hit = map.get(alias);
      if (hit) return { hit, suggestions: [] };
    }
  }
  const suggestions: CatalogMatchHint[] = [];
  for (const row of catalog) {
    const hay = `${row.name} ${row.variantLabel}`.toLocaleLowerCase("tr-TR");
    if (entry.nameHints.some((hint) => hay.includes(hint.toLocaleLowerCase("tr-TR")))) {
      suggestions.push(row);
    }
  }
  return { hit: null, suggestions: suggestions.slice(0, 6) };
}

function toComponents(
  entry: RecipePackEntry,
  filaments: Filament[],
): { components: RecipeComponent[]; allMapped: boolean } {
  let allMapped = entry.components.length > 0;
  const components = entry.components.map((part) => {
    const filament = part.colorHint ? findFilamentByColorHint(filaments, part.colorHint) : undefined;
    if (part.colorHint && !filament) allMapped = false;
    if (!part.colorHint && entry.mappingRequiresVerification) allMapped = false;
    return {
      id: part.id,
      label: part.label,
      role: part.role,
      colorHint: part.colorHint,
      grams: part.grams,
      minutes: part.minutes,
      filamentId: filament?.id ?? null,
      rateKind: part.rateKind,
    } satisfies RecipeComponent;
  });
  if (entry.components.some((part) => part.grams == null)) allMapped = false;
  return { components, allMapped };
}

function linesFromComponents(components: RecipeComponent[]): ProductRecipe["lines"] {
  const totals = new Map<string, number>();
  for (const part of components) {
    if (!part.filamentId || part.grams == null || part.grams < 0) continue;
    totals.set(part.filamentId, (totals.get(part.filamentId) ?? 0) + part.grams);
  }
  return [...totals.entries()].map(([filamentId, gramsPerUnit]) => ({ filamentId, gramsPerUnit }));
}

function deriveStatus(input: {
  entry: RecipePackEntry;
  matched: boolean;
  components: RecipeComponent[];
  mappingVerified: boolean;
}): RecipeStatus {
  if (input.entry.excludeActive) return "product_pending";
  if (input.entry.unassigned || !input.matched) return "product_pending";
  if (input.components.some((part) => part.grams == null)) return "recipe_missing";
  if (input.entry.mappingRequiresVerification && !input.mappingVerified) return "color_pending";
  if (input.components.some((part) => part.colorHint && !part.filamentId)) return "color_pending";
  return "ready";
}

export function recipeStatusLabel(status: RecipeStatus | undefined): string {
  switch (status) {
    case "color_pending":
      return "Renk eşleşmesi bekliyor";
    case "product_pending":
      return "Ürün eşleşmesi bekliyor";
    case "ready":
      return "Reçete hazır";
    case "recipe_missing":
    default:
      return "Reçete eksik";
  }
}

function conflictsAgainstExisting(
  existing: ProductRecipe,
  incoming: ProductRecipe,
): RecipeConflict[] {
  const conflicts: RecipeConflict[] = [];
  if (
    existing.minutesPerUnit != null &&
    incoming.minutesPerUnit != null &&
    existing.minutesPerUnit !== incoming.minutesPerUnit
  ) {
    conflicts.push({
      field: "minutesPerUnit",
      existing: String(existing.minutesPerUnit),
      incoming: String(incoming.minutesPerUnit),
      note: "Mevcut süre korundu.",
    });
  }
  const existingLines = [...existing.lines]
    .map((line) => `${line.filamentId}:${line.gramsPerUnit}`)
    .sort()
    .join("|");
  const incomingLines = [...incoming.lines]
    .map((line) => `${line.filamentId}:${line.gramsPerUnit}`)
    .sort()
    .join("|");
  if (existingLines && incomingLines && existingLines !== incomingLines) {
    conflicts.push({
      field: "lines",
      existing: existingLines,
      incoming: incomingLines,
      note: "Mevcut filament satırları korundu.",
    });
  }
  const existingComponents = JSON.stringify(existing.components ?? []);
  const incomingComponents = JSON.stringify(incoming.components ?? []);
  if (
    existing.components?.length &&
    incoming.components?.length &&
    existingComponents !== incomingComponents
  ) {
    conflicts.push({
      field: "components",
      existing: existingComponents,
      incoming: incomingComponents,
      note: "Mevcut bileşenler korundu; gelen değerler incelemeye alındı.",
    });
  }
  return conflicts;
}

function buildIncomingRecipe(
  entry: RecipePackEntry,
  variantKey: string,
  filaments: Filament[],
  mappingVerified: boolean,
): ProductRecipe {
  const { components } = toComponents(entry, filaments);
  const status = deriveStatus({
    entry,
    matched: true,
    components,
    mappingVerified,
  });
  const lines = mappingVerified ? linesFromComponents(components) : [];
  return {
    variantKey,
    label: entry.label,
    seedId: entry.seedId,
    components,
    lines,
    minutesPerUnit: entry.minutesPerUnit,
    unitsPerPlate: null,
    minutesPerPlate: null,
    mappingVerified,
    autoDeductEnabled: mappingVerified && status === "ready" && lines.length > 0,
    status,
    historicalSellingPriceTl: entry.historicalSellingPriceTl,
    historicalNotes: entry.historicalNotes,
    excludeActive: Boolean(entry.excludeActive),
    conflicts: [],
  };
}

export function isExcludedActiveVariant(
  recipe: ProductRecipe | undefined,
  name: string,
  variantKey: string,
): boolean {
  if (recipe?.excludeActive) return true;
  const hay = `${name} ${variantKey}`.toLocaleLowerCase("tr-TR");
  if (hay.includes("katana")) return true;
  const key = normalizeCatalogKey(variantKey);
  return key.startsWith("ktn");
}

export function importWorkshopRecipePack(
  state: WorkshopStockState,
  catalog: CatalogMatchHint[],
  pack: RecipePackEntry[] = WORKSHOP_RECIPE_PACK,
): { state: WorkshopStockState; report: RecipeImportReport } {
  const report: RecipeImportReport = {
    matched: [],
    drafts: [],
    conflicts: [],
    excluded: [],
    skippedUnchanged: [],
  };

  let recipes = [...state.recipes];
  let drafts = [...(state.recipeDrafts ?? [])];
  const importedSeedIds = new Set(state.importedSeedIds ?? []);

  for (const entry of pack) {
    if (entry.excludeActive) {
      report.excluded.push({ seedId: entry.seedId, label: entry.label });
      for (const key of entry.matchKeys) {
        for (const alias of barcodeKeyAliases(key)) {
          const variantKey = `bc:${alias}`;
          const existing = recipes.find(
            (item) =>
              item.seedId === entry.seedId ||
              barcodeKeyAliases(item.variantKey).includes(alias),
          );
          if (existing) {
            recipes = recipes.map((item) =>
              item.variantKey === existing.variantKey
                ? { ...item, excludeActive: true, seedId: entry.seedId }
                : item,
            );
          } else if (!recipes.some((item) => item.variantKey === variantKey)) {
            recipes.push({
              variantKey,
              label: entry.label,
              seedId: entry.seedId,
              lines: [],
              components: [],
              minutesPerUnit: null,
              unitsPerPlate: null,
              minutesPerPlate: null,
              mappingVerified: false,
              autoDeductEnabled: false,
              status: "product_pending",
              historicalNotes: entry.historicalNotes,
              excludeActive: true,
            });
          }
        }
      }
      importedSeedIds.add(entry.seedId);
      continue;
    }

    const { hit, suggestions } = resolveMatch(entry, catalog);
    const { components } = toComponents(entry, state.filaments);

    if (entry.unassigned || !hit) {
      const draft: RecipeDraft = {
        seedId: entry.seedId,
        label: entry.label,
        status: "product_pending",
        matchSuggestions: suggestions.map((row) => ({
          variantKey: row.variantKey,
          label: `${row.name}${row.variantLabel ? ` · ${row.variantLabel}` : ""}`,
          reason: "İsim benzerliği — doğrulama gerekli",
        })),
        components,
        minutesPerUnit: entry.minutesPerUnit,
        historicalSellingPriceTl: entry.historicalSellingPriceTl,
        historicalNotes: entry.historicalNotes,
        excludeActive: false,
        updatedAt: new Date().toISOString(),
      };
      const idx = drafts.findIndex((item) => item.seedId === entry.seedId);
      if (idx >= 0) {
        const prev = drafts[idx]!;
        const same =
          prev.label === draft.label &&
          JSON.stringify(prev.components) === JSON.stringify(draft.components) &&
          JSON.stringify(prev.matchSuggestions) === JSON.stringify(draft.matchSuggestions);
        if (!same) {
          drafts[idx] = { ...prev, ...draft, updatedAt: new Date().toISOString() };
        }
      } else {
        drafts.push(draft);
      }
      report.drafts.push({ seedId: entry.seedId, label: entry.label, status: "product_pending" });
      importedSeedIds.add(entry.seedId);
      continue;
    }

    const incoming = buildIncomingRecipe(entry, hit.variantKey, state.filaments, false);
    const existing =
      recipes.find((item) => item.seedId === entry.seedId) ??
      recipes.find((item) => item.variantKey === hit.variantKey);

    if (!existing) {
      recipes.push(incoming);
      report.matched.push({
        seedId: entry.seedId,
        variantKey: hit.variantKey,
        label: entry.label,
      });
      importedSeedIds.add(entry.seedId);
      continue;
    }

    const conflicts = conflictsAgainstExisting(existing, incoming);
    if (conflicts.length === 0 && existing.seedId === entry.seedId) {
      // Refresh soft metadata without touching verified operator values.
      recipes = recipes.map((item) =>
        item.variantKey === existing.variantKey
          ? {
              ...item,
              seedId: entry.seedId,
              historicalSellingPriceTl:
                item.historicalSellingPriceTl ?? entry.historicalSellingPriceTl,
              historicalNotes:
                item.historicalNotes?.length ? item.historicalNotes : entry.historicalNotes,
              components: item.components?.length ? item.components : incoming.components,
              status: item.status ?? incoming.status,
            }
          : item,
      );
      report.skippedUnchanged.push(entry.seedId);
    } else if (conflicts.length > 0) {
      recipes = recipes.map((item) =>
        item.variantKey === existing.variantKey
          ? {
              ...item,
              seedId: entry.seedId,
              conflicts,
              historicalNotes: [
                ...(item.historicalNotes ?? []),
                ...entry.historicalNotes.filter((note) => !(item.historicalNotes ?? []).includes(note)),
              ],
            }
          : item,
      );
      report.conflicts.push({
        seedId: entry.seedId,
        variantKey: existing.variantKey,
        fields: conflicts,
      });
    } else {
      recipes = recipes.map((item) =>
        item.variantKey === existing.variantKey
          ? {
              ...incoming,
              mappingVerified: item.mappingVerified ?? false,
              autoDeductEnabled: item.autoDeductEnabled ?? false,
              lines: item.mappingVerified ? item.lines : incoming.lines,
              components: item.components?.length ? item.components : incoming.components,
            }
          : item,
      );
      report.matched.push({
        seedId: entry.seedId,
        variantKey: hit.variantKey,
        label: entry.label,
      });
    }
    importedSeedIds.add(entry.seedId);
  }

  return {
    state: {
      ...state,
      recipes,
      recipeDrafts: drafts,
      importedSeedIds: [...importedSeedIds],
      costConfig: state.costConfig ?? emptyCostConfig(),
    },
    report,
  };
}

export function verifyRecipeMapping(
  state: WorkshopStockState,
  input: {
    variantKey: string;
    componentFilamentIds?: Record<string, string | null>;
  },
): { state: WorkshopStockState; error: string | null } {
  const recipe = state.recipes.find((item) => item.variantKey === input.variantKey);
  if (!recipe) return { state, error: "Reçete bulunamadı." };
  const components = (recipe.components ?? []).map((part) => {
    const override = input.componentFilamentIds?.[part.id];
    const filamentId =
      override === undefined
        ? part.filamentId ?? findFilamentByColorHint(state.filaments, part.colorHint)?.id ?? null
        : override;
    return { ...part, filamentId };
  });
  if (components.some((part) => part.grams == null)) {
    return { state, error: "Gram değerleri eksik — önce reçeteyi tamamlayın." };
  }
  if (components.some((part) => part.colorHint && !part.filamentId)) {
    return { state, error: "Renk eşleşmesi bekliyor — filament seçin." };
  }
  const lines = linesFromComponents(components);
  const next: ProductRecipe = {
    ...recipe,
    components,
    lines,
    mappingVerified: true,
    autoDeductEnabled: lines.length > 0,
    status: "ready",
    conflicts: [],
  };
  return {
    state: {
      ...state,
      recipes: state.recipes.map((item) => (item.variantKey === recipe.variantKey ? next : item)),
    },
    error: null,
  };
}

export function attachDraftToVariant(
  state: WorkshopStockState,
  input: { seedId: string; variantKey: string },
): { state: WorkshopStockState; error: string | null } {
  const draft = state.recipeDrafts.find((item) => item.seedId === input.seedId);
  if (!draft) return { state, error: "Taslak bulunamadı." };
  if (state.recipes.some((item) => item.variantKey === input.variantKey)) {
    return { state, error: "Bu varyantta zaten reçete var — çakışmayı inceleyin." };
  }
  const recipe: ProductRecipe = {
    variantKey: input.variantKey,
    label: draft.label,
    seedId: draft.seedId,
    components: draft.components,
    lines: [],
    minutesPerUnit: draft.minutesPerUnit,
    unitsPerPlate: null,
    minutesPerPlate: null,
    mappingVerified: false,
    autoDeductEnabled: false,
    status: "color_pending",
    historicalSellingPriceTl: draft.historicalSellingPriceTl,
    historicalNotes: draft.historicalNotes,
    excludeActive: false,
  };
  return {
    state: {
      ...state,
      recipes: [...state.recipes, recipe],
      recipeDrafts: state.recipeDrafts.filter((item) => item.seedId !== input.seedId),
    },
    error: null,
  };
}

export function recipeReferenceFilamentCost(
  recipe: ProductRecipe | undefined,
  costConfig = emptyCostConfig(),
  filaments: Filament[] = [],
): { totalTry: number | null; estimated: boolean; lines: Array<{ label: string; grams: number; rateTry: number; costTry: number; estimated: boolean }> } {
  if (!recipe?.components?.length) {
    return { totalTry: null, estimated: true, lines: [] };
  }
  let total = 0;
  let any = false;
  let estimated = false;
  const lines: Array<{
    label: string;
    grams: number;
    rateTry: number;
    costTry: number;
    estimated: boolean;
  }> = [];
  for (const part of recipe.components) {
    if (part.grams == null) continue;
    const filament = part.filamentId
      ? filaments.find((item) => item.id === part.filamentId)
      : undefined;
    const purchaseRate =
      filament?.costPerGramTry != null && Number.isFinite(filament.costPerGramTry)
        ? filament.costPerGramTry
        : null;
    const fallback = filamentCostFromGrams(part.grams, part.rateKind, costConfig);
    if (purchaseRate == null && fallback == null) continue;
    const rateTry = purchaseRate ?? (part.rateKind === "gradient" ? costConfig.gradientPerGramTl : costConfig.solidPerGramTl);
    const costTry = purchaseRate != null ? part.grams * purchaseRate : fallback!;
    const isEstimate = purchaseRate == null;
    if (isEstimate) estimated = true;
    any = true;
    total += costTry;
    lines.push({
      label: `${part.label}${part.colorHint ? ` · ${part.colorHint}` : ""}`,
      grams: part.grams,
      rateTry,
      costTry,
      estimated: isEstimate,
    });
  }
  return {
    totalTry: any ? Math.round(total * 100) / 100 : null,
    estimated,
    lines,
  };
}
