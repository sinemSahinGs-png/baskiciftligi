import "server-only";

import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  demoPackagesForTick,
  demoWatchPackagesForTick,
  nextDemoTick,
  type DemoScenario,
} from "@/domain/shipping-labels/demo-fixtures";
import { findPackagesByTracking, stripDemoArtifacts } from "@/domain/shipping-labels/queue";
import { enrichPackages } from "@/lib/shipping-labels/product-images";
import type {
  ShippingDataSource,
  ShippingLabelState,
} from "@/domain/shipping-labels/types";
import {
  claimPrintJob as persistClaimPrintJob,
  holdPrintJob,
  loadShippingLabelState,
  markOpenPrintedEnableAuto,
  persistShippingLabelState,
  queueManualPrint,
  queueNextSequential,
  queuePrintReadyBatch,
  recordPrintResult,
  resetSequentialProgress,
  resolveCheckPrint,
  resumePrintQueue,
  setDemoTick,
  syncShippingLabelPackages,
  updateAutoPrint as persistAutoPrint,
} from "@/lib/shipping-labels/local-store";
import { shippingLabelsQueueIsDurable } from "@/lib/shipping-labels/persist";
import { isTrendyolExpress } from "@/domain/shipping-labels/map-packages";
import { isTrendyolConfigured, trendyolConfigFlags } from "@/providers/trendyol/client";
import {
  fetchTrendyolExpressPackages,
  trendyolPackagesAreFresh,
  TrendyolShipmentError,
} from "@/providers/trendyol/shipment-packages";

const ENV_FILE_CANDIDATES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.production",
  ".env.production.local",
] as const;

export function shippingLabelsDemoMode(): boolean {
  return !isTrendyolConfigured();
}

export function listLoadedEnvFileNames(): string[] {
  return ENV_FILE_CANDIDATES.filter((name) =>
    existsSync(join(/* turbopackIgnore: true */ process.cwd(), name)),
  );
}

function sourceMeta(
  partial: Omit<ShippingDataSource, "envFiles" | "credentials">,
): ShippingDataSource {
  return {
    ...partial,
    envFiles: listLoadedEnvFileNames(),
    credentials: trendyolConfigFlags(),
  };
}

export type ShippingLabelsRefresh = {
  state: ShippingLabelState;
  demo: boolean;
  durableQueue: boolean;
  source: ShippingDataSource;
};

async function withLabelSummaries(
  result: ShippingLabelsRefresh,
): Promise<ShippingLabelsRefresh> {
  return {
    ...result,
    state: {
      ...result.state,
      packages: await enrichPackages(result.state.packages),
    },
  };
}

export async function lookupByTracking(cargoTrackingNumber: string) {
  const tracking = cargoTrackingNumber.trim();
  const state = await loadShippingLabelState();
  const matches = await enrichPackages(findPackagesByTracking(state, tracking));
  if (matches.length === 0) {
    return { match: "none" as const, tracking, state, packages: [] as typeof matches };
  }
  if (matches.length > 1) {
    return { match: "many" as const, tracking, state, packages: matches };
  }
  const pkg = matches[0]!;
  return {
    match: "one" as const,
    tracking,
    state,
    packages: matches,
    reprint: pkg.printStatus === "printed",
    needsCheck: pkg.printStatus === "needs_check",
  };
}

async function triggerAutoInvoiceAfterOrderSync() {
  // Fire first invoice pass from order sync; never fail barkod refresh.
  // Live issue/upload still gated by INVOICE_AUTO_LIVE (default off).
  try {
    const { runAutoInvoicePass } = await import("@/lib/invoices/auto-pipeline");
    if ((process.env.INVOICE_AUTO_ENABLED || "").trim() !== "1") return;
    await runAutoInvoicePass({ trigger: "shipping-sync", limit: 3 });
  } catch {
    // Invoice pipeline errors stay out of shipping-label UX.
  }
}

