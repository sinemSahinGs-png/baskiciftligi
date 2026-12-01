import { NextResponse } from "next/server";

import { loadPrepBoard } from "@/domain/shipping-labels/prep-service";
import {
  autoMatchWorkshopRecipes,
  type AutoMatchReport,
  type RecipeAlert,
} from "@/domain/workshop-stock/auto-match";
import { hydrateCostConfig } from "@/domain/workshop-stock/costing";
import {
  attachDraftToVariant,
  importWorkshopRecipePack,
  verifyRecipeMapping,
} from "@/domain/workshop-stock/import-recipes";
import { applyOpeningFilamentCount } from "@/domain/workshop-stock/opening-filament";
import { buildCatalogInventoryRows } from "@/domain/workshop-stock/inventory";
import {
  adjustFinishedWithRecipe,
  adjustPartStock,
  buildRailAlerts,
  buildShortageAlerts,
  buildVariantCoverage,
  confirmPack,
  confirmProduction,
  finishedLinesFromPackage,
  forecastFilamentsWithDemand,
  suggestedPackLines,
  upsertFilament,
  upsertPackagingRecipe,
  upsertProductRecipe,
  upsertSupply,
} from "@/domain/workshop-stock/logic";
import { applyShopFilamentSealedCountsOnce } from "@/domain/workshop-stock/shop-filaments";
import { syncOperatorFilRecipes } from "@/domain/workshop-stock/sync-fil-recipes";
import {
  reconcileTodaysPrintedFilament,
  type PrintReconcileReport,
} from "@/domain/workshop-stock/today-print-reconcile";
import type { RecipeImportReport, WorkshopStockState } from "@/domain/workshop-stock/types";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import { loadStockCatalogVariants } from "@/lib/workshop-stock/catalog-variants";
import { loadSalesWindow } from "@/lib/workshop-stock/sales-window";
import { loadWorkshopStock, updateWorkshopStock } from "@/lib/workshop-stock/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireStockAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

async function ensureRecipePack(stock: WorkshopStockState, packages: Parameters<typeof loadStockCatalogVariants>[0]) {
  const catalog = await loadStockCatalogVariants(packages);
  const imported = importWorkshopRecipePack(stock, catalog);
  const matched = autoMatchWorkshopRecipes(imported.state, catalog);
  const state = matched.state;
  const changed =
    JSON.stringify({
      importedSeedIds: state.importedSeedIds,
      recipes: state.recipes,
      recipeDrafts: state.recipeDrafts,
      costConfig: state.costConfig,
    }) !==
    JSON.stringify({
      importedSeedIds: stock.importedSeedIds,
      recipes: stock.recipes,
      recipeDrafts: stock.recipeDrafts,
      costConfig: stock.costConfig,
    });
  if (changed) {
    const saved = await updateWorkshopStock(() => state);
    return {
      stock: saved,
      catalog,
      report: imported.report,
      matchReport: matched.report,
      recipeAlerts: matched.report.alerts,
    };
  }
  return {
    stock: state,
    catalog,
    report: imported.report,
    matchReport: matched.report,
    recipeAlerts: matched.report.alerts,
  };
}

async function snapshot(
  importReport?: RecipeImportReport,
  extras?: {
    matchReport?: AutoMatchReport;
    printReconcile?: PrintReconcileReport;
    recipeAlerts?: RecipeAlert[];
  },
) {
  const [loadedStock, board, sales] = await Promise.all([
    loadWorkshopStock(),
    loadPrepBoard().catch(() => null),
    loadSalesWindow().catch(() => null),
  ]);
  const packages = board?.packages ?? [];
  const earlyCatalog = await loadStockCatalogVariants(packages);
  const knownKeys = earlyCatalog.map((row) => row.variantKey);
  const shopped = syncOperatorFilRecipes(
    applyShopFilamentSealedCountsOnce(loadedStock),
    knownKeys,
  );
  const stockChanged =
    JSON.stringify(shopped.filaments) !== JSON.stringify(loadedStock.filaments) ||
    JSON.stringify(shopped.recipes) !== JSON.stringify(loadedStock.recipes) ||
    JSON.stringify(shopped.appliedOpeningImports) !==
      JSON.stringify(loadedStock.appliedOpeningImports);
  const stockRaw = stockChanged ? await updateWorkshopStock(() => shopped) : loadedStock;
  const ensured = await ensureRecipePack(stockRaw, packages);
  const stock = ensured.stock;
  const catalog = ensured.catalog;
  const nowMs = Date.now();
  const coverage = buildVariantCoverage(stock, packages);
  const alerts = buildShortageAlerts(stock, packages, nowMs);
  const salesByVariant = sales?.byVariant ?? {};
  const salesMeta = sales?.meta ?? {
    available: false,
    fromIso: null,
    toIso: null,
    label: "Son 30 gün",
    source: "none" as const,
    note: "Satış verisi yok.",
  };
  const forecasts = forecastFilamentsWithDemand(stock, packages, salesByVariant, 30);
  const railAlerts = buildRailAlerts(stock, packages, nowMs, forecasts);
  const products = buildCatalogInventoryRows({
    catalog,
    state: stock,
    coverage,
    salesByVariant,
    salesMeta,
  });
  const printPreview =
    extras?.printReconcile ??
    reconcileTodaysPrintedFilament(stock, packages, nowMs, { openingBaseline: "unknown" }).report;
  return {
    stock,
    packages,
    alerts,
    coverage,
    products,
    forecasts,
    railAlerts,
    salesMeta,
    importReport: importReport ?? ensured.report,
    matchReport: extras?.matchReport ?? ensured.matchReport,
    recipeAlerts: extras?.recipeAlerts ?? ensured.recipeAlerts,
    printReconcile: printPreview,
  };
}

