import { describe, expect, it } from "vitest";

import { decoratePrepCard, type PrepLine, type PrepPackage } from "@/domain/shipping-labels/prep";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { aggregateSalesByVariant } from "@/domain/workshop-stock/sales";
import {
  adjustFinished,
  allocateFinished,
  buildShortageAlerts,
  buildVariantCoverage,
  confirmPack,
  confirmProduction,
  emptyWorkshopStock,
  filamentAvailableGrams,
  filamentCapacityGrams,
  filamentFillPercent,
  finishedLinesFromPackage,
  hydrateWorkshopStock,
  packingCoverageLabel,
  recipeComplete,
  upsertFilament,
  upsertPackagingRecipe,
  upsertProductRecipe,
  upsertSupply,
} from "@/domain/workshop-stock/logic";

function line(partial: Partial<PrepLine> & Pick<PrepLine, "name" | "barcode">): PrepLine {
  return {
    quantity: 1,
    sku: "",
    color: "",
    variant: "",
    imageUrl: "",
    shortName: "",
    imageSource: "",
    imageMiss: "",
    ...partial,
  };
}

function card(packageId: string, items: PrepLine[], lastDispatchAt: string) {
  const pkg: PrepPackage = {
    packageId,
    orderNumber: `o-${packageId}`,
    items,
    cargoTrackingNumber: "1",
    cargoProviderName: "Trendyol Express",
    trendyolStatus: "Picking",
    orderDate: "2026-11-30T10:00:00.000Z",
    lastDispatchAt,
    origin: "demo",
    buyerName: "Ali",
  };
  return decoratePrepCard(pkg, {
    cargoReady: false,
    cargoReadyAt: null,
    printStatus: null,
    nowMs: Date.parse("2026-11-30T12:00:00.000Z"),
  });
}

