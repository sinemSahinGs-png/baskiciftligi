import { describe, expect, it } from "vitest";

import { decoratePrepCard, type PrepLine, type PrepPackage } from "@/domain/shipping-labels/prep";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { nextHandoffBadges } from "@/domain/shipping-labels/handoff-urgency";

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
    buyerName: "",
  };
  return decoratePrepCard(pkg, {
    cargoReady: false,
    cargoReadyAt: null,
    printStatus: null,
    nowMs: Date.parse("2026-11-30T09:00:00.000Z"),
  });
}

describe("next handoff badges", () => {
  it("badges a variant only when a due package still needs units after earliest allocation", () => {
    const dog = line({ name: "Köpek", barcode: "DOG", quantity: 1 });
    const key = variantIdentity(dog);
    const now = Date.parse("2026-11-30T09:00:00.000Z");
    const soon = card("soon", [dog], "2026-11-30T10:00:00.000Z");
    const later = card("late", [dog], "2026-12-02T10:00:00.000Z");
    const badges = nextHandoffBadges([later, soon], { [key]: 1 }, now);
    expect(badges.has(key)).toBe(false);
    const short = nextHandoffBadges([later, soon], { [key]: 0 }, now);
    expect(short.get(key)?.missing).toBe(1);
  });
});
