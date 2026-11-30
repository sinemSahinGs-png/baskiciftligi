import { describe, expect, it } from "vitest";

import {
  classifyStorefrontCategory,
  hostedCategorySlugForStorefront,
  nextProductCategorySlugs,
} from "./classify-storefront-category";

describe("storefront product classification", () => {
  it("places live catalog titles into hosted shop slugs", () => {
    expect(
      classifyStorefrontCategory("Anne ve Yavru Kedi Figürlü Dekoratif Biblo"),
    ).toBe("figur-heykel");
    expect(
      classifyStorefrontCategory("Beyaz Bubble Vazo Baloncuklu Dekoratif Modern Vazo"),
    ).toBe("dekorasyon-yasam");
    expect(
      classifyStorefrontCategory("Dekoratif Masa Lambası İnsan Figürlü Siyah Abajur"),
    ).toBe("dekorasyon-yasam");
    expect(
      classifyStorefrontCategory("Moai Vision Dekoratif Gözlük Standı"),
    ).toBe("masaustu-fonksiyonel");
    expect(
      classifyStorefrontCategory("Duvar Tipi Anahtarlık Askısı Raflı 7 Kancalı"),
    ).toBe("masaustu-fonksiyonel");
    expect(
      classifyStorefrontCategory("Spiral Stres Yıldızı Fidget Oyuncak"),
    ).toBe("oyuncak-hareketli-modeller");
    expect(
      classifyStorefrontCategory("Hareketli Eklemli Ejderha Figürü 3D Baskı Esnek Dragon"),
    ).toBe("oyuncak-hareketli-modeller");
    expect(
      classifyStorefrontCategory("Köpek Figürlü Masaüstü Organizer Takı Anahtarlık"),
    ).toBe("masaustu-fonksiyonel");
    expect(
      classifyStorefrontCategory("İsimli Kişiye Özel Anahtarlık"),
    ).toBe("kisiye-ozel");
  });

  it("writes hosted slugs so storefront filters keep matching", () => {
    expect(hostedCategorySlugForStorefront("figur-heykel")).toBe("biblo-ve-heykel");
    expect(hostedCategorySlugForStorefront("oyuncak-hareketli-modeller")).toBe(
      "oyuncak-hareketli-modeller",
    );
    expect(
      nextProductCategorySlugs({
        name: "Balon Köpek Dekoratif Obje Biblo",
        categorySlugs: ["ev-ve-dekorasyon", "yeni-gelenler"],
      }),
    ).toEqual(["biblo-ve-heykel", "yeni-gelenler"]);
  });

  it("keeps project destinations untouched", () => {
    expect(
      nextProductCategorySlugs({
        name: "LIL DISC",
        categorySlugs: ["lil-disc"],
      }),
    ).toEqual(["lil-disc"]);
  });
});