describe("workshop stock", () => {
  it("marks incomplete recipes", () => {
    expect(
      recipeComplete({
        variantKey: "bc:x",
        label: "X",
        lines: [],
        minutesPerUnit: 60,
        unitsPerPlate: null,
        minutesPerPlate: null,
      }),
    ).toBe(false);
  });

  it("migrates legacy filament grams into open spool fields", () => {
    const state = hydrateWorkshopStock({
      filaments: [
        {
          id: "f1",
          material: "PLA",
          colorName: "Siyah",
          spoolSku: "PLA-BLK",
          grams: 1950,
        },
      ],
    });
    expect(state.filaments[0]?.openGrams).toBe(1950);
    expect(filamentAvailableGrams(state.filaments[0]!)).toBe(1950);
  });

  it("counts sealed and open filament without double counting", () => {
    let state = emptyWorkshopStock();
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Siyah",
      spoolSku: "PLA-BLK",
      colorHex: "#111111",
      sealedSpools: 2,
      gramsPerSealedSpool: 1000,
      openGrams: 350,
      openCapacityGrams: 1000,
      mode: "add",
    });
    const filament = state.filaments[0]!;
    expect(filamentAvailableGrams(filament)).toBe(2350);
    expect(filamentCapacityGrams(filament)).toBe(3000);
    expect(filamentFillPercent(filament)).toBe(78);
  });

  it("deducts filament once for a production run and ignores retries", () => {
    let state = emptyWorkshopStock();
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Siyah",
      spoolSku: "PLA-BLK",
      grams: 1000,
      mode: "add",
    });
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Beyaz",
      spoolSku: "PLA-WHT",
      grams: 800,
      mode: "add",
    });
    const black = state.filaments[0]!;
    const white = state.filaments[1]!;
    const key = "bc:octo-fil-001-khv";
    state = upsertProductRecipe(state, {
      variantKey: key,
      label: "Fil",
      lines: [
        { filamentId: black.id, gramsPerUnit: 40 },
        { filamentId: white.id, gramsPerUnit: 12 },
      ],
      minutesPerUnit: 180,
      unitsPerPlate: null,
      minutesPerPlate: null,
    });
    const first = confirmProduction(state, { runId: "run-1", variantKey: key, quantity: 2 });
    expect(first.error).toBeNull();
    expect(filamentAvailableGrams(first.state.filaments[0]!)).toBe(920);
    expect(filamentAvailableGrams(first.state.filaments[1]!)).toBe(776);
    expect(first.state.finishedByVariant[key]).toBe(2);
    const retry = confirmProduction(first.state, { runId: "run-1", variantKey: key, quantity: 2 });
    expect(retry.duplicate).toBe(true);
    expect(filamentAvailableGrams(retry.state.filaments[0]!)).toBe(920);
  });

  it("keeps color variants on independent finished counts", () => {
    let state = emptyWorkshopStock();
    const black = "bc:kopek-siyah";
    const white = "bc:kopek-beyaz";
    state = adjustFinished(state, { variantKey: black, mode: "count", quantity: 5 }).state;
    state = adjustFinished(state, { variantKey: white, mode: "count", quantity: 2 }).state;
    expect(state.finishedByVariant[black]).toBe(5);
    expect(state.finishedByVariant[white]).toBe(2);
  });

  it("reserves earliest-due packages and reports coverage", () => {
    const elephant = line({ name: "Fil", barcode: "OCTO-FIL-001-KHV", quantity: 1 });
    const key = variantIdentity(elephant);
    const later = card("late", [elephant], "2026-12-02T10:00:00.000Z");
    const sooner = card("soon", [elephant], "2026-12-01T10:00:00.000Z");
    let state = emptyWorkshopStock();
    state = adjustFinished(state, { variantKey: key, mode: "count", quantity: 5 }).state;
    const coverage = buildVariantCoverage(state, [later, sooner]);
    expect(coverage[key]?.physical).toBe(5);
    expect(coverage[key]?.reserved).toBe(2);
    expect(coverage[key]?.available).toBe(3);
    expect(coverage[key]?.demand).toBe(2);
    expect(coverage[key]?.shortage).toBe(0);

    const oneStock = adjustFinished(emptyWorkshopStock(), {
      variantKey: key,
      mode: "count",
      quantity: 1,
    }).state;
    const allocated = allocateFinished(
      [
        {
          packageId: sooner.packageId,
          orderNumber: sooner.orderNumber,
          lastDispatchAt: sooner.lastDispatchAt,
          variantKey: key,
          name: "Fil",
          quantity: 1,
        },
        {
          packageId: later.packageId,
          orderNumber: later.orderNumber,
          lastDispatchAt: later.lastDispatchAt,
          variantKey: key,
          name: "Fil",
          quantity: 1,
        },
      ].sort((a, b) => Date.parse(a.lastDispatchAt!) - Date.parse(b.lastDispatchAt!)),
      oneStock.finishedByVariant,
    );
    expect(allocated.find((row) => row.packageId === "soon")?.missingQty).toBe(0);
    expect(allocated.find((row) => row.packageId === "late")?.missingQty).toBe(1);
  });

  it("does not deduct filament when computing alerts", () => {
    let state = emptyWorkshopStock();
    state = upsertFilament(state, {
      material: "PLA",
      colorName: "Haki",
      spoolSku: "PLA-HAKI",
      grams: 200,
      mode: "add",
    });
    const gramsBefore = filamentAvailableGrams(state.filaments[0]!);
    const elephant = line({ name: "Fil", barcode: "OCTO-FIL-001-HAK", quantity: 2 });
    const pkg = card("p1", [elephant], "2026-12-01T10:00:00.000Z");
    buildShortageAlerts(state, [pkg], Date.parse("2026-11-30T12:00:00.000Z"));
    expect(filamentAvailableGrams(state.filaments[0]!)).toBe(gramsBefore);
  });

  it("confirms packaging once and consumes finished units", () => {
    let state = emptyWorkshopStock();
    state = upsertSupply(state, { name: "Orta Boy Kutu", units: 5, mode: "add" });
    state = upsertSupply(state, { name: "Mini Boy Kargo Torbası", units: 5, mode: "add" });
    const box = state.supplies[0]!;
    const bag = state.supplies[1]!;
    const key = "bc:ejderha";
    state = upsertPackagingRecipe(state, {
      id: "pack-dragon",
      variantKey: key,
      label: "Ejderha",
      apply: "item",
      lines: [
        { supplyId: box.id, quantity: 1 },
        { supplyId: bag.id, quantity: 1 },
      ],
    });
    state = adjustFinished(state, { variantKey: key, mode: "count", quantity: 3 }).state;
    const first = confirmPack(state, {
      runId: "pack-1",
      packageId: "4399",
      lines: [
        { supplyId: box.id, quantity: 1 },
        { supplyId: bag.id, quantity: 1 },
      ],
      finishedLines: [{ variantKey: key, quantity: 1 }],
    });
    expect(first.error).toBeNull();
    expect(first.state.supplies[0]?.units).toBe(4);
    expect(first.state.finishedByVariant[key]).toBe(2);
    const retry = confirmPack(first.state, {
      runId: "pack-2",
      packageId: "4399",
      lines: [{ supplyId: box.id, quantity: 1 }],
      finishedLines: [{ variantKey: key, quantity: 1 }],
    });
    expect(retry.duplicate).toBe(true);
    expect(retry.state.supplies[0]?.units).toBe(4);
    expect(retry.state.finishedByVariant[key]).toBe(2);
  });

  it("builds packing coverage labels", () => {
    expect(
      packingCoverageLabel(
        { variantKey: "x", physical: 1, reserved: 1, available: 0, demand: 1, shortage: 0 },
        1,
      ),
    ).toContain("1 stokta");
    expect(
      packingCoverageLabel(
        { variantKey: "x", physical: 2, reserved: 2, available: 0, demand: 3, shortage: 1 },
        3,
      ),
    ).toContain("1 üretim gerekli");
  });

  it("aggregates 30-day sales without cancelled packages", () => {
    const now = Date.parse("2026-12-01T12:00:00+03:00");
    const result = aggregateSalesByVariant(
      [
        {
          packageId: "1",
          orderNumber: "A",
          orderDate: "2026-11-20T10:00:00.000Z",
          trendyolStatus: "Delivered",
          items: [{ name: "Fil", quantity: 2, barcode: "OCTO-FIL-001" }],
        },
        {
          packageId: "2",
          orderNumber: "B",
          orderDate: "2026-11-21T10:00:00.000Z",
          trendyolStatus: "Cancelled",
          items: [{ name: "Fil", quantity: 5, barcode: "OCTO-FIL-001" }],
        },
      ],
      now,
      30,
    );
    const key = variantIdentity({
      name: "Fil",
      quantity: 2,
      sku: "",
      barcode: "OCTO-FIL-001",
      color: "",
      variant: "",
      imageUrl: "",
      shortName: "",
      imageSource: "",
      imageMiss: "",
    });
    expect(result.byVariant[key]).toBe(2);
    expect(result.meta.available).toBe(true);
  });

  it("derives finished lines from a package", () => {
    const pkg = card(
      "mix",
      [
        line({ name: "Fil", barcode: "A", quantity: 2 }),
        line({ name: "Vazo", barcode: "B", quantity: 1 }),
      ],
      "2026-12-01T10:00:00.000Z",
    );
    expect(finishedLinesFromPackage(pkg)).toEqual([
      { variantKey: "bc:a", quantity: 2 },
      { variantKey: "bc:b", quantity: 1 },
    ]);
  });
});
