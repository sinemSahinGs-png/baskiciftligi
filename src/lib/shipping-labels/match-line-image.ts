import { trendyolImageUrl } from "@/providers/trendyol/map";
import type { PackageLine } from "@/domain/shipping-labels/types";
import type { Product } from "@/domain/catalog/types";

export type LineImageHit = {
  image: string;
  shortName: string;
  color: string;
  source: "catalog" | "trendyol" | "line";
};

const DUMMY_KEYS = new Set([
  "merchantsku",
  "sku",
  "n/a",
  "-",
  "null",
  "undefined",
  "test",
]);

export function normalizeMatchKey(value: string | undefined | null): string {
  return (value ?? "").trim().toLocaleLowerCase("tr-TR");
}

export function isDummyCatalogKey(value: string | undefined | null): boolean {
  const key = normalizeMatchKey(value);
  return !key || DUMMY_KEYS.has(key);
}

function catalogShortName(product: Product): string {
  const model = product.modelName?.trim();
  if (model && model.length <= 16) return model;
  return product.name.trim();
}

function productImage(product: Product, variantId?: string): string {
  const media = (product.media ?? []).filter(
    (item) => item.type !== "video" && item.url,
  );
  const forVariant = variantId
    ? media.filter((item) => item.variantId === variantId)
    : [];
  const url = (forVariant[0] ?? media[0])?.url ?? "";
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
    return url;
  }
  return trendyolImageUrl(url);
}

export function indexCatalogImages(products: Product[]): Map<string, LineImageHit> {
  const owners = new Map<string, string>();
  const ambiguous = new Set<string>();
  const own = (raw: string | undefined, productId: string) => {
    if (isDummyCatalogKey(raw)) return;
    const key = normalizeMatchKey(raw);
    const current = owners.get(key);
    if (!current) owners.set(key, productId);
    else if (current !== productId) ambiguous.add(key);
  };
  for (const product of products) {
    own(product.barcode, product.id);
    own(product.sku, product.id);
    for (const variant of product.variants ?? []) {
      own(variant.barcode, product.id);
      own(variant.sku, product.id);
    }
  }

  const map = new Map<string, LineImageHit>();
  const remember = (raw: string | undefined, hit: LineImageHit) => {
    if (isDummyCatalogKey(raw) || !hit.image) return;
    const key = normalizeMatchKey(raw);
    if (ambiguous.has(key)) return;
    if (map.has(key)) return;
    map.set(key, hit);
  };

  for (const product of products) {
    const shortName = catalogShortName(product);
    const productHit: LineImageHit = {
      image: productImage(product),
      shortName,
      color: "",
      source: "catalog",
    };
    for (const variant of product.variants ?? []) {
      const hit: LineImageHit = {
        image: productImage(product, variant.id) || productHit.image,
        shortName,
        color: variant.colorName?.trim() ?? "",
        source: "catalog",
      };
      remember(variant.barcode, hit);
      remember(variant.sku, hit);
    }
    remember(product.barcode, productHit);
    remember(product.sku, productHit);
  }
  return map;
}

export function lookupLineImage(
  item: Pick<PackageLine, "barcode" | "sku">,
  indexes: Array<Map<string, LineImageHit>>,
): LineImageHit | null {
  const keys = [item.barcode, item.sku].filter((key) => !isDummyCatalogKey(key));
  for (const raw of keys) {
    const key = normalizeMatchKey(raw);
    for (const index of indexes) {
      const hit = index.get(key);
      if (hit?.image) return hit;
    }
  }
  return null;
}

export function verifiedLineImage(raw: string | undefined): string {
  const url = trendyolImageUrl(raw ?? "");
  return url.startsWith("https://") ? url : "";
}

export function missingImageField(
  item: Pick<PackageLine, "barcode" | "sku" | "imageUrl">,
): "barcode" | "sku" | "image" {
  if (isDummyCatalogKey(item.barcode) && isDummyCatalogKey(item.sku)) return "barcode";
  if (isDummyCatalogKey(item.barcode)) return "sku";
  return "image";
}
