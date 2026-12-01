import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import { filamentAvailableGrams } from "@/domain/workshop-stock/logic";
import type { ProductRecipe, StockMovement, WorkshopStockState } from "@/domain/workshop-stock/types";

function recipeReadyForFilamentDeduct(recipe: ProductRecipe | undefined): boolean {
  if (!recipe || recipe.excludeActive) return false;
  if (recipe.lines.length === 0) return false;
  if (recipe.lines.some((line) => !line.filamentId || line.gramsPerUnit <= 0)) return false;
  const components = recipe.components ?? [];
  if (components.length > 0) {
    if (components.some((part) => part.grams == null || (part.colorHint && !part.filamentId))) {
      return false;
    }
  }
  if (recipe.mappingVerified === false) return false;
  if (recipe.status === "color_pending" || recipe.status === "product_pending") return false;
  return true;
}

const IST = "Europe/Istanbul";

export type PrintReconcileLineResult = {
  key: string;
  packageId: string;
  orderNumber: string;
  variantKey: string;
  name: string;
  quantity: number;
  status: "applied" | "pending" | "skipped";
  reason: string;
  usage?: Array<{ filamentId: string; colorName: string; grams: number; costPerGramTry: number | null }>;
};

export type PrintReconcileReport = {
  batchId: string;
  istanbulDate: string;
  openingConflict: boolean;
  openingConflictReason: string | null;
  packageCount: number;
  variantQuantities: Array<{ variantKey: string; name: string; quantity: number }>;
  processed: number;
  pending: number;
  lines: PrintReconcileLineResult[];
  deductedByFilament: Array<{ filamentId: string; label: string; grams: number; remaining: number }>;
  recordedCostTry: number;
};

function istanbulDateKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export function filterPackagesForIstanbulDay(packages: PrepCard[], dayKey: string): PrepCard[] {
  return packages.filter((pkg) => {
    const ms = Date.parse(pkg.orderDate);
    if (!Number.isFinite(ms)) return false;
    return istanbulDateKey(ms) === dayKey;
  });
}

function movement(
  partial: Omit<StockMovement, "id" | "at"> & { id?: string; at?: string },
): StockMovement {
  return {
    id: partial.id ?? crypto.randomUUID(),
    at: partial.at ?? new Date().toISOString(),
    kind: partial.kind,
    targetId: partial.targetId,
    delta: partial.delta,
    reason: partial.reason,
    note: partial.note,
    packageId: partial.packageId,
    runId: partial.runId,
    previousGrams: partial.previousGrams,
    nextGrams: partial.nextGrams,
    costPerGramTry: partial.costPerGramTry,
    openingImportId: partial.openingImportId,
  };
}

function deductGrams(filament: WorkshopStockState["filaments"][number], need: number) {
  let remaining = Math.max(0, Math.round(need));
  let sealed = filament.sealedSpools;
  let open = filament.openGrams;
  let openCap = filament.openCapacityGrams;
  const per = Math.max(1, filament.gramsPerSealedSpool || 1000);
  if (open >= remaining) {
    open -= remaining;
    remaining = 0;
  } else {
    remaining -= open;
    open = 0;
    while (remaining > 0 && sealed > 0) {
      sealed -= 1;
      openCap = per;
      if (remaining <= per) {
        open = per - remaining;
        remaining = 0;
      } else {
        remaining -= per;
        open = 0;
      }
    }
  }
  const next = {
    ...filament,
    sealedSpools: sealed,
    openGrams: open,
    openCapacityGrams: openCap,
    grams: sealed * per + open,
  };
  return next;
}

function alreadyProcessed(
  state: WorkshopStockState,
  batchId: string,
  packageId: string,
  variantKey: string,
): boolean {
  return state.movements.some(
    (row) =>
      row.reason === "production" &&
      row.runId?.startsWith(batchId) &&
      row.packageId === packageId &&
      (row.note.includes(variantKey) || row.targetId === variantKey || row.runId.includes(variantKey)),
  );
}

function lineRunId(batchId: string, packageId: string, variantKey: string) {
  return `${batchId}:${packageId}:${variantKey}`;
}

export type OpeningBaseline = "before_prints" | "after_prints" | "unknown";

/**
 * One-time reconciliation for packages already printed today (Europe/Istanbul).
 * Idempotent via batch/line run IDs. Does not mark packages packed or change TY status.
 */
