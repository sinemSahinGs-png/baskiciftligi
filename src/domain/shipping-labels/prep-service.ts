import "server-only";

import {
  countPrepCards,
  decoratePrepCard,
  sortPrepCards,
  type PrepCard,
  type PrepLine,
  type PrepPackage,
} from "@/domain/shipping-labels/prep";
import { nextCourierAtMs } from "@/domain/shipping-labels/istanbul-clock";
import { demoPackagesForTick } from "@/domain/shipping-labels/demo-fixtures";
import {
  isProcessingStageStatus,
  isTrendyolExpress,
} from "@/domain/shipping-labels/map-packages";
import type { ExpressPackage, ShippingDataSource } from "@/domain/shipping-labels/types";
import { loadShippingLabelState } from "@/lib/shipping-labels/local-store";
import { enrichPackageLineImages } from "@/lib/shipping-labels/product-images";
import { isTrendyolConfigured, trendyolConfigFlags } from "@/providers/trendyol/client";
import {
  fetchTrendyolExpressPackages,
  TrendyolShipmentError,
} from "@/providers/trendyol/shipment-packages";
import { listLoadedEnvFileNames } from "@/domain/shipping-labels/service";

function toPrepPackage(pkg: ExpressPackage): PrepPackage {
  return {
    packageId: pkg.packageId,
    orderNumber: pkg.orderNumber,
    items: pkg.items.map((item): PrepLine => ({
      name: item.name,
      quantity: item.quantity,
      sku: item.sku ?? "",
      barcode: item.barcode ?? "",
      color: item.color ?? "",
      variant: item.variant ?? "",
      imageUrl: item.imageUrl ?? "",
      shortName: item.shortName ?? "",
      imageSource: item.imageSource ?? "",
      imageMiss: item.imageMiss ?? "",
    })),
    cargoTrackingNumber: pkg.cargoTrackingNumber,
    cargoProviderName: pkg.cargoProviderName,
    trendyolStatus: pkg.trendyolStatus,
    orderDate: pkg.orderDate,
    lastDispatchAt: pkg.lastDispatchAt ?? null,
    origin: pkg.origin,
    buyerName: pkg.buyerName ?? "",
    buyerAddressLine: pkg.buyerAddressLine ?? "",
    invoiceStatus: pkg.invoiceStatus ?? null,
    invoiceLink: pkg.invoiceLink ?? null,
    totalPriceTry: pkg.totalPriceTry ?? null,
  };
}

export type PrepBoardSnapshot = {
  packages: PrepCard[];
  counts: ReturnType<typeof countPrepCards>;
  nextCourierAt: string;
  now: string;
  source: ShippingDataSource;
};

export async function loadPrepBoard(nowMs = Date.now()): Promise<PrepBoardSnapshot> {
  const state = await loadShippingLabelState();
  let incoming: ExpressPackage[] = [];
  let source: ShippingDataSource;

  if (!isTrendyolConfigured()) {
    incoming = demoPackagesForTick(state.demoTick);
    source = {
      mode: "demo",
      label: "Demo",
      envFiles: listLoadedEnvFileNames(),
      credentials: trendyolConfigFlags(),
      apiStatus: null,
      rawOrderCount: incoming.length,
      expressCount: incoming.length,
      processingCount: incoming.length,
      error: null,
      fresh: true,
      rateLimited: false,
    };
  } else {
    try {
      const fetched = await fetchTrendyolExpressPackages();
      incoming = fetched.allPicking.filter((pkg) => isProcessingStageStatus(pkg.trendyolStatus));
      source = {
        mode: fetched.fresh ? "live" : "live",
        label: "Canlı Trendyol",
        envFiles: listLoadedEnvFileNames(),
        credentials: trendyolConfigFlags(),
        apiStatus: fetched.httpStatus,
        rawOrderCount: fetched.rawOrderCount,
        expressCount: fetched.packages.filter((pkg) =>
          isTrendyolExpress(pkg.cargoProviderName),
        ).length,
        processingCount: incoming.length,
        error: fetched.rateLimited
          ? "Trendyol 429; son başarılı liste gösteriliyor."
          : null,
        fresh: fetched.fresh,
        rateLimited: fetched.rateLimited,
      };
    } catch (error) {
      incoming = state.packages.filter((pkg) => isProcessingStageStatus(pkg.trendyolStatus));
      source = {
        mode: "error",
        label: "Trendyol bağlantı hatası",
        envFiles: listLoadedEnvFileNames(),
        credentials: trendyolConfigFlags(),
        apiStatus: error instanceof TrendyolShipmentError ? error.httpStatus : null,
        rawOrderCount: null,
        expressCount: incoming.filter((pkg) =>
          pkg.cargoProviderName.toLocaleLowerCase("tr").includes("express"),
        ).length,
        processingCount: incoming.length,
        error: error instanceof Error ? error.message : "Trendyol siparişleri alınamadı.",
        fresh: false,
        rateLimited: false,
      };
    }
  }

  const printById = new Map(state.packages.map((pkg) => [pkg.packageId, pkg.printStatus]));
  const cards: PrepCard[] = [];
  /** Enrichment overlay only — never reuse full lines (quantity must stay per package). */
  const enrichOverlay = new Map<
    string,
    Pick<PrepLine, "imageUrl" | "shortName" | "color" | "imageSource" | "imageMiss">
  >();
  for (const pkg of incoming) {
    const prep = toPrepPackage(pkg);
    const missing = prep.items.filter((item) => {
      const key = `${item.barcode}|${item.sku}`;
      return key !== "|" && !enrichOverlay.has(key);
    });
    if (missing.length > 0) {
      const enriched = await enrichPackageLineImages(missing);
      for (const item of enriched) {
        const key = `${item.barcode}|${item.sku}`;
        if (key === "|") continue;
        enrichOverlay.set(key, {
          imageUrl: item.imageUrl ?? "",
          shortName: item.shortName ?? "",
          color: item.color ?? "",
          imageSource: item.imageSource ?? "",
          imageMiss: item.imageMiss ?? "",
        });
      }
    }
    prep.items = prep.items.map((item) => {
      const key = `${item.barcode}|${item.sku}`;
      const hit = key === "|" ? undefined : enrichOverlay.get(key);
      if (!hit) return item;
      return {
        ...item,
        imageUrl: item.imageUrl || hit.imageUrl,
        shortName: hit.shortName || item.shortName,
        color: item.color || hit.color,
        imageSource: hit.imageSource || item.imageSource,
        imageMiss: hit.imageUrl || item.imageUrl ? "" : hit.imageMiss || item.imageMiss,
      };
    });
    // Lines without barcode/sku still get a direct enrich pass.
    if (prep.items.some((item) => `${item.barcode}|${item.sku}` === "|")) {
      prep.items = (await enrichPackageLineImages(prep.items)) as PrepLine[];
    }
    const readyAt = state.cargoReadyByPackageId?.[pkg.packageId] ?? null;
    cards.push(
      decoratePrepCard(prep, {
        cargoReady: Boolean(readyAt),
        cargoReadyAt: readyAt,
        printStatus: printById.get(pkg.packageId) ?? null,
        nowMs,
      }),
    );
  }

  const sorted = sortPrepCards(cards);
  return {
    packages: sorted,
    counts: countPrepCards(sorted),
    nextCourierAt: new Date(nextCourierAtMs(nowMs)).toISOString(),
    now: new Date(nowMs).toISOString(),
    source,
  };
}
