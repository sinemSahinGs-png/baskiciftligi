import { describe, expect, it } from "vitest";

import {
  allocateDailyCountsToPackages,
  sortPrepCardsByCountReadiness,
} from "@/domain/shipping-labels/packing-count-allocation";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { decoratePrepCard, type PrepLine, type PrepPackage } from "@/domain/shipping-labels/prep";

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

function card(
  packageId: string,
  items: PrepLine[],
  lastDispatchAt: string,
  cargoReady = false,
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
    cargoReady,
    cargoReadyAt: cargoReady ? "2026-12-01T10:00:00.000Z" : null,
    printStatus: null,
    nowMs: Date.parse("2026-11-30T09:00:00.000Z"),
  });
}

describe("allocateDailyCountsToPackages", () => {
  it("feeds the earliest-due package first when counts are scarce", () => {
    const dog = line({ name: "Köpek", barcode: "DOG", quantity: 1 });
    const key = variantIdentity(dog);
    const soon = card("soon", [dog], "2026-11-30T10:00:00.000Z");
    const later = card("later", [dog], "2026-12-02T10:00:00.000Z");
    const map = allocateDailyCountsToPackages([later, soon], { [key]: 1 });
    expect(map.get("soon")?.status).toBe("ready");
    expect(map.get("later")?.status).toBe("empty");
  });

  it("marks multi-line packages partial when only one line is covered", () => {
    const dog = line({ name: "Köpek", barcode: "DOG", quantity: 1 });
    const fil = line({ name: "Fil", barcode: "FIL", quantity: 1 });
    const mixed = card("mix", [dog, fil], "2026-11-30T10:00:00.000Z");
    const map = allocateDailyCountsToPackages([mixed], {
      [variantIdentity(dog)]: 1,
    });
    const row = map.get("mix");
    expect(row?.status).toBe("partial");
    expect(row?.fillRatio).toBe(0.5);
  });

  it("sorts count-ready packages below open ones", () => {
    const dog = line({ name: "Köpek", barcode: "DOG", quantity: 1 });
    const key = variantIdentity(dog);
    const open = card("open", [dog], "2026-12-04T10:00:00.000Z");
    const countReady = card("count", [dog], "2026-12-01T10:00:00.000Z");
    const cargo = card("cargo", [dog], "2026-11-30T10:00:00.000Z", true);
    const readiness = allocateDailyCountsToPackages([open, countReady, cargo], {
      [key]: 1,
    });
    const sorted = sortPrepCardsByCountReadiness(
      [cargo, countReady, open],
      readiness,
    );
    expect(sorted.map((pkg) => pkg.packageId)).toEqual(["open", "count", "cargo"]);
  });

  it("fills Yılbaşı 36'lı kit from piece counts, not ×1 kit barcode", () => {
    const kit = line({
      name: "Yılbaşı · Kahverengi",
      barcode: "BC-YB-3LU-002",
      color: "Kahverengi",
      quantity: 1,
    });
    const pkg = card("kit", [kit], "2026-12-04T10:00:00.000Z");
    const geyik = variantIdentity({
      ...kit,
      barcode: "YKA-01-GYK",
      sku: "YKA-01-GYK",
      name: "Geyik Anahtarlık",
      shortName: "Geyik",
    });
    const noel = variantIdentity({
      ...kit,
      barcode: "YKA-01-NOEL",
      sku: "YKA-01-NOEL",
      name: "Noel Baba Anahtarlık",
      shortName: "Noel Baba",
    });
    const kurabiye = variantIdentity({
      ...kit,
      barcode: "YKA-01-KRBY",
      sku: "YKA-01-KRBY",
      name: "Kurabiye Adam Anahtarlık",
      shortName: "Kurabiye",
    });

    const partial = allocateDailyCountsToPackages([pkg], { [geyik]: 12 });
    expect(partial.get("kit")?.status).toBe("partial");
    expect(partial.get("kit")?.neededUnits).toBe(36);
    expect(partial.get("kit")?.coveredUnits).toBe(12);

    const ready = allocateDailyCountsToPackages([pkg], {
      [geyik]: 12,
      [noel]: 12,
      [kurabiye]: 12,
    });
    expect(ready.get("kit")?.status).toBe("ready");
    expect(ready.get("kit")?.coveredUnits).toBe(36);
  });
});
