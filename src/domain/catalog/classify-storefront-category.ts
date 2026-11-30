import {
  getStorefrontCategory,
  storefrontCategories,
  type StorefrontCategorySlug,
} from "@/domain/catalog/storefront-taxonomy";

const PROJECT_CATEGORY_SLUGS = new Set([
  "orbia",
  "memoora",
  "lil-disc",
  "cep-album",
]);

const HOSTED_SHOP_SLUGS = new Set<string>([
  ...storefrontCategories.flatMap((category) => [
    category.slug,
    ...category.sourceSlugs,
  ]),
  "ev-ve-dekorasyon",
  "biblo-ve-heykel",
  "anahtarlik",
  "magnet",
  "masaustu-aksesuarlari",
  "fonksiyonel-parcalar",
  "kisiye-ozel-urunler",
  "kurumsal-promosyon",
  "organizasyon-urunleri",
]);

export function hostedCategorySlugForStorefront(
  slug: StorefrontCategorySlug,
): string {
  const category = getStorefrontCategory(slug);
  return category?.sourceSlugs[0] ?? slug;
}

export function classifyStorefrontCategory(text: string): StorefrontCategorySlug {
  const hay = text.toLocaleLowerCase("tr-TR");

  if (
    /kişiye özel|kişiselleştir|isimli |isim yaz|custom name/.test(hay)
  ) {
    return "kisiye-ozel";
  }

  if (
    /taraftar|fenerbahçe|galatasaray|beşiktaş|besiktas|trabzonspor/.test(hay)
  ) {
    return "taraftara-ozel";
  }

  if (
    /fidget|oyuncak|anti stres|stres yıldızı|duyusal|eklemli|hareketli|esnek dragon|esnek ejderha/.test(
      hay,
    )
  ) {
    return "oyuncak-hareketli-modeller";
  }

  if (
    /gözlük stand|gözlük tutucu|organizer|düzenleyici|telefon stand|kulaklık stand|kancalı|askılık|askısı|tepsi/.test(
      hay,
    )
  ) {
    return "masaustu-fonksiyonel";
  }

  if (/magnet|mıknatıs|anahtarlık/.test(hay)) {
    return "anahtarlik-magnet";
  }

  if (
    /vazo|lamba|abajur|aydınlatma|çiçeklik|mumluk|bardak süsü|yılbaşı süsü|happy new year/.test(
      hay,
    )
  ) {
    return "dekorasyon-yasam";
  }

  if (/biblo|heykel|figür|figurlu/.test(hay)) {
    return "figur-heykel";
  }

  return "dekorasyon-yasam";
}

export function nextProductCategorySlugs(product: {
  name: string;
  shortDescription?: string | null;
  description?: string | null;
  categorySlugs: readonly string[];
  personalizationEnabled?: boolean;
}): string[] {
  if (product.categorySlugs.some((slug) => PROJECT_CATEGORY_SLUGS.has(slug))) {
    return [...product.categorySlugs];
  }

  const storefront = product.personalizationEnabled
    ? "kisiye-ozel"
    : classifyStorefrontCategory(
        `${product.name} ${product.shortDescription ?? ""} ${product.description ?? ""}`,
      );
  const hosted = hostedCategorySlugForStorefront(storefront);
  const extras = product.categorySlugs.filter(
    (slug) => !HOSTED_SHOP_SLUGS.has(slug),
  );
  return Array.from(new Set([hosted, ...extras]));
}

export function sameCategorySlugs(
  current: readonly string[],
  next: readonly string[],
): boolean {
  if (current.length !== next.length) return false;
  const currentSet = new Set(current);
  return next.every((slug) => currentSet.has(slug));
}
