import { describe, expect, it } from "vitest";

import {
  attachDraftToVariant,
  importWorkshopRecipePack,
  verifyRecipeMapping,
} from "@/domain/workshop-stock/import-recipes";
import {
  confirmProduction,
  emptyWorkshopStock,
  filamentAvailableGrams,
  recipeAllowsAutoDeduct,
  upsertFilament,
  upsertProductRecipe,
} from "@/domain/workshop-stock/logic";
import { WORKSHOP_RECIPE_PACK } from "@/domain/workshop-stock/recipe-pack";

const catalog = [
  {
    variantKey: "bc:ndd-01-khv",
    name: "2'li",
    variantLabel: "Kahverengi & Fildişi",
    barcode: "ndd-01-khv",
    sku: "",
  },
  {
    variantKey: "bc:octo-fıl-2lı-001",
    name: "Fil",
    variantLabel: "Siyah & Beyaz",
    barcode: "octo-fıl-2lı-001",
    sku: "",
  },
  {
    variantKey: "bc:yka-01-noel",
    name: "Yılbaşı",
    variantLabel: "Kırmızı",
    barcode: "yka-01-noel",
    sku: "",
  },
  {
    variantKey: "bc:drg-01-msyh",
    name: "Hareketli",
    variantLabel: "Mor Siyah Geçiş",
    barcode: "drg-01-msyh",
    sku: "",
  },
  {
    variantKey: "bc:ktn-01-syh",
    name: "Katlanabilir",
    variantLabel: "Siyah",
    barcode: "ktn-01-syh",
    sku: "",
  },
];

function withColors() {
  let state = emptyWorkshopStock();
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Kahve",
    spoolSku: "PLA-KHV",
    sealedSpools: 2,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Fildişi",
    spoolSku: "PLA-FIL",
    sealedSpools: 2,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Haki",
    spoolSku: "PLA-HAKI",
    sealedSpools: 2,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Beyaz",
    spoolSku: "PLA-WHT",
    sealedSpools: 2,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Siyah",
    spoolSku: "PLA-BLK",
    sealedSpools: 1,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  state = upsertFilament(state, {
    material: "PLA",
    colorName: "Gradient",
    spoolSku: "PLA-GRD",
    colorHex: "#663399",
    sealedSpools: 1,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    mode: "add",
  });
  return state;
}

