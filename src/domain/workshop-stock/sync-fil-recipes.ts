import { findFilamentByColorHint } from "@/domain/workshop-stock/import-recipes";
import {
  barcodeKeyAliases,
  WORKSHOP_RECIPE_PACK,
} from "@/domain/workshop-stock/recipe-pack";
import type { ProductRecipe, RecipeComponent, WorkshopStockState } from "@/domain/workshop-stock/types";

/** Operatörün doğruladığı reçeteler — GET’te seed’den zorla yazılır. */
const CONFIRMED_SEED_IDS = [
  "fil-ikili-kahve-fildisi",
  "fil-ikili-siyah-beyaz",
  "fil-ikili-haki-beyaz",
  "fil-ikili-mermer-siyah",
  "geyik-ikili-kahve-fildisi",
  "cam-agaci-4lu-haki-beyaz",
  "kurabiye-adam-4renk",
  "yilbasi-anahtarlik-36li-kahve",
  "siyah-vazo",
  "ejderha-gradient-mor-siyah",
  "ejderha-gradient-mavi-pembe",
  "ejderha-mavi",
  "ejderha-siyah",
  "ejderha-altin",
  "ejderha-gradient", // legacy alias → same payload as mor-siyah
  "kuzgun",
  "kopek-organizer-siyah",
  "kopek-organizer-mermer",
  "maymun-eklemli",
  "keci-kirmizi",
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

function recipeReady(components: RecipeComponent[]): boolean {
  const hasGrams = components.every((part) => part.grams != null && part.grams >= 0);
  const mapped = components.every((part) => !part.colorHint || part.filamentId);
  return hasGrams && mapped && components.length > 0;
}

function variantKeysForSeed(matchKeys: string[], knownVariantKeys: string[]): string[] {
  const known = new Set(knownVariantKeys.map((key) => key.toLocaleLowerCase("tr-TR")));
  const out = new Set<string>();
  for (const key of matchKeys) {
    for (const alias of barcodeKeyAliases(key)) {
      const candidate = `bc:${alias}`;
      out.add(candidate);
      // Also keep any already-known catalog key that matches this alias.
      for (const knownKey of known) {
        if (knownKey === candidate || knownKey.endsWith(`:${alias}`)) out.add(knownKey);
      }
    }
  }
  return [...out];
}

/** Operatörün doğruladığı reçeteleri seed’den zorla yazar (tüm barkod alias’larına). */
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
    const variantKeys = variantKeysForSeed(entry.matchKeys, knownVariantKeys);
    if (variantKeys.length === 0) {
      variantKeys.push(`seed:${entry.seedId}`);
    }

    const base: Omit<ProductRecipe, "variantKey"> = {
      label: entry.label,
      seedId: entry.seedId,
      lines,
      components,
      minutesPerUnit: entry.minutesPerUnit,
      unitsPerPlate: null,
      minutesPerPlate: null,
      mappingVerified: ready,
      autoDeductEnabled: ready,
      status: ready
        ? "ready"
        : components.some((part) => part.grams == null)
          ? "recipe_missing"
          : "color_pending",
      historicalSellingPriceTl: entry.historicalSellingPriceTl,
      historicalNotes: entry.historicalNotes,
      excludeActive: Boolean(entry.excludeActive),
      conflicts: [],
    };

    // Drop stale rows for this seed that are no longer in the alias set.
    recipes = recipes.filter(
      (item) => item.seedId !== seedId || variantKeys.includes(item.variantKey),
    );

    for (const variantKey of variantKeys) {
      const existing = recipes.find((item) => item.variantKey === variantKey);
      const next: ProductRecipe = {
        ...base,
        variantKey,
        unitsPerPlate: existing?.unitsPerPlate ?? null,
        minutesPerPlate: existing?.minutesPerPlate ?? null,
      };
      if (existing) {
        recipes = recipes.map((item) => (item.variantKey === variantKey ? next : item));
      } else {
        recipes.push(next);
      }
    }
  }
  return { ...state, recipes };
}
