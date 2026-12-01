import { findFilamentByColorHint } from "@/domain/workshop-stock/import-recipes";
import { WORKSHOP_RECIPE_PACK } from "@/domain/workshop-stock/recipe-pack";
import type { ProductRecipe, RecipeComponent, WorkshopStockState } from "@/domain/workshop-stock/types";

/** Operatörün doğruladığı reçeteler — GET’te seed’den zorla yazılır. */
const CONFIRMED_SEED_IDS = [
  "fil-ikili-kahve-fildisi",
  "fil-ikili-siyah-beyaz",
  "fil-ikili-haki-beyaz",
  "fil-ikili-mermer-siyah",
  "geyik-ikili-kahve-fildisi",
  "cam-agaci-4lu-haki-beyaz",
  "siyah-vazo",
  "ejderha-gradient-mor-siyah",
  "ejderha-gradient-mavi-pembe",
  "ejderha-altin",
  "ejderha-gradient", // legacy alias → same payload as mor-siyah
  "kuzgun",
  "anne-figuru",
  "kedi-anne-figuru",
  "sakli-yuz",
] as const;

function linesFromComponents(components: RecipeComponent[]) {
  const totals = new Map<string, number>();
  for (const part of components) {
    if (!part.filamentId || part.grams == null || part.grams < 0) continue;
    totals.set(part.filamentId, (totals.get(part.filamentId) ?? 0) + part.grams);
  }
  return [...totals.entries()].map(([filamentId, gramsPerUnit]) => ({ filamentId, gramsPerUnit }));
}

function resolveVariantKey(
  entry: (typeof WORKSHOP_RECIPE_PACK)[number],
  existing: ProductRecipe | undefined,
  knownVariantKeys: string[],
): string {
  const known = new Set(knownVariantKeys.map((key) => key.toLocaleLowerCase("tr-TR")));
  for (const key of entry.matchKeys) {
    const candidates = [`bc:${key}`, `sku:${key}`, key];
    for (const candidate of candidates) {
      if (known.has(candidate.toLocaleLowerCase("tr-TR"))) return candidate;
    }
  }
  if (existing && !existing.variantKey.startsWith("seed:")) return existing.variantKey;
  const first = entry.matchKeys[0];
  return first ? `bc:${first}` : existing?.variantKey ?? `seed:${entry.seedId}`;
}

function recipeReady(components: RecipeComponent[]): boolean {
  const hasGrams = components.every((part) => part.grams != null && part.grams >= 0);
  const mapped = components.every((part) => !part.colorHint || part.filamentId);
  return hasGrams && mapped && components.length > 0;
}

/** Operatörün doğruladığı reçeteleri seed’den zorla yazar. */
export function syncOperatorFilRecipes(
  state: WorkshopStockState,
  knownVariantKeys: string[] = [],
): WorkshopStockState {
  let recipes = [...state.recipes];
  for (const seedId of CONFIRMED_SEED_IDS) {
    const entry = WORKSHOP_RECIPE_PACK.find((item) => item.seedId === seedId);
    if (!entry) continue;
    const components: RecipeComponent[] = entry.components.map((part) => {
      const filament = part.colorHint
        ? findFilamentByColorHint(state.filaments, part.colorHint)
        : undefined;
      return {
        id: part.id,
        label: part.label,
        role: part.role,
        colorHint: part.colorHint,
        grams: part.grams,
        minutes: part.minutes,
        filamentId: filament?.id ?? null,
        rateKind: part.rateKind,
      };
    });
    const lines = linesFromComponents(components);
    const ready = recipeReady(components);
    const existing =
      recipes.find((item) => item.seedId === seedId) ??
      recipes.find((item) =>
        entry.matchKeys.some((key) => {
          const needle = key.toLocaleLowerCase("tr-TR");
          const hay = item.variantKey.toLocaleLowerCase("tr-TR");
          return hay === `bc:${needle}` || hay.includes(needle);
        }),
      );
    const variantKey = resolveVariantKey(entry, existing, knownVariantKeys);

    const next: ProductRecipe = {
      variantKey,
      label: entry.label,
      seedId: entry.seedId,
      lines,
      components,
      minutesPerUnit: entry.minutesPerUnit,
      unitsPerPlate: existing?.unitsPerPlate ?? null,
      minutesPerPlate: existing?.minutesPerPlate ?? null,
      mappingVerified: ready,
      autoDeductEnabled: ready,
      status: ready ? "ready" : components.some((part) => part.grams == null) ? "recipe_missing" : "color_pending",
      historicalSellingPriceTl: entry.historicalSellingPriceTl,
      historicalNotes: entry.historicalNotes,
      excludeActive: Boolean(entry.excludeActive),
      conflicts: [],
    };

    if (existing) {
      recipes = recipes
        .filter((item) => !(item.seedId === seedId && item.variantKey !== variantKey))
        .map((item) =>
          item.variantKey === existing.variantKey || item.seedId === seedId
            ? { ...item, ...next }
            : item,
        );
      if (!recipes.some((item) => item.seedId === seedId && item.variantKey === variantKey)) {
        recipes.push(next);
      }
    } else {
      recipes.push(next);
    }
  }
  return { ...state, recipes };
}