describe("workshop recipe pack import", () => {
  it("imports idempotently without duplicate movements or recipes", () => {
    const base = withColors();
    const first = importWorkshopRecipePack(base, catalog);
    const movementCount = first.state.movements.length;
    const recipeCount = first.state.recipes.length;
    const second = importWorkshopRecipePack(first.state, catalog);
    expect(second.state.movements.length).toBe(movementCount);
    expect(second.state.recipes.length).toBe(recipeCount);
    expect(second.state.finishedByVariant).toEqual(first.state.finishedByVariant);
  });

  it("keeps existing verified recipe values on conflict", () => {
    let state = withColors();
    state = upsertProductRecipe(state, {
      variantKey: "bc:ndd-01-khv",
      label: "Operatör reçetesi",
      lines: [
        { filamentId: state.filaments[0]!.id, gramsPerUnit: 10 },
        { filamentId: state.filaments[1]!.id, gramsPerUnit: 5 },
      ],
      minutesPerUnit: 111,
      unitsPerPlate: null,
      minutesPerPlate: null,
      mappingVerified: true,
      autoDeductEnabled: true,
      status: "ready",
    });
    const imported = importWorkshopRecipePack(state, catalog);
    const recipe = imported.state.recipes.find((item) => item.variantKey === "bc:ndd-01-khv");
    expect(recipe?.minutesPerUnit).toBe(111);
    expect(recipe?.lines[0]?.gramsPerUnit).toBe(10);
    expect(imported.report.conflicts.some((row) => row.variantKey === "bc:ndd-01-khv")).toBe(true);
  });

  it("does not deduct for pending elephant mapping but deducts after verify", () => {
    let state = withColors();
    state = importWorkshopRecipePack(state, catalog).state;
    const key = "bc:ndd-01-khv";
    const pending = state.recipes.find((item) => item.variantKey === key)!;
    expect(recipeAllowsAutoDeduct(pending)).toBe(false);
    const blocked = confirmProduction(state, { runId: "r1", variantKey: key, quantity: 1 });
    expect(blocked.error).toMatch(/eşleşme/i);

    const verified = verifyRecipeMapping(state, { variantKey: key });
    expect(verified.error).toBeNull();
    state = verified.state;
    expect(recipeAllowsAutoDeduct(state.recipes.find((item) => item.variantKey === key))).toBe(true);

    const beforeBrown = filamentAvailableGrams(state.filaments.find((f) => f.colorName === "Kahve")!);
    const beforeIvory = filamentAvailableGrams(state.filaments.find((f) => f.colorName === "Fildişi")!);
    const first = confirmProduction(state, { runId: "r2", variantKey: key, quantity: 1 });
    expect(first.error).toBeNull();
    expect(filamentAvailableGrams(first.state.filaments.find((f) => f.colorName === "Kahve")!)).toBe(
      beforeBrown - 71,
    );
    expect(filamentAvailableGrams(first.state.filaments.find((f) => f.colorName === "Fildişi")!)).toBe(
      beforeIvory - 43,
    );
    const retry = confirmProduction(first.state, { runId: "r2", variantKey: key, quantity: 1 });
    expect(retry.duplicate).toBe(true);
    expect(filamentAvailableGrams(retry.state.filaments.find((f) => f.colorName === "Kahve")!)).toBe(
      beforeBrown - 71,
    );
  });

  it("consumes exactly 160 g khaki and 116 g white for two tree sets after verify", () => {
    let state = withColors();
    // Force tree pack onto a catalog key with components from seed.
    const tree = WORKSHOP_RECIPE_PACK.find((item) => item.seedId === "cam-agaci-4lu-haki-beyaz")!;
    state = importWorkshopRecipePack(state, catalog, [tree]).state;
    // Seed matched yka-01-noel by key; verify mapping.
    const key = "bc:yka-01-noel";
    state = verifyRecipeMapping(state, { variantKey: key }).state;
    const beforeHaki = filamentAvailableGrams(state.filaments.find((f) => f.colorName === "Haki")!);
    const beforeWhite = filamentAvailableGrams(state.filaments.find((f) => f.colorName === "Beyaz")!);
    const run = confirmProduction(state, { runId: "trees-2", variantKey: key, quantity: 2 });
    expect(run.error).toBeNull();
    expect(filamentAvailableGrams(run.state.filaments.find((f) => f.colorName === "Haki")!)).toBe(
      beforeHaki - 160,
    );
    expect(filamentAvailableGrams(run.state.filaments.find((f) => f.colorName === "Beyaz")!)).toBe(
      beforeWhite - 116,
    );
  });

  it("keeps giraffe / keychain / mini from consuming while incomplete", () => {
    let state = withColors();
    state = importWorkshopRecipePack(state, catalog).state;
    const giraffe = state.recipes.find((item) => item.seedId === "zurafa-ikili-draft");
    expect(giraffe ? recipeAllowsAutoDeduct(giraffe) : false).toBe(false);
    expect(state.recipeDrafts.some((item) => item.seedId === "anahtarlik-draft")).toBe(true);
    expect(state.recipeDrafts.some((item) => item.seedId === "mini-urun-draft")).toBe(true);
    const attach = attachDraftToVariant(state, {
      seedId: "mini-urun-draft",
      variantKey: "bc:manual-mini",
    });
    expect(attach.error).toBeNull();
    expect(recipeAllowsAutoDeduct(attach.state.recipes.find((r) => r.variantKey === "bc:manual-mini"))).toBe(
      false,
    );
  });

  it("excludes Katana from active deduct and marks excludeActive", () => {
    const state = importWorkshopRecipePack(withColors(), catalog).state;
    const katana = state.recipes.filter((item) => item.seedId === "katana-excluded");
    expect(katana.length).toBeGreaterThan(0);
    expect(katana.every((item) => item.excludeActive)).toBe(true);
    expect(katana.every((item) => !recipeAllowsAutoDeduct(item))).toBe(true);
  });

  it("keeps black/white elephant variants on separate recipes", () => {
    const state = importWorkshopRecipePack(withColors(), catalog).state;
    const brown = state.recipes.find((item) => item.seedId === "fil-ikili-kahve-fildisi");
    const bw = state.recipes.find((item) => item.seedId === "fil-ikili-siyah-beyaz");
    expect(brown?.variantKey).toBe("bc:ndd-01-khv");
    expect(bw?.variantKey).toBe("bc:octo-fıl-2lı-001");
    expect(brown?.variantKey).not.toBe(bw?.variantKey);
  });
});
