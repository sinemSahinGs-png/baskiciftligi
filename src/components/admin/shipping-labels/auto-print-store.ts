import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";
import {
  PROCESSING_STAGE_STATUS,
  type ShippingLabelState,
} from "@/domain/shipping-labels/types";

const KEY = "octo-b1-auto-print";

export type AutoPrintStore = {
  enabled: boolean;
  baselineOrders: string[];
  printedKeys: string[];
  skippedKeys: string[];
};

function empty(): AutoPrintStore {
  return { enabled: false, baselineOrders: [], printedKeys: [], skippedKeys: [] };
}

export function loadAutoPrintStore(): AutoPrintStore {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as AutoPrintStore;
    return {
      enabled: Boolean(parsed.enabled),
      baselineOrders: Array.isArray(parsed.baselineOrders) ? parsed.baselineOrders : [],
      printedKeys: Array.isArray(parsed.printedKeys) ? parsed.printedKeys : [],
      skippedKeys: Array.isArray(parsed.skippedKeys) ? parsed.skippedKeys : [],
    };
  } catch {
    return empty();
  }
}

export function saveAutoPrintStore(store: AutoPrintStore) {
  localStorage.setItem(KEY, JSON.stringify(store));
}

export function setAutoPrintEnabled(enabled: boolean, pickingOrderNumbers: string[]) {
  const current = loadAutoPrintStore();
  const next: AutoPrintStore = enabled
    ? {
        enabled: true,
        baselineOrders: [...new Set(pickingOrderNumbers.filter(Boolean))],
        printedKeys: current.printedKeys,
        skippedKeys: current.skippedKeys,
      }
    : { ...current, enabled: false };
  saveAutoPrintStore(next);
  return next;
}

export function printKey(packageId: string, tracking: string) {
  return `${packageId}:${tracking}`;
}

export function shouldAutoPrintPackage(input: {
  orderNumber: string;
  packageId: string;
  tracking: string;
  trendyolStatus: string;
}): boolean {
  const store = loadAutoPrintStore();
  if (!store.enabled) return false;
  if (input.trendyolStatus !== PROCESSING_STAGE_STATUS) return false;
  if (!isValidCargoTrackingNumber(input.tracking)) return false;
  if (store.baselineOrders.includes(input.orderNumber)) return false;
  const key = printKey(input.packageId, input.tracking);
  if (store.printedKeys.includes(key) || store.skippedKeys.includes(key)) return false;
  return true;
}

export function rememberPrinted(packageId: string, tracking: string) {
  const store = loadAutoPrintStore();
  const key = printKey(packageId, tracking);
  if (store.printedKeys.includes(key)) return store;
  const next = { ...store, printedKeys: [...store.printedKeys, key] };
  saveAutoPrintStore(next);
  return next;
}

export function rememberSkipped(packageId: string, tracking: string) {
  const store = loadAutoPrintStore();
  const key = printKey(packageId, tracking);
  if (store.skippedKeys.includes(key) || store.printedKeys.includes(key)) return store;
  const next = { ...store, skippedKeys: [...store.skippedKeys, key] };
  saveAutoPrintStore(next);
  return next;
}

export function overlayClientPrintState(state: ShippingLabelState): ShippingLabelState {
  const store = loadAutoPrintStore();
  const hasLocalToggle =
    typeof window !== "undefined" && Boolean(window.localStorage.getItem(KEY));
  const printed = new Set(store.printedKeys);
  const now = new Date().toISOString();
  return {
    ...state,
    settings: {
      ...state.settings,
      autoPrintEnabled: hasLocalToggle ? store.enabled : state.settings.autoPrintEnabled,
    },
    packages: state.packages.map((pkg) => {
      const key = printKey(pkg.packageId, pkg.cargoTrackingNumber);
      if (!printed.has(key)) return pkg;
      return {
        ...pkg,
        printStatus: "printed",
        printVerifiedAt: pkg.printVerifiedAt ?? now,
      };
    }),
  };
}
