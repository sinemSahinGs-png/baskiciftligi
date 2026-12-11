import { describe, expect, it } from "vitest";

import { aggregatePickingVariants } from "@/domain/shipping-labels/daily-variant-tally";
import {
  expandPrepLinesForPacking,
  findKitContents,
  kitPieceTotal,
} from "@/domain/shipping-labels/kit-contents";
import { decoratePrepCard, type PrepLine, type PrepPackage } from "@/domain/shipping-labels/prep";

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

describe("Yılbaşı 36'lı kit contents", () => {
  it("matches BC-YB-3LU-002 as 36-piece kit", () => {
    const kit = findKitContents({
      barcode: "BC-YB-3LU-002",
      sku: "",
      name: "Yılbaşı · Kahverengi",
    });
    expect(kit).not.toBeNull();
    expect(kitPieceTotal(kit!)).toBe(36);
    expect(kit!.parts.map((part) => [part.shortName, part.quantity])).toEqual([
      ["Geyik", 12],
      ["Noel Baba", 12],
      ["Kurabiye", 12],
    ]);
  });

  it("matches short Yılbaşı · Kahverengi title without barcode", () => {
    const kit = findKitContents({
      barcode: "",
      sku: "",
      name: "Yılbaşı · Kahverengi",
    });
    expect(kit).not.toBeNull();
    expect(kitPieceTotal(kit!)).toBe(36);
  });

  it("expands one kit sale into 12+12+12 packing lines", () => {
    const expanded = expandPrepLinesForPacking([
      line({
        name: "Yılbaşı Hediyelik Anahtarlık 36lı Paket",
        barcode: "BC-YB-3LU-002",
        color: "Kahverengi",
        quantity: 1,
      }),
    ]);
    expect(expanded).toHaveLength(3);
    expect(expanded.map((row) => row.quantity).sort((a, b) => a - b)).toEqual([12, 12, 12]);
  });

  it("counts kit pieces in packing tally instead of ×1", () => {
    const pkg: PrepPackage = {
      packageId: "p-kit",
      orderNumber: "o1",
      items: [
        line({
          name: "Yılbaşı Hediyelik Anahtarlık 36lı Paket",
          barcode: "BC-YB-3LU-002",
          color: "Kahverengi",
          quantity: 1,
        }),
      ],
      cargoTrackingNumber: "1",
      cargoProviderName: "Trendyol Express",
      trendyolStatus: "Picking",
      orderDate: "2026-12-04T10:00:00.000Z",
      lastDispatchAt: "2026-12-05T10:00:00.000Z",
      origin: "demo",
      buyerName: "",
    };
    const card = decoratePrepCard(pkg, {
      cargoReady: false,
      cargoReadyAt: null,
      printStatus: null,
      nowMs: Date.parse("2026-12-04T12:00:00.000Z"),
    });
    const rows = aggregatePickingVariants([card]);
    expect(rows).toHaveLength(3);
    expect(rows.reduce((sum, row) => sum + row.required, 0)).toBe(36);
    expect(rows.find((row) => row.name === "Geyik")?.required).toBe(12);
    expect(rows.find((row) => row.name === "Noel Baba")?.required).toBe(12);
    expect(rows.find((row) => /Kurabiye/i.test(row.name))?.required).toBe(12);
  });
});