export async function refreshShippingLabels(): Promise<ShippingLabelsRefresh> {
  const durableQueue = await shippingLabelsQueueIsDurable();
  if (!isTrendyolConfigured()) {
    const current = await loadShippingLabelState();
    const incoming = demoPackagesForTick(current.demoTick);
    const state = await syncShippingLabelPackages(incoming, new Date().toISOString(), {
      dataMode: "demo",
      watchPackages: demoWatchPackagesForTick(current.demoTick),
    });
    await triggerAutoInvoiceAfterOrderSync();
    return withLabelSummaries({
      state,
      demo: true,
      durableQueue,
      source: sourceMeta({
        mode: "demo",
        label: "Demo",
        apiStatus: null,
        rawOrderCount: null,
        expressCount: incoming.length,
        processingCount: incoming.length,
        error: null,
        fresh: true,
        rateLimited: false,
      }),
    });
  }

  try {
    const fetched = await fetchTrendyolExpressPackages();
    const state = fetched.fresh
      ? await syncShippingLabelPackages(
          fetched.packages,
          new Date().toISOString(),
          { dataMode: "live", watchPackages: fetched.watchPackages },
        )
      : await loadShippingLabelState();
    if (fetched.fresh && !fetched.rateLimited) {
      await triggerAutoInvoiceAfterOrderSync();
    }
    const waitSec = fetched.retryAfterMs ? Math.ceil(fetched.retryAfterMs / 1000) : null;
    return withLabelSummaries({
      state,
      demo: false,
      durableQueue,
      source: sourceMeta({
        mode: "live",
        label: "Canlı Trendyol",
        apiStatus: fetched.httpStatus,
        rawOrderCount: fetched.rawOrderCount,
        expressCount: fetched.packages.filter((pkg) =>
          isTrendyolExpress(pkg.cargoProviderName),
        ).length,
        processingCount: fetched.processingCount,
        error: fetched.rateLimited
          ? `Trendyol 429; son başarılı liste gösteriliyor${waitSec ? ` (${waitSec} sn)` : ""}. Yeni baskı durdu.`
          : null,
        fresh: fetched.fresh,
        rateLimited: fetched.rateLimited,
      }),
    });
  } catch (error) {
    const stripped = stripDemoArtifacts(await loadShippingLabelState());
    const state = await persistShippingLabelState(stripped);
    const httpStatus =
      error instanceof TrendyolShipmentError ? error.httpStatus : null;
    const message =
      error instanceof Error
        ? error.message
        : "Trendyol siparişleri alınamadı. Demo pakete geçilmedi.";
    return withLabelSummaries({
      state,
      demo: false,
      durableQueue,
      source: sourceMeta({
        mode: "error",
        label: "Trendyol bağlantı hatası",
        apiStatus: httpStatus && httpStatus > 0 ? httpStatus : null,
        rawOrderCount: null,
        expressCount: state.packages.length,
        processingCount: state.packages.length,
        error: message,
        fresh: false,
        rateLimited: httpStatus === 429,
      }),
    });
  }
}

export async function playDemoScenario(scenario: DemoScenario) {
  if (isTrendyolConfigured()) {
    throw new Error("Canlı Trendyol açıkken demo senaryosu kullanılamaz.");
  }
  const current = await loadShippingLabelState();
  const tick = nextDemoTick(current.demoTick, scenario);
  await setDemoTick(tick);
  return refreshShippingLabels();
}

export async function claimPrintJob(tabId: string) {
  const current = await loadShippingLabelState();
  const hasQueuedWork = current.jobs.length > 0;
  if (isTrendyolConfigured() && !trendyolPackagesAreFresh() && !hasQueuedWork) {
    return { state: current, job: null, stale: true as const };
  }
  const result = await persistClaimPrintJob(tabId);
  return { ...result, stale: false as const };
}

export async function updateAutoPrint(enabled: boolean) {
  if (!enabled) {
    return persistAutoPrint(false);
  }
  if (!isTrendyolConfigured()) {
    const current = await loadShippingLabelState();
    const incoming = demoPackagesForTick(current.demoTick);
    const watch = demoWatchPackagesForTick(current.demoTick);
    const baseline = [...incoming, ...watch];
    return persistAutoPrint(
      true,
      baseline.map((pkg) => pkg.packageId),
      [...new Set(baseline.map((pkg) => pkg.orderNumber))],
    );
  }
  const fetched = await fetchTrendyolExpressPackages();
  const baseline = [...fetched.packages, ...fetched.watchPackages];
  return persistAutoPrint(
    true,
    baseline.map((pkg) => pkg.packageId),
    [...new Set(baseline.map((pkg) => pkg.orderNumber))],
  );
}

/** Mark open packages printed, enable auto for everything that arrives after. */
export async function markOpenPrintedAndArmAuto() {
  await markOpenPrintedEnableAuto();
  return refreshShippingLabels();
}

export {
  holdPrintJob,
  queueManualPrint,
  queueNextSequential,
  queuePrintReadyBatch,
  recordPrintResult,
  resetSequentialProgress,
  resolveCheckPrint,
  resumePrintQueue,
};
