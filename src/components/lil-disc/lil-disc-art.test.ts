import { describe, expect, it } from "vitest";

import { lilDiscCaseArt } from "@/components/lil-disc/lil-disc-art";
import { lilDiscProductFromAlbum } from "@/domain/project-destinations/catalog";
import type { Product } from "@/domain/catalog/types";

function album(partial: Partial<Product> & Pick<Product, "id" | "name" | "media">): Product {
  return {
    slug: partial.id,
    shortDescription: "",
    description: "",
    status: "active",
    kind: "made_to_order",
    priceMinor: 20_000,
    compareAtPriceMinor: null,
    currency: "TRY",
    sku: partial.id,
    inventoryQuantity: 1,
    productionLeadTimeDays: { min: 1, max: 2 },
    categorySlugs: ["project:cep_album"],
    collectionSlugs: [],
    variants: [],
    badges: [],
    featured: false,
    isDemo: false,
    seoTitle: partial.name,
    seoDescription: "",
    publishedAt: null,
    ...partial,
  };
}

describe("lilDiscCaseArt", () => {
  it("does not open when only a cover exists", () => {
    const product = lilDiscProductFromAlbum({
      id: "gecelerin-sarkisi",
      name: "Kadın",
      description: "",
      image: "/categories/lil-disc/kadin.webp?v=2",
      priceMinor: 20_000,
    });
    const art = lilDiscCaseArt(product);
    expect(art.cover).toContain("/images/lil-disc-webp/kadin/cover.webp");
    expect(art.inner).toBe("");
    expect(art.disc).toBe("");
    expect(art.canOpen).toBe(false);
  });

  it("does not treat the cover as inner art or a cropped disc", () => {
    const product = album({
      id: "proj-cep-album-unknown-album",
      name: "Unknown",
      media: [
        {
          id: "cover",
          type: "image",
          url: "/categories/lil-disc/unknown.webp",
          alt: "Unknown",
          position: 0,
          role: "primary",
        },
        {
          id: "same",
          type: "image",
          url: "/categories/lil-disc/unknown.webp?v=2",
          alt: "same",
          position: 1,
          role: "detail",
        },
      ],
    });
    expect(lilDiscCaseArt(product).canOpen).toBe(false);
  });

  it("opens only when dedicated inner and disc images exist", () => {
    const product = lilDiscProductFromAlbum({
      id: "gece-dansi",
      name: "Manifest",
      description: "",
      image: "/categories/lil-disc/manifesto.webp",
      innerImage: "/categories/lil-disc/manifesto-inner.webp",
      discImage: "/categories/lil-disc/manifesto-disc.webp",
      priceMinor: 20_000,
    });
    const art = lilDiscCaseArt(product);
    expect(art.canOpen).toBe(true);
    expect(art.cover).toBe("/images/lil-disc-webp/manifest/cover.webp");
    expect(art.inner).toBe("/images/lil-disc-webp/manifest/inner.webp");
    expect(art.disc).toBe("/images/lil-disc-webp/manifest/disc.webp");
  });
});
