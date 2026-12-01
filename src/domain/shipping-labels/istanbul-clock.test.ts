import { describe, expect, it } from "vitest";

import {
  nextCourierAtMs,
  remainingLabel,
} from "@/domain/shipping-labels/istanbul-clock";
import {
  classifyPrepPackage,
  decoratePrepCard,
  filterPrepCards,
  sortPrepCards,
  type PrepPackage,
} from "@/domain/shipping-labels/prep";

/** 30 Kas 2026 12:59 Europe/Istanbul */
const BEFORE_CUTOFF = Date.parse("2026-11-30T09:59:00.000Z");
/** 30 Kas 2026 13:00 Europe/Istanbul */
const AT_CUTOFF = Date.parse("2026-11-30T10:00:00.000Z");
const TODAY_13 = Date.parse("2026-11-30T10:00:00.000Z");
const TOMORROW_13 = Date.parse("2026-12-01T10:00:00.000Z");

function pkg(partial: Partial<PrepPackage> & Pick<PrepPackage, "packageId">): PrepPackage {
  return {
    orderNumber: `ord-${partial.packageId}`,
    items: [{ name: "Ürün", quantity: 1, sku: "SKU", barcode: "", color: "", variant: "", imageUrl: "", shortName: "", imageSource: "", imageMiss: "" }],
    cargoTrackingNumber: "7280027504000001",
    cargoProviderName: "Trendyol Express",
    trendyolStatus: "Picking",
    orderDate: "2026-11-29T10:00:00.000Z",
    lastDispatchAt: null,
    origin: "demo",
    buyerName: "",
    ...partial,
  };
}

describe("Istanbul courier cutoff", () => {
  it("uses today's 13:00 before cutoff", () => {
    expect(nextCourierAtMs(BEFORE_CUTOFF)).toBe(TODAY_13);
  });

  it("uses tomorrow's 13:00 at and after cutoff", () => {
    expect(nextCourierAtMs(AT_CUTOFF)).toBe(TOMORROW_13);
    expect(nextCourierAtMs(AT_CUTOFF + 60_000)).toBe(TOMORROW_13);
  });
});

describe("prep urgency", () => {
  it("does not invent a countdown without a verified last-dispatch date", () => {
    const result = classifyPrepPackage({
      cargoReady: false,
      lastDispatchAt: null,
      nowMs: AT_CUTOFF,
      nextCourierMs: TOMORROW_13,
    });
    expect(result.tone).toBe("amber");
    expect(result.reasons).toContain("Son gönderim tarihi yok");
    expect(remainingLabel(Number.NaN)).toBe("");
  });

  it("marks a package red after 13:00 if it must leave before tomorrow 13:00", () => {
    const due = Date.parse("2026-12-01T08:00:00.000Z");
    const result = classifyPrepPackage({
      cargoReady: false,
      lastDispatchAt: new Date(due).toISOString(),
      nowMs: AT_CUTOFF,
      nextCourierMs: TOMORROW_13,
    });
    expect(result.tone).toBe("red");
    expect(result.reasons).toContain("Sonraki kuryeyi bekleyemez");
  });

  it("keeps cargo-ready green even when overdue, with Gecikti", () => {
    const result = classifyPrepPackage({
      cargoReady: true,
      lastDispatchAt: new Date(AT_CUTOFF - 3_600_000).toISOString(),
      nowMs: AT_CUTOFF,
      nextCourierMs: TOMORROW_13,
    });
    expect(result.tone).toBe("green");
    expect(result.reasons).toContain("Gecikti");
  });

  it("sorts urgent first, then other open, then ready; nearest due first", () => {
    const nowMs = AT_CUTOFF;
    const cards = sortPrepCards([
      decoratePrepCard(pkg({ packageId: "ready-late", lastDispatchAt: new Date(nowMs - 1000).toISOString() }), {
        cargoReady: true,
        cargoReadyAt: new Date(nowMs).toISOString(),
        printStatus: "unprinted",
        nowMs,
      }),
      decoratePrepCard(pkg({ packageId: "amber-later", lastDispatchAt: "2026-12-04T10:00:00.000Z" }), {
        cargoReady: false,
        cargoReadyAt: null,
        printStatus: "unprinted",
        nowMs,
      }),
      decoratePrepCard(pkg({ packageId: "red-soon", lastDispatchAt: "2026-12-01T06:00:00.000Z" }), {
        cargoReady: false,
        cargoReadyAt: null,
        printStatus: "printed",
        nowMs,
      }),
    ]);
    expect(cards.map((card) => card.packageId)).toEqual([
      "red-soon",
      "amber-later",
      "ready-late",
    ]);
    expect(cards[0]?.barcodePrinted).toBe(true);
    expect(cards[0]?.cargoReady).toBe(false);
    expect(filterPrepCards(cards, "barkod-basildi")).toHaveLength(1);
    expect(filterPrepCards(cards, "kargo-hazir")).toHaveLength(1);
  });
});
