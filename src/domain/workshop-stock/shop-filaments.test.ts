import { describe, expect, it } from "vitest";

import { emptyWorkshopStock } from "@/domain/workshop-stock/logic";
import {
  SHOP_PLA_FILAMENTS,
  SHOP_PLA_COUNT_IMPORT_ID_EXTRA,
  applyShopFilamentSealedCountsOnce,
  dedupeShopFilaments,
  ensureShopFilaments,
  filamentDisplayName,
} from "@/domain/workshop-stock/shop-filaments";

describe("shop filaments", () => {
  it("seeds all shop PLA colors once without wiping grams", () => {
    const first = ensureShopFilaments(emptyWorkshopStock());
    expect(first.filaments.length).toBeGreaterThanOrEqual(SHOP_PLA_FILAMENTS.length);
    const withGrams = {
      ...first,
      filaments: first.filaments.map((item, index) =>
        index === 0 ? { ...item, openGrams: 250, grams: 250 } : item,
      ),
    };
    const second = ensureShopFilaments(withGrams);
    expect(second.filaments.find((item) => item.id === SHOP_PLA_FILAMENTS[0]!.id)?.openGrams).toBe(
      250,
    );
    expect(second.filaments.length).toBeGreaterThanOrEqual(SHOP_PLA_FILAMENTS.length);
  });

  it("formats display names without brand noise", () => {
    expect(filamentDisplayName({ colorName: "Haki", material: "PLA" })).toBe("Haki PLA");
  });

  it("applies sealed spool counts only once", () => {
    const first = applyShopFilamentSealedCountsOnce(emptyWorkshopStock());
    expect(first.filaments.find((item) => item.id === "octo-pla-siyah")?.sealedSpools).toBe(4);
    expect(first.filaments.find((item) => item.id === "octo-pla-mermer")?.sealedSpools).toBe(3);
    expect(first.filaments.find((item) => item.id === "octo-pla-kirmizi")?.sealedSpools).toBe(3);
    expect(first.filaments.find((item) => item.id === "octo-pla-altin")?.sealedSpools).toBe(3);
    expect(first.filaments.find((item) => item.id === "octo-pla-mavi")?.sealedSpools).toBe(1);
    expect(first.appliedOpeningImports).toContain(SHOP_PLA_COUNT_IMPORT_ID_EXTRA);
    const edited = {
      ...first,
      filaments: first.filaments.map((item) =>
        item.id === "octo-pla-siyah" ? { ...item, sealedSpools: 9, grams: 9000 } : item,
      ),
    };
    const second = applyShopFilamentSealedCountsOnce(edited);
    expect(second.filaments.find((item) => item.id === "octo-pla-siyah")?.sealedSpools).toBe(9);
  });

  it("merges duplicate PLA colors into one shop row", () => {
    const seeded = ensureShopFilaments(emptyWorkshopStock());
    const withDupes = {
      ...seeded,
      filaments: [
        ...seeded.filaments,
        {
          id: "legacy-siyah-1",
          material: "PLA",
          colorName: "Siyah",
          colorHex: "#111",
          spoolSku: "LEGACY1",
          sealedSpools: 1,
          gramsPerSealedSpool: 1000,
          openGrams: 0,
          openCapacityGrams: null,
          grams: 1000,
        },
        {
          id: "legacy-kahve-1",
          material: "PLA",
          colorName: "Kahve",
          colorHex: "#643",
          spoolSku: "LEGACYK",
          sealedSpools: 2,
          gramsPerSealedSpool: 1000,
          openGrams: 0,
          openCapacityGrams: null,
          grams: 2000,
        },
      ],
      recipes: [
        {
          variantKey: "x",
          label: "x",
          lines: [{ filamentId: "legacy-siyah-1", gramsPerUnit: 10 }],
          minutesPerUnit: null,
          unitsPerPlate: null,
          minutesPerPlate: null,
          components: [
            {
              id: "a",
              label: "a",
              role: "single" as const,
              colorHint: "Siyah",
              grams: 10,
              minutes: null,
              filamentId: "legacy-siyah-1",
              rateKind: "solid" as const,
            },
          ],
        },
      ],
    };
    const merged = dedupeShopFilaments(withDupes);
    const siyah = merged.filaments.filter(
      (item) => item.material === "PLA" && item.colorName === "Siyah",
    );
    const kahve = merged.filaments.filter(
      (item) =>
        item.material === "PLA" &&
        (item.colorName === "Kahverengi" || item.colorName === "Kahve"),
    );
    expect(siyah).toHaveLength(1);
    expect(siyah[0]?.id).toBe("octo-pla-siyah");
    expect(siyah[0]?.sealedSpools).toBeGreaterThanOrEqual(1);
    expect(kahve).toHaveLength(1);
    expect(kahve[0]?.id).toBe("octo-pla-kahverengi");
    expect(merged.recipes[0]?.lines[0]?.filamentId).toBe("octo-pla-siyah");
    expect(merged.filaments.some((item) => item.id === "legacy-siyah-1")).toBe(false);
  });
});
