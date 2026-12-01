import { describe, expect, it } from "vitest";

import { emptyWorkshopStock } from "@/domain/workshop-stock/logic";
import {
  SHOP_PLA_FILAMENTS,
  ensureShopFilaments,
  filamentDisplayName,
} from "@/domain/workshop-stock/shop-filaments";

describe("shop filaments", () => {
  it("seeds all shop PLA colors once without wiping grams", () => {
    const first = ensureShopFilaments(emptyWorkshopStock());
    expect(first.filaments).toHaveLength(SHOP_PLA_FILAMENTS.length);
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
    expect(second.filaments).toHaveLength(SHOP_PLA_FILAMENTS.length);
  });

  it("formats display names without brand noise", () => {
    expect(filamentDisplayName({ colorName: "Haki", material: "PLA" })).toBe("Haki PLA");
  });
});
