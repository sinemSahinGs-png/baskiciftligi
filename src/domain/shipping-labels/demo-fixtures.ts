import { TRENDYOL_EXPRESS_PROVIDER, type ExpressPackage } from "@/domain/shipping-labels/types";

/** 16-digit Trendyol-style tracking; kept as text in every fixture. */
export const DEMO_TRACKING_16 = "7280027504111111";

export const DEMO_PACKAGE_IDS = ["3330111111", "3330111112", "3330111113"] as const;

function expressPackage(
  partial: Omit<
    ExpressPackage,
    "cargoProviderName" | "origin" | "orderDate" | "lastDispatchAt" | "buyerName" | "buyerAddressLine"
  > & {
    cargoProviderName?: string;
    orderDate?: string;
    lastDispatchAt?: string | null;
    buyerName?: string;
    buyerAddressLine?: string;
  },
): ExpressPackage {
  return {
    cargoProviderName: TRENDYOL_EXPRESS_PROVIDER,
    origin: "demo",
    orderDate: "2026-11-29T18:00:00.000Z",
    buyerName: partial.buyerName ?? "",
    buyerAddressLine: partial.buyerAddressLine ?? "",
    ...partial,
    lastDispatchAt: partial.lastDispatchAt ?? null,
  };
}

export type DemoScenario =
  | "baseline"
  | "new_package"
  | "repeat_package"
  | "tracking_arrives"
  | "cancel"
  | "disconnect";

function demoCreatedPackage(status: ExpressPackage["trendyolStatus"]): ExpressPackage {
  return expressPackage({
    packageId: "3330111113",
    orderNumber: "10654411113",
    items: [{ name: "Demo anahtarlık", quantity: 1 }],
    cargoTrackingNumber: "7280027504111112",
    trendyolStatus: status,
    orderDate: "2026-11-29T18:00:00.000Z",
  });
}

export function demoPackagesForTick(tick: number): ExpressPackage[] {
  const legacy = expressPackage({
    packageId: "3330111111",
    orderNumber: "10654411111",
    items: [{ name: "Demo kupa — OCTO", quantity: 1 }],
    cargoTrackingNumber: DEMO_TRACKING_16,
    trendyolStatus: "Picking",
    orderDate: "2026-11-29T17:00:00.000Z",
    buyerName: "Ayşe Yılmaz",
    buyerAddressLine: "Kadıköy / İstanbul",
  });
  const waiting = expressPackage({
    packageId: "3330111112",
    orderNumber: "10654411112",
    items: [{ name: "Demo vazo — OCTO", quantity: 2 }],
    cargoTrackingNumber: tick >= 3 ? "7280027504111113" : "",
    trendyolStatus: "Picking",
    orderDate: "2026-11-29T17:30:00.000Z",
  });
  if (tick <= 2) {
    return [legacy, waiting];
  }
  if (tick === 3) {
    return [legacy, waiting, demoCreatedPackage("Picking")];
  }
  return [legacy, waiting, demoCreatedPackage("Cancelled")];
}

export function demoWatchPackagesForTick(tick: number): ExpressPackage[] {
  if (tick === 1 || tick === 2) {
    return [demoCreatedPackage("Created")];
  }
  return [];
}

export function nextDemoTick(current: number, scenario: DemoScenario): number {
  switch (scenario) {
    case "baseline":
      return 0;
    case "new_package":
      return 1;
    case "repeat_package":
      return 2;
    case "tracking_arrives":
      return 3;
    case "cancel":
      return 4;
    case "disconnect":
      return current;
  }
}

export function demoTrendyolPayload(packages: ExpressPackage[]): string {
  return JSON.stringify({
    totalElements: packages.length,
    totalPages: 1,
    page: 0,
    size: packages.length,
    content: packages.map((pkg) => ({
      shipmentPackageId: Number(pkg.packageId),
      orderNumber: pkg.orderNumber,
      cargoTrackingNumber: pkg.cargoTrackingNumber,
      cargoProviderName: pkg.cargoProviderName,
      status: pkg.trendyolStatus,
      orderDate: Date.parse(pkg.orderDate) || pkg.orderDate,
      lines: pkg.items.map((item) => ({
        productName: item.name,
        quantity: item.quantity,
      })),
    })),
  });
}

/** Raw JSON as Trendyol sends it: tracking as a JSON number. */
export function demoRawShipmentJsonWithNumericTracking(): string {
  return `{
    "content": [{
      "shipmentPackageId": 3330111111,
      "orderNumber": "10654411111",
      "cargoTrackingNumber": 7280027504111111,
      "cargoProviderName": "Trendyol Express",
      "status": "Picking",
      "lines": [{ "productName": "Demo kupa — OCTO", "quantity": 1 }]
    }]
  }`;
}
