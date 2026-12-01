import { describe, expect, it } from "vitest";

import {
  aggregatePickingVariants,
  packingQueueTotals,
  tallyFillPercent,
  tallyRemainder,
  variantIdentity,
} from "@/domain/shipping-labels/daily-variant-tally";
import {
  decoratePrepCard,
  type PrepLine,
  type PrepPackage,
} from "@/domain/shipping-labels/prep";

function line(partial: Partial<PrepLine> & Pick<PrepLine, "name">): PrepLine {
  return {
    quantity: 1,
    sku: "",
    barcode: "",
    color: "",
    variant: "",
    imageUrl: "",
    shortName: "",
    imageSource: "",
    imageMiss: "",
    ...partial,
  };
}

function card(
  packageId: string,
  items: PrepLine[],
  lastDispatchAt: string | null = "2026-12-01T10:00:00.000Z",
) {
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
    buyerName: "",
  };
  return decoratePrepCard(pkg, {
    cargoReady: false,
    cargoReadyAt: null,
    printStatus: null,
    nowMs: Date.parse("2026-11-30T12:00:00.000Z"),
  });
}

describe("daily variant tally", () => {
  it("keeps the same title in different colors on separate rows", () => {
    const black = line({
      name: "Köpek Organizer",
      color: "Siyah",
      barcode: "111",
      quantity: 1,
    });
    const white = line({
      name: "Köpek Organizer",
      color: "Beyaz",
      barcode: "222",
      quantity: 2,
    });
    const rows = aggregatePickingVariants([
      card("p1", [black]),
      card("p2", [white]),
      card("p3", [black, white]),
    ]);
    expect(rows).toHaveLength(2);
    const siyah = rows.find((row) => row.variantLabel === "Siyah");
    const beyaz = rows.find((row) => row.variantLabel === "Beyaz");
    expect(siyah?.required).toBe(2);
    expect(beyaz?.required).toBe(4);
    expect(variantIdentity(black)).not.toBe(variantIdentity(white));
  });

  it("sums quantities across packages and keeps a stable name order", () => {
    const dog = line({ name: "Köpek Organizer", barcode: "dog", quantity: 3 });
    const elephant = line({ name: "Fil Biblo", sku: "fil-w", color: "Beyaz", quantity: 1 });
    const first = aggregatePickingVariants([card("b", [elephant]), card("a", [dog])]);
    const second = aggregatePickingVariants([
      card("a", [dog]),
      card("b", [elephant]),
      card("c", [dog]),
    ]);
    expect(first.map((row) => row.key)).toEqual(second.map((row) => row.key));
    expect(second.find((row) => row.key === "bc:dog")?.required).toBe(6);
  });

  it("caps the visual fill at 100% and reports surplus separately", () => {
    expect(tallyFillPercent(3, 8)).toBe(37.5);
    expect(tallyFillPercent(12, 8)).toBe(100);
    expect(tallyRemainder(3, 8)).toEqual({ remaining: 5, surplus: 0, complete: false });
    expect(tallyRemainder(10, 8)).toEqual({ remaining: 0, surplus: 2, complete: true });
  });

  it("does not let surplus on one variant hide a shortage on another", () => {
    expect(
      packingQueueTotals(
        [
          { key: "a", required: 2 },
          { key: "b", required: 5 },
        ],
        { a: 9, b: 1 },
      ),
    ).toEqual({ ready: 3, missing: 4 });
  });

  it("ignores cargo-ready packages in packing demand", () => {
    const tree = line({ name: "Çam Ağacı", barcode: "VRG01", quantity: 1 });
    const open = card("open", [tree]);
    const readyPkg: PrepPackage = {
      packageId: "ready",
      orderNumber: "o-ready",
      items: [line({ name: "Çam Ağacı", barcode: "VRG01", quantity: 1 })],
      cargoTrackingNumber: "1",
      cargoProviderName: "Trendyol Express",
      trendyolStatus: "Picking",
      orderDate: "2026-11-30T10:00:00.000Z",
      lastDispatchAt: "2026-12-01T10:00:00.000Z",
      origin: "demo",
      buyerName: "",
    };
    const ready = decoratePrepCard(readyPkg, {
      cargoReady: true,
      cargoReadyAt: "2026-12-01T11:00:00.000Z",
      printStatus: null,
      nowMs: Date.parse("2026-11-30T12:00:00.000Z"),
    });
    const rows = aggregatePickingVariants([
      open,
      ready,
      card("open2", [line({ name: "Çam Ağacı", barcode: "VRG01", quantity: 2 })]),
    ]);
    expect(rows.find((row) => row.key === "bc:vrg01")?.required).toBe(3);
  });
});
