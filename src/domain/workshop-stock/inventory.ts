import { isExcludedActiveVariant, recipeStatusLabel } from "@/domain/workshop-stock/import-recipes";
import { dualRecipeParts, isDualRecipe, recipeComplete } from "@/domain/workshop-stock/logic";
import type {
  RecipeStatus,
  SalesWindowMeta,
  VariantStockCoverage,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";

export type CatalogPartStock = {
  id: string;
  label: string;
  colorHint: string;
  stock: number;
};

export type CatalogVariantRow = {
  variantKey: string;
  name: string;
  variantLabel: string;
  barcode: string;
  sku: string;
  imageUrl: string;
  sales30d: number | null;
  physical: number;
  reserved: number;
  available: number;
  demand: number;
  shortage: number;
  recipeMissing: boolean;
  productionNeeded: boolean;
  recipeStatus: RecipeStatus;
  recipeStatusLabel: string;
  mappingVerified: boolean;
  hasConflicts: boolean;
  excludeActive: boolean;
  isDual: boolean;
  parts: CatalogPartStock[];
};

export type InventoryFilter = "all" | "out" | "produce" | "recipe";

export function buildCatalogInventoryRows(input: {
  catalog: Array<{
    variantKey: string;
    name: string;
    variantLabel: string;
    barcode: string;
    sku: string;
    imageUrl: string;
  }>;
  state: WorkshopStockState;
  coverage: Record<string, VariantStockCoverage>;
  salesByVariant: Record<string, number>;
  salesMeta: SalesWindowMeta;
}): CatalogVariantRow[] {
  const map = new Map<string, CatalogVariantRow>();

  const ensure = (partial: {
    variantKey: string;
    name?: string;
    variantLabel?: string;
    barcode?: string;
    sku?: string;
    imageUrl?: string;
  }) => {
    const key = partial.variantKey;
    const existing = map.get(key);
    const cover = input.coverage[key];
    const recipe = input.state.recipes.find((item) => item.variantKey === key);
    const name = partial.name?.trim() || existing?.name || recipe?.label || key;
    const excludeActive = isExcludedActiveVariant(recipe, name, key);
    const physical = cover?.physical ?? input.state.finishedByVariant[key] ?? 0;
    const reserved = cover?.reserved ?? 0;
    const available = cover?.available ?? Math.max(0, physical - reserved);
    const demand = cover?.demand ?? 0;
    const shortage = cover?.shortage ?? Math.max(0, demand - physical);
    const sales = input.salesMeta.available ? (input.salesByVariant[key] ?? 0) : null;
    const status = (recipe?.status ??
      (recipeComplete(recipe) ? "ready" : "recipe_missing")) as RecipeStatus;
    const dual = isDualRecipe(recipe);
    const parts = dual
      ? dualRecipeParts(recipe).map((part) => ({
          id: part.id,
          label: part.label || part.colorHint || part.role,
          colorHint: part.colorHint,
          stock: input.state.partStockByVariant?.[key]?.[part.id] ?? 0,
        }))
      : [];
    const rowFields = {
      sales30d: sales,
      physical,
      reserved,
      available,
      demand,
      shortage,
      recipeMissing: !recipeComplete(recipe) || status !== "ready",
      productionNeeded: shortage > 0,
      recipeStatus: status,
      recipeStatusLabel: recipeStatusLabel(status),
      mappingVerified: Boolean(recipe?.mappingVerified),
      hasConflicts: Boolean(recipe?.conflicts?.length),
      excludeActive,
      isDual: dual,
      parts,
    };
    if (existing) {
      if (!existing.imageUrl && partial.imageUrl) existing.imageUrl = partial.imageUrl;
      if (!existing.name && partial.name) existing.name = partial.name;
      if (!existing.variantLabel && partial.variantLabel) {
        existing.variantLabel = partial.variantLabel;
      }
      if (!existing.barcode && partial.barcode) existing.barcode = partial.barcode;
      if (!existing.sku && partial.sku) existing.sku = partial.sku;
      Object.assign(existing, rowFields);
      return existing;
    }
    const row: CatalogVariantRow = {
      variantKey: key,
      name,
      variantLabel: partial.variantLabel?.trim() || "",
      barcode: partial.barcode?.trim() || "",
      sku: partial.sku?.trim() || "",
      imageUrl: partial.imageUrl?.trim() || "",
      ...rowFields,
    };
    map.set(key, row);
    return row;
  };

  for (const item of input.catalog) ensure(item);
  for (const key of Object.keys(input.state.finishedByVariant)) ensure({ variantKey: key });
  for (const recipe of input.state.recipes) {
    if (recipe.excludeActive) continue;
    ensure({ variantKey: recipe.variantKey, name: recipe.label });
  }
  for (const key of Object.keys(input.coverage)) ensure({ variantKey: key });
  for (const key of Object.keys(input.salesByVariant)) ensure({ variantKey: key });

  return [...map.values()]
    .filter((row) => !row.excludeActive)
    .sort((a, b) => {
      const aSales = a.sales30d ?? -1;
      const bSales = b.sales30d ?? -1;
      if (aSales !== bSales) return bSales - aSales;
      return a.name.localeCompare(b.name, "tr") || a.variantKey.localeCompare(b.variantKey, "en");
    });
}

export function filterCatalogRows(
  rows: CatalogVariantRow[],
  filter: InventoryFilter,
  query: string,
): CatalogVariantRow[] {
  const q = query.trim().toLocaleLowerCase("tr-TR");
  return rows.filter((row) => {
    if (row.excludeActive) return false;
    if (filter === "out" && row.physical > 0) return false;
    if (filter === "produce" && !row.productionNeeded) return false;
    if (filter === "recipe" && !row.recipeMissing) return false;
    if (!q) return true;
    const hay = [row.name, row.variantLabel, row.barcode, row.sku, row.variantKey]
      .join(" ")
      .toLocaleLowerCase("tr-TR");
    return hay.includes(q);
  });
}
