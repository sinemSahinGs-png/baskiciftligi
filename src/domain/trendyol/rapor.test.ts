import { describe, expect, it } from "vitest";

import { advisePriceBarem, baremCodeFor } from "@/domain/trendyol/rapor-pricing";
import { buildRaporSnapshot, resolveRaporWindow } from "@/domain/trendyol/rapor";
import { estimateViewBand } from "@/domain/trendyol/rapor-signals";
import { buildTerminSnapshot } from "@/domain/trendyol/rapor-termin";
import type { SalesLineInput } from "@/domain/workshop-stock/sales";

function pkg(
  partial: Pick<SalesLineInput, "packageId" | "orderDate"> & {
    items: SalesLineInput["items"];
    status?: string;
    lastDispatchAt?: string | null;
    totalPriceTry?: number | null;
  },
): SalesLineInput {
  return {
    packageId: partial.packageId,
    orderNumber: `o-${partial.packageId}`,
    orderDate: partial.orderDate,
    trendyolStatus: partial.status ?? "Picking",
    items: partial.items,
    lastDispatchAt: partial.lastDispatchAt,
    totalPriceTry: partial.totalPriceTry,
  };
}

describe("trendyol rapor snapshot", () => {
  it("resolves last_7 window with 7 day span", () => {
    const window = resolveRaporWindow({ kind: "last_7" }, Date.parse("2026-12-08T12:00:00+03:00"));
    expect(window.daySpan).toBe(7);
    expect(window.label).toBe("Son 7 gün");
  });

  it("ranks products and emits expert pricing termin visibility", () => {
    const nowMs = Date.parse("2026-12-08T15:00:00+03:00");
    const packages = [
      pkg({
        packageId: "1",
        orderDate: "2026-12-07T10:00:00.000Z",
        lastDispatchAt: "2026-12-09T10:00:00.000Z",
        totalPriceTry: 450,
        items: [
          {
            name: "Fil Biblo",
            quantity: 5,
            barcode: "FIL-1",
            sku: "FIL-1",
            color: "Siyah",
            variant: "",
          },
        ],
      }),
      pkg({
        packageId: "2",
        orderDate: "2026-12-06T10:00:00.000Z",
        lastDispatchAt: "2026-12-08T06:00:00.000Z",
        totalPriceTry: 270,
        items: [
          {
            name: "Fil Biblo",
            quantity: 3,
            barcode: "FIL-1",
            sku: "FIL-1",
            color: "Siyah",
            variant: "",
          },
        ],
      }),
      pkg({
        packageId: "3",
        orderDate: "2026-12-05T10:00:00.000Z",
        lastDispatchAt: "2026-12-07T10:00:00.000Z",
        totalPriceTry: 99,
        items: [
          {
            name: "Ejderha",
            quantity: 1,
            barcode: "DRG-1",
            sku: "DRG-1",
            color: "Mavi",
            variant: "",
          },
        ],
      }),
    ];
    const snapshot = buildRaporSnapshot({
      packages,
      period: { kind: "last_7" },
      nowMs,
      catalog: [
        {
          barcode: "COLD-1",
          title: "Soğuk Ürün",
          quantity: 40,
          onSale: true,
          saleTry: 189,
          listTry: 399,
        },
        {
          barcode: "FIL-1",
          title: "Fil Biblo",
          quantity: 4,
          onSale: true,
          saleTry: 149,
          listTry: 179,
        },
      ],
      signals: [
        {
          barcode: "COLD-1",
          rating: null,
          ratingCount: 0,
          favoriteCount: 2,
        },
        {
          barcode: "FIL-1",
          rating: 4.6,
          ratingCount: 22,
          favoriteCount: 80,
        },
        {
          barcode: "DRG-1",
          rating: 3.2,
          ratingCount: 4,
          favoriteCount: 55,
        },
      ],
    });

    expect(snapshot.totals.satilanAdet).toBe(9);
    expect(snapshot.products[0]?.barcode).toBe("FIL-1");
    expect(snapshot.products[0]?.tier).toBe("hot");
    expect(snapshot.products.some((row) => row.barcode === "COLD-1")).toBe(true);
    expect(snapshot.advice.length).toBeGreaterThan(0);
    expect(snapshot.expert.narratives.length).toBeGreaterThan(0);
    expect(snapshot.expert.progressScore).toBeGreaterThan(0);
    expect(snapshot.expert.weeklyPlan.length).toBeGreaterThan(0);
    expect(snapshot.termin.withPromise).toBeGreaterThan(0);
    expect(snapshot.visibility.some((v) => v.barcode === "COLD-1")).toBe(true);
    expect(
      snapshot.pricing.some(
        (p) =>
          p.action === "fix_cargo" ||
          p.action === "raise" ||
          p.action === "cut" ||
          p.action === "anchor",
      ),
    ).toBe(true);
    expect(snapshot.season.phase).toBe("peak_yilbasi");
    expect(snapshot.funnel.source).toBe("none");
    expect(snapshot.coverageNote.toLocaleLowerCase("tr-TR")).toContain("görüntülenme");
  });

  it("maps psychological barem codes", () => {
    expect(baremCodeFor(149)).toContain("149");
    const raise = advisePriceBarem({
      barcode: "X",
      productName: "Hot",
      saleTry: 249,
      listTry: 279,
      tier: "hot",
      stockQty: 3,
      rating: 4.8,
      unitCount: 8,
    });
    expect(raise?.action).toBe("raise");
    expect(raise?.suggestedSaleTry).toBeGreaterThan(249);
  });

  it("flags 249→199 campaign as cargo trap and never cuts below 200", () => {
    const trap = advisePriceBarem({
      barcode: "Y",
      productName: "Kampanya",
      saleTry: 199,
      listTry: 249,
      tier: "soft",
      stockQty: 40,
      rating: 4,
      unitCount: 1,
    });
    expect(trap?.action).toBe("fix_cargo");
    expect(trap?.campaignTrap).toBe(true);
    expect(trap?.suggestedSaleTry).toBeGreaterThanOrEqual(200);

    const softCut = advisePriceBarem({
      barcode: "Z",
      productName: "Soft249",
      saleTry: 249,
      listTry: 279,
      tier: "soft",
      stockQty: 40,
      rating: 4,
      unitCount: 1,
    });
    expect(softCut?.action).toBe("cut");
    expect(softCut?.suggestedSaleTry).toBeGreaterThanOrEqual(200);
  });

  it("estimates view bands without inventing official panel views", () => {
    const low = estimateViewBand({
      ratingCount: 0,
      favoriteCount: 3,
      unitsPerDay: 0,
      onSale: true,
    });
    expect(low.viewBand === "cok_dusuk" || low.viewBand === "dusuk" || low.viewBand === "bilinmiyor").toBe(
      true,
    );
  });

  it("builds termin lengthen when overdue picking packs exist", () => {
    const nowMs = Date.parse("2026-12-08T15:00:00+03:00");
    const termin = buildTerminSnapshot(
      [
        pkg({
          packageId: "late",
          orderDate: "2026-12-05T10:00:00.000Z",
          lastDispatchAt: "2026-12-07T10:00:00.000Z",
          status: "Picking",
          items: [{ name: "A", quantity: 1, barcode: "A", sku: "A", color: "", variant: "" }],
        }),
        pkg({
          packageId: "late2",
          orderDate: "2026-12-05T12:00:00.000Z",
          lastDispatchAt: "2026-12-07T12:00:00.000Z",
          status: "Picking",
          items: [{ name: "B", quantity: 1, barcode: "B", sku: "B", color: "", variant: "" }],
        }),
        pkg({
          packageId: "late3",
          orderDate: "2026-12-06T08:00:00.000Z",
          lastDispatchAt: "2026-12-07T20:00:00.000Z",
          status: "Picking",
          items: [{ name: "C", quantity: 1, barcode: "C", sku: "C", color: "", variant: "" }],
        }),
      ],
      nowMs,
    );
    expect(termin.overdue).toBeGreaterThan(0);
    expect(termin.action).toBe("lengthen");
    expect(termin.steps.length).toBeGreaterThan(0);
  });
});
