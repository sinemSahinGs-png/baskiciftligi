import "server-only";

import { loadDemoCatalog } from "@/lib/demo/catalog-store";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import type { ExpressPackage, PackageLine } from "@/domain/shipping-labels/types";
import {
  indexCatalogImages,
  lookupLineImage,
  missingImageField,
  verifiedLineImage,
} from "@/lib/shipping-labels/match-line-image";
import { loadTrendyolImageIndex } from "@/lib/shipping-labels/trendyol-image-index";

export async function enrichPackageLineImages(items: PackageLine[]): Promise<PackageLine[]> {
  let catalog = new Map();
  try {
    const snapshot = await loadDemoCatalog();
    catalog = indexCatalogImages(snapshot.products);
  } catch {
    catalog = new Map();
  }

  const needed = items.flatMap((item) => [item.barcode ?? "", item.sku ?? ""]);
  const trendyol = await loadTrendyolImageIndex(needed);

  return items.map((item) => {
    const fromLine = verifiedLineImage(item.imageUrl);
    const hit = lookupLineImage(item, [catalog, trendyol]);
    const imageUrl = fromLine || hit?.image || "";
    return {
      ...item,
      imageUrl,
      shortName: hit?.shortName || item.shortName,
      color: item.color || hit?.color || "",
      imageSource: fromLine ? "line" : hit?.source || "",
      imageMiss: imageUrl ? "" : missingImageField(item),
    };
  });
}

export async function enrichPackages<T extends Pick<ExpressPackage, "items">>(
  packages: T[],
): Promise<T[]> {
  const next: T[] = [];
  for (const pkg of packages) {
    const items = await enrichPackageLineImages(pkg.items);
    next.push({
      ...pkg,
      items,
      labelSummary: summarizeLabelItems(items),
    } as T);
  }
  return next;
}
