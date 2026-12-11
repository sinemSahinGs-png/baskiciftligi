import { describe, expect, it } from "vitest";

import { buildBuyboxSnapshot } from "@/domain/trendyol/rapor-buybox";

describe("buybox alerts", () => {
  it("lists multi-seller products even when holding buybox", () => {
    const snapshot = buildBuyboxSnapshot({
      previous: [],
      current: [
        {
          barcode: "A",
          productName: "Fil",
          saleTry: 249,
          buyboxOrder: 1,
          buyboxPrice: 249,
          hasMultipleSeller: true,
          secondBuyboxPrice: 259,
        },
        {
          barcode: "SOLO",
          productName: "Tek satıcı",
          saleTry: 99,
          buyboxOrder: 1,
          buyboxPrice: 99,
          hasMultipleSeller: false,
          secondBuyboxPrice: null,
        },
      ],
    });
    expect(snapshot.multiSellerCount).toBe(1);
    expect(snapshot.alerts).toHaveLength(1);
    expect(snapshot.alerts[0]?.kind).toBe("rival");
    expect(snapshot.alerts[0]?.hasMultipleSeller).toBe(true);
  });

  it("marks lost when order leaves 1 on contested SKU", () => {
    const snapshot = buildBuyboxSnapshot({
      previous: [{ barcode: "A", buyboxOrder: 1 }],
      current: [
        {
          barcode: "A",
          productName: "Fil",
          saleTry: 249,
          buyboxOrder: 3,
          buyboxPrice: 219,
          hasMultipleSeller: true,
          secondBuyboxPrice: 229,
        },
      ],
    });
    expect(snapshot.alerts[0]?.kind).toBe("lost");
    expect(snapshot.lostCount).toBe(1);
  });

  it("flags rival ahead when not holding", () => {
    const snapshot = buildBuyboxSnapshot({
      previous: [],
      current: [
        {
          barcode: "C",
          productName: "Anahtarlık",
          saleTry: 89,
          buyboxOrder: 4,
          buyboxPrice: 79,
          hasMultipleSeller: true,
          secondBuyboxPrice: 82,
        },
      ],
    });
    expect(snapshot.alerts[0]?.kind).toBe("still_out");
    expect(snapshot.multiSellerCount).toBe(1);
  });
});
