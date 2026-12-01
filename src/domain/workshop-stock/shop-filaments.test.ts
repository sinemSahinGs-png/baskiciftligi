import { describe, expect, it } from "vitest";

import { emptyWorkshopStock } from "@/domain/workshop-stock/logic";
import {
  SHOP_PLA_FILAMENTS,
  applyShopFilamentSealedCountsOnce,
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
    const edited = {
      ...first,
      filaments: first.filaments.map((item) =>
        item.id === "octo-pla-siyah" ? { ...item, sealedSpools: 9, grams: 9000 } : item,
      ),
    };
    const second = applyShopFilamentSealedCountsOnce(edited);
    expect(second.filaments.find((item) => item.id === "octo-pla-siyah")?.sealedSpools).toBe(9);
  });
});