export async function GET(request: Request) {
  const viewer = await requireStockAdmin();
  if (!viewer) return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  const scope = new URL(request.url).searchParams.get("scope");
  if (scope === "coverage") {
    const [stock, board] = await Promise.all([
      loadWorkshopStock(),
      loadPrepBoard().catch(() => null),
    ]);
    const packages = board?.packages ?? [];
    return NextResponse.json({
      coverage: buildVariantCoverage(stock, packages),
      stockUpdatedAt: new Date().toISOString(),
    });
  }
  return NextResponse.json(await snapshot());
}

export async function POST(request: Request) {
  const viewer = await requireStockAdmin();
  if (!viewer) return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  const body = (await request.json()) as Record<string, unknown>;
  const action = String(body.action ?? "");
  let importReport: RecipeImportReport | undefined;
  let matchReport: AutoMatchReport | undefined;
  let printReconcile: PrintReconcileReport | undefined;
  let recipeAlerts: RecipeAlert[] | undefined;

  try {
    await updateWorkshopStock(async (current) => {
      if (action === "filament") {
        return upsertFilament(current, {
          id: typeof body.id === "string" ? body.id : undefined,
          material: String(body.material ?? ""),
          colorName: String(body.colorName ?? ""),
          spoolSku: String(body.spoolSku ?? ""),
          colorHex: typeof body.colorHex === "string" ? body.colorHex : undefined,
          grams: body.grams == null ? undefined : Number(body.grams),
          sealedSpools: body.sealedSpools == null ? undefined : Number(body.sealedSpools),
          gramsPerSealedSpool:
            body.gramsPerSealedSpool == null ? undefined : Number(body.gramsPerSealedSpool),
          openGrams: body.openGrams == null ? undefined : Number(body.openGrams),
          openCapacityGrams:
            body.openCapacityGrams === null
              ? null
              : body.openCapacityGrams == null
                ? undefined
                : Number(body.openCapacityGrams),
          mode: body.mode === "count" ? "count" : "add",
        });
      }
      if (action === "recipe") {
        return upsertProductRecipe(current, {
          variantKey: String(body.variantKey ?? ""),
          label: String(body.label ?? ""),
          lines: Array.isArray(body.lines) ? (body.lines as never) : [],
          minutesPerUnit: body.minutesPerUnit == null ? null : Number(body.minutesPerUnit),
          unitsPerPlate: body.unitsPerPlate == null ? null : Number(body.unitsPerPlate),
          minutesPerPlate: body.minutesPerPlate == null ? null : Number(body.minutesPerPlate),
          components: Array.isArray(body.components) ? (body.components as never) : undefined,
          mappingVerified:
            typeof body.mappingVerified === "boolean" ? body.mappingVerified : undefined,
          autoDeductEnabled:
            typeof body.autoDeductEnabled === "boolean" ? body.autoDeductEnabled : undefined,
          status: typeof body.status === "string" ? (body.status as never) : undefined,
          historicalNotes: Array.isArray(body.historicalNotes)
            ? (body.historicalNotes as string[])
            : undefined,
          historicalSellingPriceTl:
            body.historicalSellingPriceTl == null ? undefined : Number(body.historicalSellingPriceTl),
        });
      }
      if (action === "production") {
        const result = confirmProduction(current, {
          runId: String(body.runId ?? ""),
          variantKey: String(body.variantKey ?? ""),
          quantity: Number(body.quantity ?? 0),
          actualUsage: Array.isArray(body.actualUsage) ? (body.actualUsage as never) : undefined,
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "finished") {
        const result = adjustFinishedWithRecipe(current, {
          variantKey: String(body.variantKey ?? ""),
          mode: body.mode === "count" ? "count" : body.mode === "add" ? "add" : "delta",
          quantity: Number(body.quantity ?? 0),
          note: typeof body.note === "string" ? body.note : undefined,
          runId: typeof body.runId === "string" ? body.runId : undefined,
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "partStock") {
        const result = adjustPartStock(current, {
          variantKey: String(body.variantKey ?? ""),
          componentId: String(body.componentId ?? ""),
          delta: Number(body.delta ?? 0),
          note: typeof body.note === "string" ? body.note : undefined,
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "supply") {
        return upsertSupply(current, {
          id: typeof body.id === "string" ? body.id : undefined,
          name: String(body.name ?? ""),
          units: Number(body.units ?? 0),
          mode: body.mode === "count" ? "count" : "add",
          imagePath: typeof body.imagePath === "string" ? body.imagePath : undefined,
        });
      }
      if (action === "packRecipe") {
        return upsertPackagingRecipe(current, {
          id: String(body.id || crypto.randomUUID()),
          variantKey: String(body.variantKey ?? ""),
          label: String(body.label ?? ""),
          apply: body.apply === "package" ? "package" : "item",
          lines: Array.isArray(body.lines) ? (body.lines as never) : [],
        });
      }
      if (action === "pack") {
        const board = await loadPrepBoard().catch(() => null);
        const pkg = board?.packages.find((item) => item.packageId === String(body.packageId ?? ""));
        const lines = Array.isArray(body.lines)
          ? (body.lines as Array<{ supplyId: string; quantity: number }>)
          : pkg
            ? suggestedPackLines(current.packagingRecipes, pkg)
            : [];
        const finishedLines = Array.isArray(body.finishedLines)
          ? (body.finishedLines as Array<{ variantKey: string; quantity: number }>)
          : pkg
            ? finishedLinesFromPackage(pkg)
            : [];
        const result = confirmPack(current, {
          runId: String(body.runId ?? crypto.randomUUID()),
          packageId: String(body.packageId ?? ""),
          lines,
          finishedLines,
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "importRecipes") {
        const board = await loadPrepBoard().catch(() => null);
        const catalog = await loadStockCatalogVariants(board?.packages ?? []);
        const imported = importWorkshopRecipePack(current, catalog);
        const matched = autoMatchWorkshopRecipes(imported.state, catalog);
        importReport = imported.report;
        matchReport = matched.report;
        recipeAlerts = matched.report.alerts;
        return matched.state;
      }
      if (action === "autoMatchRecipes") {
        const board = await loadPrepBoard().catch(() => null);
        const catalog = await loadStockCatalogVariants(board?.packages ?? []);
        const matched = autoMatchWorkshopRecipes(current, catalog);
        matchReport = matched.report;
        recipeAlerts = matched.report.alerts;
        return matched.state;
      }
      if (action === "reconcileTodayPrints") {
        const board = await loadPrepBoard().catch(() => null);
        const baseline =
          body.openingBaseline === "before_prints" || body.openingBaseline === "after_prints"
            ? body.openingBaseline
            : "unknown";
        const dayKey =
          typeof body.dayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dayKey)
            ? body.dayKey
            : undefined;
        const dryRun = body.dryRun === true;
        const result = reconcileTodaysPrintedFilament(current, board?.packages ?? [], Date.now(), {
          openingBaseline: baseline,
          dayKey,
          dryRun,
        });
        printReconcile = result.report;
        return result.state;
      }
      if (action === "verifyMapping") {
        const result = verifyRecipeMapping(current, {
          variantKey: String(body.variantKey ?? ""),
          componentFilamentIds:
            body.componentFilamentIds && typeof body.componentFilamentIds === "object"
              ? (body.componentFilamentIds as Record<string, string | null>)
              : undefined,
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "attachDraft") {
        const result = attachDraftToVariant(current, {
          seedId: String(body.seedId ?? ""),
          variantKey: String(body.variantKey ?? ""),
        });
        if (result.error) throw new Error(result.error);
        return result.state;
      }
      if (action === "costConfig") {
        return {
          ...current,
          costConfig: hydrateCostConfig(body.costConfig ?? body),
        };
      }
      if (action === "openingFilament") {
        return applyOpeningFilamentCount(current).state;
      }
      throw new Error("Bilinmeyen işlem.");
    });
    return NextResponse.json(
      await snapshot(importReport, { matchReport, printReconcile, recipeAlerts }),
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Stok kaydedilemedi." },
      { status: 400 },
    );
  }
}