export function reconcileTodaysPrintedFilament(
  state: WorkshopStockState,
  packages: PrepCard[],
  nowMs = Date.now(),
  options?: {
    openingBaseline?: OpeningBaseline;
    freezePackages?: PrepCard[];
    /** Override Istanbul day (YYYY-MM-DD). */
    dayKey?: string;
    /** Preview only — do not mutate stock. */
    dryRun?: boolean;
  },
): { state: WorkshopStockState; report: PrintReconcileReport } {
  const dayKey = options?.dayKey ?? istanbulDateKey(nowMs);
  const batchId = `printed-reconcile-${dayKey}`;
  const todays = filterPackagesForIstanbulDay(options?.freezePackages ?? packages, dayKey);

  const openingSameDay = (state.appliedOpeningImports ?? []).some(
    (id) =>
      id.includes(dayKey) ||
      id.includes(dayKey.replaceAll("-", "")) ||
      id.endsWith(dayKey),
  );
  // Prefer explicit: if any opening import movement timestamp is same Istanbul day
  const openingMovement = state.movements.find((row) => row.openingImportId);
  const openingOnSameDay =
    openingSameDay ||
    (openingMovement ? istanbulDateKey(Date.parse(openingMovement.at)) === dayKey : false);

  const baseline = options?.openingBaseline ?? "unknown";
  const approvedKey = `${batchId}:approved`;
  const reflectedKey = `${batchId}:already-reflected`;
  const openingConflict =
    openingOnSameDay &&
    baseline === "unknown" &&
    !(state.appliedOpeningImports ?? []).includes(approvedKey) &&
    !(state.appliedOpeningImports ?? []).includes(reflectedKey);
  const openingConflictReason = openingConflict
    ? `Bu baskılar açılış sayımından önce mi sonra mı yapıldı? Açılış (${(state.appliedOpeningImports ?? []).filter((id) => !id.includes(batchId)).join(", ") || "kayıtlı"}) ile baskılar aynı İstanbul gününde.`
    : null;

  const qtyByVariant = new Map<string, { name: string; quantity: number }>();
  const workLines: Array<{
    packageId: string;
    orderNumber: string;
    variantKey: string;
    name: string;
    quantity: number;
  }> = [];

  for (const pkg of todays) {
    for (const item of pkg.items) {
      const variantKey = variantIdentity(item);
      const quantity = Math.max(1, item.quantity || 1);
      const name = item.shortName || item.name;
      workLines.push({
        packageId: pkg.packageId,
        orderNumber: pkg.orderNumber,
        variantKey,
        name,
        quantity,
      });
      const current = qtyByVariant.get(variantKey) ?? { name, quantity: 0 };
      current.quantity += quantity;
      qtyByVariant.set(variantKey, current);
    }
  }

  const lines: PrintReconcileLineResult[] = [];
  let filaments = [...state.filaments];
  const movements: StockMovement[] = [];
  const productionRuns = [...state.productionRuns];
  let recordedCostTry = 0;
  let processed = 0;
  let pending = 0;

  if (todays.length === 0) {
    return {
      state,
      report: {
        batchId,
        istanbulDate: dayKey,
        openingConflict,
        openingConflictReason,
        packageCount: 0,
        variantQuantities: [],
        processed: 0,
        pending: 0,
        lines: [
          {
            key: "none",
            packageId: "",
            orderNumber: "",
            variantKey: "",
            name: "—",
            quantity: 0,
            status: "skipped",
            reason: "Bugün (Europe/Istanbul) tarihli paket satırı bulunamadı.",
          },
        ],
        deductedByFilament: [],
        recordedCostTry: 0,
      },
    };
  }

  for (const line of workLines) {
    const key = `${line.packageId}:${line.variantKey}`;
    const runId = lineRunId(batchId, line.packageId, line.variantKey);

    if (
      productionRuns.some((run) => run.runId === runId) ||
      alreadyProcessed(state, batchId, line.packageId, line.variantKey)
    ) {
      lines.push({
        ...line,
        key,
        status: "skipped",
        reason: "Bu paket/satır için düşüm zaten kaydedilmiş.",
      });
      continue;
    }

    if (openingConflict) {
      pending += 1;
      lines.push({
        ...line,
        key,
        status: "pending",
        reason: openingConflictReason ?? "Açılış sayımı çakışması",
      });
      continue;
    }

    if (
      openingOnSameDay &&
      baseline === "after_prints" &&
      !(state.appliedOpeningImports ?? []).includes(reflectedKey)
    ) {
      // Mark once after loop via appliedOpeningImports; per-line already-reflected
      lines.push({
        ...line,
        key,
        status: "skipped",
        reason: "Açılış sayımı baskılardan sonra alındı; tüketim zaten fiziksel bakiyede yansımış.",
      });
      continue;
    }

    const recipe = state.recipes.find((item) => item.variantKey === line.variantKey);
    if (!recipe) {
      pending += 1;
      lines.push({
        ...line,
        key,
        status: "pending",
        reason: "Ürün reçetesi yok / eşleşme yok.",
      });
      continue;
    }
    if ((recipe.components ?? []).some((part) => part.grams == null)) {
      pending += 1;
      lines.push({
        ...line,
        key,
        status: "pending",
        reason: "Gramaj eksik.",
      });
      continue;
    }
    if (!recipeReadyForFilamentDeduct(recipe)) {
      pending += 1;
      lines.push({
        ...line,
        key,
        status: "pending",
        reason: "Parça rengi veya filament seçimi eksik.",
      });
      continue;
    }

    const usage = recipe.lines.map((row) => ({
      filamentId: row.filamentId,
      grams: row.gramsPerUnit * line.quantity,
    }));

    let short = false;
    for (const row of usage) {
      const filament = filaments.find((item) => item.id === row.filamentId);
      if (!filament || filamentAvailableGrams(filament) < row.grams) {
        short = true;
        break;
      }
    }
    if (short) {
      const missing = usage
        .map((row) => {
          const filament = filaments.find((item) => item.id === row.filamentId);
          if (!filament) return null;
          const available = filamentAvailableGrams(filament);
          if (available >= row.grams) return null;
          const color = filament.colorName;
          if (/fildişi|fildisi|ivory/i.test(color) && available <= 0) {
            return `Fildişi stok sayımı gerekli · gereken ${row.grams} g`;
          }
          return `${color}: gereken ${row.grams} g · elde ${available} g`;
        })
        .filter(Boolean);
      pending += 1;
      lines.push({
        ...line,
        key,
        status: "pending",
        reason: missing.length
          ? missing.join(" · ")
          : "Stok yetersiz — çok renkli satırın tamamı bekliyor.",
      });
      continue;
    }

    const usageDetail: PrintReconcileLineResult["usage"] = [];
    for (const row of usage) {
      const before = filaments.find((item) => item.id === row.filamentId)!;
      const previousGrams = filamentAvailableGrams(before);
      const need = Math.max(0, Math.round(row.grams));
      filaments = filaments.map((item) =>
        item.id === row.filamentId ? deductGrams(item, need) : item,
      );
      const after = filaments.find((item) => item.id === row.filamentId)!;
      const cost = before.costPerGramTry ?? null;
      if (cost != null) recordedCostTry += need * cost;
      usageDetail.push({
        filamentId: before.id,
        colorName: before.colorName,
        grams: need,
        costPerGramTry: cost,
      });
      movements.push(
        movement({
          kind: "filament",
          targetId: before.id,
          delta: -need,
          reason: "production",
          note: `Bugünkü baskı mutabakatı · ${line.variantKey} · ${line.quantity} adet`,
          packageId: line.packageId,
          runId,
          previousGrams,
          nextGrams: filamentAvailableGrams(after),
          costPerGramTry: cost,
        }),
      );
    }

    processed += 1;
    lines.push({
      ...line,
      key,
      status: "applied",
      reason: "Filament düşüldü (bitmiş stok / paket durumu değiştirilmedi).",
      usage: usageDetail,
    });

    productionRuns.unshift({
      runId,
      variantKey: line.variantKey,
      quantity: line.quantity,
      at: new Date(nowMs).toISOString(),
    });
  }

  const deductedMap = new Map<string, { label: string; grams: number; remaining: number }>();
  for (const line of lines) {
    if (line.status !== "applied" || !line.usage) continue;
    for (const row of line.usage) {
      const filament = filaments.find((item) => item.id === row.filamentId)!;
      const current = deductedMap.get(row.filamentId) ?? {
        label: [filament.brand, filament.productLine, filament.colorName].filter(Boolean).join(" · "),
        grams: 0,
        remaining: filamentAvailableGrams(filament),
      };
      current.grams += row.grams;
      current.remaining = filamentAvailableGrams(filament);
      deductedMap.set(row.filamentId, current);
    }
  }

  let appliedOpeningImports = [...(state.appliedOpeningImports ?? [])];
  if (openingOnSameDay && baseline === "before_prints" && !appliedOpeningImports.includes(approvedKey)) {
    appliedOpeningImports.push(approvedKey);
  }
  if (openingOnSameDay && baseline === "after_prints" && !appliedOpeningImports.includes(reflectedKey)) {
    appliedOpeningImports.push(reflectedKey);
  }

  const nextState = options?.dryRun
    ? state
    : {
        ...state,
        filaments,
        movements: [...movements, ...state.movements],
        productionRuns,
        appliedOpeningImports,
      };

  return {
    state: nextState,
    report: {
      batchId,
      istanbulDate: dayKey,
      openingConflict,
      openingConflictReason,
      packageCount: todays.length,
      variantQuantities: [...qtyByVariant.entries()].map(([variantKey, row]) => ({
        variantKey,
        name: row.name,
        quantity: row.quantity,
      })),
      processed,
      pending,
      lines,
      deductedByFilament: [...deductedMap.entries()].map(([filamentId, row]) => ({
        filamentId,
        ...row,
      })),
      recordedCostTry: Math.round(recordedCostTry * 100) / 100,
    },
  };
}
