import { describe, expect, it } from "vitest";

import type { Product } from "@/domain/catalog/types";
import {
  indexCatalogImages,
  isDummyCatalogKey,
  lookupLineImage,
  missingImageField,
} from "@/lib/shipping-labels/match-line-image";

function product(partial: Partial<Product> & Pick<Product, "id" | "name" | "sku">): Product {
  return {
    slug: partial.id,
    shortDescription: "",
    description: "",
    status: "active",
    kind: "ready_stock",
    priceMinor: 100,
    compareAtPriceMinor: null,
    currency: "TRY",
    inventoryQuantity: 1,
    productionLeadTimeDays: { min: 1, max: 2 },
    categorySlugs: [],
    collectionSlugs: [],
    media: [],
    variants: [],
    badges: [],
    featured: false,
    seoTitle: "",
    seoDescription: "",
    publishedAt: null,
    isDemo: false,
    ...partial,
  };
}

describe("line image match", () => {
  it("ignores placeholder SKUs so Playwright catalog rows cannot leak", () => {
    expect(isDummyCatalogKey("merchantSku")).toBe(true);
    const index = indexCatalogImages([
      product({
        id: "pw",
        name: "Playwright",
        sku: "BC-EVD-001",
        media: [{ id: "m", type: "image", url: "/catalog-media/pw.png", alt: "", position: 0 }],
      }),
      product({
        id: "pw2",
        name: "Playwright 2",
        sku: "BC-EVD-001",
        media: [{ id: "m2", type: "image", url: "/catalog-media/pw2.png", alt: "", position: 0 }],
      }),
    ]);
    expect(lookupLineImage({ barcode: "OCTO-FIL-001-HAK", sku: "BC-EVD-001" }, [index])).toBeNull();
  });

  it("matches a unique barcode to that product image only", () => {
    const index = indexCatalogImages([
      product({
        id: "fil",
        name: "Bereket Fili",
        sku: "OCTO-FIL-001",
        barcode: "OCTO-FIL-001-HAK",
        media: [
          {
            id: "m",
            type: "image",
            url: "https://cdn.dsmcdn.com/fil-haki.jpg",
            alt: "",
            position: 0,
          },
        ],
        variants: [
          {
            id: "v1",
            name: "Haki",
            sku: "OCTO-FIL-001-HAK",
            barcode: "OCTO-FIL-001-HAK",
            colorName: "Haki & Beyaz",
            priceAdjustmentMinor: 0,
            inventoryQuantity: 1,
            isActive: true,
          },
        ],
      }),
    ]);
    const hit = lookupLineImage({ barcode: "OCTO-FIL-001-HAK", sku: "merchantSku" }, [index]);
    expect(hit?.image).toContain("fil-haki");
    expect(hit?.color).toBe("Haki & Beyaz");
  });

  it("reports which key is missing when nothing matches", () => {
    expect(missingImageField({ barcode: "", sku: "merchantSku", imageUrl: "" })).toBe("barcode");
    expect(missingImageField({ barcode: "OCTO-X", sku: "", imageUrl: "" })).toBe("image");
  });
});
