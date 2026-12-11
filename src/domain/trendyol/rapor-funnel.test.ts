import { describe, expect, it } from "vitest";

import { buildFunnelInsights, parseFunnelCsv } from "@/domain/trendyol/rapor-funnel";
import { buildSeasonSnapshot, tagSeason } from "@/domain/trendyol/rapor-season";
import type { RaporProductRow } from "@/domain/trendyol/rapor";

describe("funnel csv + season", () => {
  it("parses favori görüntülenme style csv", () => {
    const csv = [
      "Barkod;Ürün Adı;Toplam Görüntülenme;Satıcı Görüntülenme;Sepete Eklenme;Brüt Sipariş Adedi;Aktif Favori;Satışa Dönüş Oranı",
      "ABC;Fil Biblo;1000;400;50;10;80;2,5",
      "DEF;Yılbaşı Süsü;200;180;40;1;90;0,5",
    ].join("\n");
    const rows = parseFunnelCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.sellerViews).toBe(400);
    expect(rows[0]?.addToCart).toBe(50);
    const insights = buildFunnelInsights(rows);
    expect(insights.some((i) => i.kind === "fav_no_sale" || i.kind === "cart_no_order")).toBe(
      true,
    );
  });

  it("tags yılbaşı and builds december peak plan", () => {
    expect(tagSeason("Octo Studio Yılbaşı Hediyelik")).toBe("yilbasi");
    expect(tagSeason("Fil Biblo Masaüstü")).toBe("evergreen");
    const products = [
      {
        key: "1",
        name: "Yılbaşı Süsü",
        shortName: "Yılbaşı Süsü",
        color: "",
        barcode: "YB-1",
        sku: "",
        imageUrl: "",
        unitCount: 10,
        orderCount: 4,
        sharePct: 40,
        unitsPerDay: 1.4,
        priorUnitCount: 2,
        trendPct: 100,
        stockQty: 30,
        onSale: true,
        productUrl: "",
        tier: "hot",
        saleTry: 199,
        listTry: 249,
        rating: null,
        ratingCount: null,
        favoriteCount: null,
        viewBand: "orta",
        estimatedDailyViews: 40,
        engagementToSalePct: null,
        visibilityScore: 50,
      },
    ] as RaporProductRow[];
    const season = buildSeasonSnapshot(products, Date.parse("2026-12-08T12:00:00+03:00"));
    expect(season.phase).toBe("peak_yilbasi");
    expect(season.seasonalSharePct).toBeGreaterThan(0);
    expect(season.addIdeas.length).toBeGreaterThan(0);
  });
});
