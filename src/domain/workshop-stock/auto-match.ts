import { findFilamentByColorHint } from "@/domain/workshop-stock/import-recipes";
import type { CatalogMatchHint } from "@/domain/workshop-stock/import-recipes";
import { barcodeKeyAliases, normalizeCatalogKey } from "@/domain/workshop-stock/recipe-pack";
import type {
  Filament,
  ProductRecipe,
  RecipeComponent,
  RecipeDraft,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";

export type RecipeAlertKind =
  | "product_missing"
  | "grams_missing"
  | "part_color_unclear"
  | "filament_choice"
  | "stock_short"
  | "recipe_conflict";

export type RecipeAlert = {
  id: string;
  seedId: string | null;
  variantKey: string | null;
  label: string;
  kind: RecipeAlertKind;
  statusLabel: string;
  detail: string;
  nextAction: string;
};

export function recipeAlertStatusLabel(kind: RecipeAlertKind): string {
  switch (kind) {
    case "product_missing":
      return "Ürün bulunamadı";
    case "grams_missing":
      return "Gramaj eksik";
    case "part_color_unclear":
      return "Parça rengi belirsiz";
    case "filament_choice":
      return "Filament seçimi gerekli";
    case "stock_short":
      return "Stok yetersiz";
    case "recipe_conflict":
      return "Reçete çakışması";
  }
}

const COLOR_ALIASES: Record<string, string> = {
  ivory: "fildisi",
  ıvory: "fildisi",
  fildişi: "fildisi",
  fildisi: "fildisi",
  black: "siyah",
  bläck: "siyah",
  white: "beyaz",
  whıte: "beyaz",
  brown: "kahverengi",
  kahve: "kahverengi",
  khaki: "haki",
  "haki yeşil": "haki",
  "haki yesil": "haki",
  hakiyeşil: "haki",
  hakiyesil: "haki",
};

export function normalizeColorToken(value: string): string {
  const raw = value.trim().toLocaleLowerCase("tr-TR").normalize("NFC");
  const collapsed = raw.replaceAll(/\s+/g, " ");
  const asciiFold = collapsed.replaceAll("ı", "i").replaceAll("ş", "s").replaceAll("ğ", "g");
  return (
    COLOR_ALIASES[collapsed] ??
    COLOR_ALIASES[collapsed.replaceAll(" ", "")] ??
    COLOR_ALIASES[asciiFold] ??
    COLOR_ALIASES[asciiFold.replaceAll(" ", "")] ??
    collapsed
  );
}

function catalogIndex(catalog: CatalogMatchHint[]) {
  const byKey = new Map<string, CatalogMatchHint[]>();
  for (const row of catalog) {
    for (const raw of [row.variantKey, row.barcode, row.sku]) {
      for (const alias of barcodeKeyAliases(raw)) {
        if (!alias) continue;
        const list = byKey.get(alias) ?? [];
        list.push(row);
        byKey.set(alias, list);
      }
    }
  }
  return byKey;
}

function uniqueCatalogHit(
  keys: string[],
  index: Map<string, CatalogMatchHint[]>,
): CatalogMatchHint | null {
  const hits = new Map<string, CatalogMatchHint>();
  for (const key of keys) {
    for (const alias of barcodeKeyAliases(key)) {
      for (const row of index.get(alias) ?? []) hits.set(row.variantKey, row);
    }
  }
  if (hits.size === 1) return [...hits.values()][0]!;
  return null;
}

function filamentsForColor(filaments: Filament[], colorHint: string): Filament[] {
  const want = normalizeColorToken(colorHint);
  if (!want) return [];
  return filaments.filter((item) => {
    if (item.grams <= 0 && (item.sealedSpools ?? 0) <= 0 && (item.openGrams ?? 0) <= 0) {
      // allow zeroed legacy entries for mapping review, but prefer positive stock
    }
    const color = normalizeColorToken(item.colorName);
    if (color === want) return true;
    if (want === "kahverengi" && (color === "kahve" || color.includes("kahve"))) return true;
    if (want === "haki" && color.includes("haki")) return true;
    return false;
  });
}

function preferActiveFilaments(candidates: Filament[]): Filament[] {
  const active = candidates.filter(
    (item) => (item.sealedSpools ?? 0) > 0 || (item.openGrams ?? 0) > 0 || item.grams > 0,
  );
  return active.length > 0 ? active : candidates;
}

function linesFromComponents(components: RecipeComponent[]) {
  const totals = new Map<string, number>();
  for (const part of components) {
    if (!part.filamentId || part.grams == null || part.grams < 0) continue;
    totals.set(part.filamentId, (totals.get(part.filamentId) ?? 0) + part.grams);
  }
  return [...totals.entries()].map(([filamentId, gramsPerUnit]) => ({ filamentId, gramsPerUnit }));
}

export type AutoMatchReport = {
  linked: number;
  alerts: RecipeAlert[];
  remappedLegacyBrown: number;
};

/**
 * Resolve recipe drafts and pending recipes to unique catalog variants / filaments.
 * Never silently overwrites conflicting grams. Never invents missing grams.
 */
export function autoMatchWorkshopRecipes(
  state: WorkshopStockState,
  catalog: CatalogMatchHint[],
): { state: WorkshopStockState; report: AutoMatchReport } {
  const index = catalogIndex(catalog);
  const alerts: RecipeAlert[] = [];
  let recipes = [...state.recipes];
  let drafts = [...(state.recipeDrafts ?? [])];
  let linked = 0;
  let remappedLegacyBrown = 0;

  // Legacy PLA Kahve → current brown SKU when material/recipe supports it
  const legacyBrown = state.filaments.find(
    (item) =>
      normalizeColorToken(item.colorName) === "kahve" &&
      !item.brand &&
      item.grams === 0,
  );
  const currentBrown = preferActiveFilaments(
    state.filaments.filter((item) => normalizeColorToken(item.colorName) === "kahverengi"),
  );
  if (legacyBrown && currentBrown.length === 1) {
    const brownId = currentBrown[0]!.id;
    recipes = recipes.map((recipe) => {
      let changed = false;
      const components = (recipe.components ?? []).map((part) => {
        if (part.filamentId === legacyBrown.id) {
          changed = true;
          return { ...part, filamentId: brownId, colorHint: part.colorHint || "Kahverengi" };
        }
        return part;
      });
      const lines = recipe.lines.map((line) =>
        line.filamentId === legacyBrown.id ? { ...line, filamentId: brownId } : line,
      );
      if (!changed && !recipe.lines.some((line) => line.filamentId === legacyBrown.id)) {
        return recipe;
      }
      remappedLegacyBrown += 1;
      return {
        ...recipe,
        components,
        lines: linesFromComponents(components).length ? linesFromComponents(components) : lines,
      };
    });
  }

  const remainingDrafts: RecipeDraft[] = [];
  for (const draft of drafts) {
    const packKeys: string[] = [];
    // Drafts from recipe pack keep seedId; recover keys from existing recipes with same seed if any
    const related = recipes.find((item) => item.seedId === draft.seedId);
    if (related) {
      packKeys.push(related.variantKey);
    }
    for (const suggestion of draft.matchSuggestions) {
      packKeys.push(suggestion.variantKey);
    }

    const hit =
      uniqueCatalogHit(packKeys, index) ??
      (draft.matchSuggestions.length === 1
        ? catalog.find((row) => row.variantKey === draft.matchSuggestions[0]!.variantKey) ?? null
        : null);

    if (!hit) {
      alerts.push({
        id: `draft-${draft.seedId}`,
        seedId: draft.seedId,
        variantKey: null,
        label: draft.label,
        kind: "product_missing",
        statusLabel: recipeAlertStatusLabel("product_missing"),
        detail: "Benzersiz barkod/SKU veya model+varyant eşleşmesi yok.",
        nextAction: "Trendyol varyantını seçin veya barkod girin.",
      });
      remainingDrafts.push(draft);
      continue;
    }

    if (recipes.some((item) => item.variantKey === hit.variantKey)) {
      alerts.push({
        id: `draft-conflict-${draft.seedId}`,
        seedId: draft.seedId,
        variantKey: hit.variantKey,
        label: draft.label,
        kind: "recipe_conflict",
        statusLabel: recipeAlertStatusLabel("recipe_conflict"),
        detail: `Varyant ${hit.variantKey} üzerinde mevcut reçete var.`,
        nextAction: "Çakışmayı inceleyin; sessizce değiştirilmez.",
      });
      remainingDrafts.push(draft);
      continue;
    }

    if (draft.components.some((part) => part.grams == null)) {
      alerts.push({
        id: `draft-grams-${draft.seedId}`,
        seedId: draft.seedId,
        variantKey: hit.variantKey,
        label: `${draft.label} · ${hit.name}`,
        kind: "grams_missing",
        statusLabel: recipeAlertStatusLabel("grams_missing"),
        detail: "Gramaj bilinmiyor; tahmin edilmez.",
        nextAction: "Gerçek gramları girin.",
      });
      remainingDrafts.push({
        ...draft,
        matchSuggestions: [
          {
            variantKey: hit.variantKey,
            label: `${hit.name}${hit.variantLabel ? ` · ${hit.variantLabel}` : ""}`,
            reason: "Otomatik katalog eşleşmesi",
          },
        ],
      });
      continue;
    }

    const components = draft.components.map((part) => {
      const candidates = preferActiveFilaments(filamentsForColor(state.filaments, part.colorHint));
      return {
        ...part,
        filamentId: candidates.length === 1 ? candidates[0]!.id : part.filamentId,
      };
    });

    const unclear = components.filter((part) => part.colorHint && !part.filamentId);
    const recipe: ProductRecipe = {
      variantKey: hit.variantKey,
      label: draft.label,
      seedId: draft.seedId,
      components,
      lines: linesFromComponents(components),
      minutesPerUnit: draft.minutesPerUnit,
      unitsPerPlate: null,
      minutesPerPlate: null,
      mappingVerified: unclear.length === 0 && components.every((part) => !part.colorHint || part.filamentId),
      autoDeductEnabled: false,
      status: unclear.length ? "color_pending" : "ready",
      historicalSellingPriceTl: draft.historicalSellingPriceTl,
      historicalNotes: draft.historicalNotes,
      excludeActive: false,
    };
    if (unclear.length === 0 && recipe.lines.length > 0) {
      recipe.autoDeductEnabled = true;
      recipe.mappingVerified = true;
      recipe.status = "ready";
    }
    recipes.push(recipe);
    linked += 1;

    for (const part of components) {
      if (!part.colorHint) {
        alerts.push({
          id: `part-color-${draft.seedId}-${part.id}`,
          seedId: draft.seedId,
          variantKey: hit.variantKey,
          label: `${draft.label} · ${part.label}`,
          kind: "part_color_unclear",
          statusLabel: recipeAlertStatusLabel("part_color_unclear"),
          detail: "Parça rengi belirsiz.",
          nextAction: "Parça rengini seçin.",
        });
        continue;
      }
      const candidates = preferActiveFilaments(filamentsForColor(state.filaments, part.colorHint));
      if (candidates.length > 1 && !part.filamentId) {
        alerts.push({
          id: `filament-choice-${draft.seedId}-${part.id}`,
          seedId: draft.seedId,
          variantKey: hit.variantKey,
          label: `${draft.label} · ${part.colorHint}`,
          kind: "filament_choice",
          statusLabel: recipeAlertStatusLabel("filament_choice"),
          detail: `${candidates.map((item) => [item.brand, item.productLine, item.colorName].filter(Boolean).join(" · ")).join(" | ")}`,
          nextAction: "Doğru makarayı seçin.",
        });
      }
    }
  }

  // Refresh pending recipes that already have variant keys
  recipes = recipes.map((recipe) => {
    if (recipe.excludeActive) return recipe;
    if (recipe.conflicts?.length) {
      alerts.push({
        id: `conflict-${recipe.variantKey}`,
        seedId: recipe.seedId ?? null,
        variantKey: recipe.variantKey,
        label: recipe.label,
        kind: "recipe_conflict",
        statusLabel: recipeAlertStatusLabel("recipe_conflict"),
        detail: recipe.conflicts.map((row) => `${row.field}: mevcut ${row.existing} / gelen ${row.incoming}`).join(" · "),
        nextAction: "Mevcut değer korunuyor; operatör çözümlesin.",
      });
    }
    if ((recipe.components ?? []).some((part) => part.grams == null)) {
      alerts.push({
        id: `grams-${recipe.variantKey}`,
        seedId: recipe.seedId ?? null,
        variantKey: recipe.variantKey,
        label: recipe.label,
        kind: "grams_missing",
        statusLabel: recipeAlertStatusLabel("grams_missing"),
        detail: "Eksik gramaj var.",
        nextAction: "Gramajı tamamlayın.",
      });
      return recipe;
    }

    let components = recipe.components ?? [];
    if (components.length) {
      components = components.map((part) => {
        if (part.filamentId || !part.colorHint) return part;
        const candidates = preferActiveFilaments(filamentsForColor(state.filaments, part.colorHint));
        if (candidates.length === 1) return { ...part, filamentId: candidates[0]!.id };
        if (candidates.length > 1) {
          alerts.push({
            id: `filament-choice-${recipe.variantKey}-${part.id}`,
            seedId: recipe.seedId ?? null,
            variantKey: recipe.variantKey,
            label: `${recipe.label} · ${part.colorHint}`,
            kind: "filament_choice",
            statusLabel: recipeAlertStatusLabel("filament_choice"),
            detail: candidates
              .map((item) => [item.brand, item.productLine, item.colorName].filter(Boolean).join(" · "))
              .join(" | "),
            nextAction: "Filament seçimi gerekli.",
          });
        } else if (part.colorHint) {
          const legacy = findFilamentByColorHint(state.filaments, part.colorHint);
          if (legacy) return { ...part, filamentId: legacy.id };
          alerts.push({
            id: `part-color-${recipe.variantKey}-${part.id}`,
            seedId: recipe.seedId ?? null,
            variantKey: recipe.variantKey,
            label: `${recipe.label} · ${part.label}`,
            kind: "part_color_unclear",
            statusLabel: recipeAlertStatusLabel("part_color_unclear"),
            detail: `Renk «${part.colorHint}» için stok bulunamadı.`,
            nextAction: "Filament stoğunu ekleyin veya rengi düzeltin.",
          });
        }
        return part;
      });
    }

    const lines = linesFromComponents(components);
    const mappingVerified =
      components.length > 0 &&
      components.every((part) => part.grams != null && (!part.colorHint || part.filamentId));
    if (mappingVerified && lines.length && !recipe.mappingVerified) linked += 1;
    return {
      ...recipe,
      components: components.length ? components : recipe.components,
      lines: lines.length ? lines : recipe.lines,
      mappingVerified: mappingVerified || recipe.mappingVerified,
      autoDeductEnabled: mappingVerified ? true : recipe.autoDeductEnabled,
      status: mappingVerified ? "ready" : recipe.status,
    };
  });

  // Deduplicate alerts by id
  const seen = new Set<string>();
  const uniqueAlerts = alerts.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });

  return {
    state: {
      ...state,
      recipes,
      recipeDrafts: remainingDrafts,
    },
    report: { linked, alerts: uniqueAlerts, remappedLegacyBrown },
  };
}

export function catalogHintKey(row: CatalogMatchHint): string {
  return normalizeCatalogKey(row.barcode || row.sku || row.variantKey);
}
