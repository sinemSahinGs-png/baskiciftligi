import { DEMO_PACKAGE_IDS } from "@/domain/shipping-labels/demo-fixtures";
import {
  isCancelledTrendyolStatus,
  isProcessingStageStatus,
} from "@/domain/shipping-labels/map-packages";
import {
  followingSequentialId,
  isPrintReadyPackage,
  nextSequentialPackage,
  remainingPrintReady,
  sortByOrderDateDesc,
} from "@/domain/shipping-labels/print-selection";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";
import {
  NEW_STAGE_STATUS,
  printKey,
  type ExpressPackage,
  type PrintJob,
  type ShippingLabelState,
  type PrintStatus,
  type TrackedPackage,
} from "@/domain/shipping-labels/types";

function labelMetaForPackage(
  pkg: Pick<ExpressPackage, "buyerName" | "buyerAddressLine" | "labelSummary" | "items">,
): Pick<PrintJob, "buyerName" | "buyerAddressLine" | "productLine"> {
  return {
    buyerName: pkg.buyerName?.trim() || "",
    buyerAddressLine: pkg.buyerAddressLine?.trim() || "",
    productLine: pkg.labelSummary || summarizeLabelItems(pkg.items) || "",
  };
}

export type MergeShipmentOptions = {
  dataMode?: "live" | "demo";
  watchPackages?: ExpressPackage[];
};

export function isDemoPackageRef(packageId: string, origin?: string): boolean {
  return origin === "demo" || DEMO_PACKAGE_IDS.includes(packageId as (typeof DEMO_PACKAGE_IDS)[number]);
}

export function stripDemoArtifacts(state: ShippingLabelState): ShippingLabelState {
  const hadOnlyDemo =
    state.packages.length > 0 &&
    state.packages.every((pkg) => isDemoPackageRef(pkg.packageId, pkg.origin));
  return {
    ...state,
    packages: state.packages.filter(
      (pkg) => !isDemoPackageRef(pkg.packageId, pkg.origin),
    ),
    jobs: state.jobs.filter((job) => !isDemoPackageRef(job.packageId)),
    autoPrintedKeys: state.autoPrintedKeys.filter((key) => {
      const id = key.split(":")[0] ?? "";
      return !isDemoPackageRef(id);
    }),
    firstSyncCompleted: hadOnlyDemo ? false : state.firstSyncCompleted,
  };
}

const emptySettings = {
  autoPrintEnabled: false,
  autoPrintEnabledAt: null as string | null,
};

export function emptyShippingLabelState(): ShippingLabelState {
  return {
    firstSyncCompleted: false,
    settings: { ...emptySettings },
    packages: [],
    autoPrintedKeys: [],
    jobs: [],
    demoTick: 0,
    autoBaselineIds: [],
    autoBaselineOrderNumbers: [],
    watchedNewOrderNumbers: [],
    sequentialNextId: null,
    sequentialDone: false,
    queuePaused: false,
    cargoReadyByPackageId: {},
  };
}

export function hydratePrintVerification(state: ShippingLabelState): ShippingLabelState {
  let changed = false;
  const packages = state.packages.map((pkg) => {
    const verifiedAt = pkg.printVerifiedAt ?? null;
    if (pkg.printStatus === "printed" && !verifiedAt) {
      changed = true;
      return { ...pkg, printStatus: "unprinted" as const, printVerifiedAt: null };
    }
    if (pkg.printStatus !== "printed" && verifiedAt) {
      changed = true;
      return { ...pkg, printVerifiedAt: null };
    }
    if (pkg.printVerifiedAt === undefined) {
      changed = true;
      return { ...pkg, printVerifiedAt: verifiedAt };
    }
    return { ...pkg, printVerifiedAt: verifiedAt };
  });
  return changed ? { ...state, packages } : state;
}

export function setCargoReadyFlag(
  state: ShippingLabelState,
  packageId: string,
  ready: boolean,
  nowIso = new Date().toISOString(),
): ShippingLabelState {
  const next = { ...state.cargoReadyByPackageId };
  if (ready) next[packageId] = nowIso;
  else delete next[packageId];
  return { ...state, cargoReadyByPackageId: next };
}

function baseStatus(pkg: ExpressPackage): TrackedPackage["printStatus"] {
  if (isCancelledTrendyolStatus(pkg.trendyolStatus)) return "cancelled";
  if (!isValidCargoTrackingNumber(pkg.cargoTrackingNumber)) return "waiting_tracking";
  return "unprinted";
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function shouldAutoEnqueue(input: {
  autoPrintEnabled: boolean;
  printStatus: TrackedPackage["printStatus"];
  inBaselineOrder: boolean;
  hasBaselineOrders: boolean;
  fromFirstSync: boolean;
  printReady: boolean;
}): boolean {
  if (!input.autoPrintEnabled) return false;
  if (!input.hasBaselineOrders) return false;
  if (input.fromFirstSync) return false;
  if (!input.printReady) return false;
  if (input.inBaselineOrder) return false;
  if (input.printStatus === "printed" || input.printStatus === "needs_check") {
    return false;
  }
  return true;
}

export function mergeShipmentSnapshot(
  previous: ShippingLabelState,
  incoming: ExpressPackage[],
  nowIso: string,
  options?: MergeShipmentOptions,
): ShippingLabelState {
  const dataMode = options?.dataMode ?? "demo";
  const base = dataMode === "live" ? stripDemoArtifacts(previous) : previous;
  const byId = new Map(base.packages.map((pkg) => [pkg.packageId, pkg]));
  const autoPrinted = new Set(base.autoPrintedKeys);
  const jobs = base.jobs.filter((job) => {
    if (dataMode === "live" && isDemoPackageRef(job.packageId)) return false;
    const next = incoming.find((pkg) => pkg.packageId === job.packageId);
    if (!next) return dataMode !== "live";
    if (isCancelledTrendyolStatus(next.trendyolStatus)) return false;
    if (next.cargoTrackingNumber !== job.cargoTrackingNumber) return false;
    return true;
  });
  const jobKeys = new Set(jobs.map((job) => job.key));
  const incomingPackages =
    dataMode === "live"
      ? incoming.filter((pkg) => !isDemoPackageRef(pkg.packageId, pkg.origin))
      : incoming;

  const watchIncoming = (options?.watchPackages ?? []).filter(
    (pkg) => dataMode !== "live" || !isDemoPackageRef(pkg.packageId, pkg.origin),
  );
  const watchedNew = new Set(base.watchedNewOrderNumbers);
  if (base.settings.autoPrintEnabled) {
    for (const pkg of watchIncoming) {
      if (pkg.trendyolStatus !== NEW_STAGE_STATUS) continue;
      if (base.autoBaselineIds.includes(pkg.packageId)) continue;
      watchedNew.add(pkg.orderNumber);
    }
  }
  const baselineOrders = new Set(base.autoBaselineOrderNumbers);
  const firstSyncCompleted = true;
  const stagePackages = incomingPackages.filter(
    (pkg) =>
      isProcessingStageStatus(pkg.trendyolStatus) ||
      isCancelledTrendyolStatus(pkg.trendyolStatus),
  );
  const packages: TrackedPackage[] = stagePackages.map((raw) => {
    const existing = byId.get(raw.packageId);
    const cancelled = isCancelledTrendyolStatus(raw.trendyolStatus);
    const tracking = raw.cargoTrackingNumber;
    const firstSeenAt = existing?.firstSeenAt ?? nowIso;
    const fromFirstSync = existing?.fromFirstSync ?? !base.firstSyncCompleted;
    const hasTracking = isValidCargoTrackingNumber(tracking);
    const hadTrackingOnFirstSee =
      existing?.hadTrackingOnFirstSee ?? hasTracking;
    const trackingFirstSeenAt = hasTracking
      ? (existing?.trackingFirstSeenAt ?? nowIso)
      : existing?.trackingFirstSeenAt ?? null;

    let printStatus = existing?.printStatus ?? baseStatus(raw);
    const printReady = isPrintReadyPackage({
      trendyolStatus: raw.trendyolStatus,
      cargoTrackingNumber: tracking,
      printStatus,
    });
    const autoEligible =
      !(dataMode === "live" && isDemoPackageRef(raw.packageId, raw.origin)) &&
      shouldAutoEnqueue({
        autoPrintEnabled: base.settings.autoPrintEnabled,
        printStatus,
        inBaselineOrder: baselineOrders.has(raw.orderNumber),
        hasBaselineOrders: baselineOrders.size > 0,
        fromFirstSync,
        printReady,
      });
    if (cancelled) {
      printStatus = "cancelled";
    } else if (printStatus === "cancelled") {
      printStatus = baseStatus(raw);
    } else if (
      printStatus === "waiting_tracking" &&
      isValidCargoTrackingNumber(tracking)
    ) {
      printStatus = "unprinted";
    }

    const key = isValidCargoTrackingNumber(tracking)
      ? printKey(raw.packageId, tracking)
      : "";

    if (printStatus === "printed" || printStatus === "needs_check") {
      // keep
    } else if (cancelled) {
      printStatus = "cancelled";
    } else if (key && jobKeys.has(key)) {
      const job = jobs.find((item) => item.key === key);
      printStatus = job?.claimedBy ? "printing" : "queued";
    } else if (autoEligible && key && !autoPrinted.has(key)) {
      jobs.push({
        key,
        packageId: raw.packageId,
        cargoTrackingNumber: tracking,
        mode: "auto",
        claimedBy: null,
        claimedUntil: null,
        ...labelMetaForPackage(raw),
      });
      jobKeys.add(key);
      printStatus = "queued";
    } else if (!isValidCargoTrackingNumber(tracking) && !cancelled) {
      printStatus = "waiting_tracking";
    }

    return {
      ...raw,
      cargoTrackingNumber: tracking,
      firstSeenAt,
      trackingFirstSeenAt,
      lastSeenAt: nowIso,
      printStatus,
      autoEligible,
      fromFirstSync,
      hadTrackingOnFirstSee,
      holdReason: existing?.holdReason ?? null,
      holdUntil: existing?.holdUntil ?? null,
      printVerifiedAt:
        printStatus === "printed" ? (existing?.printVerifiedAt ?? null) : null,
    };
  });

  return {
    ...base,
    firstSyncCompleted,
    packages: sortByOrderDateDesc(packages),
    jobs,
    autoPrintedKeys: [...autoPrinted],
    watchedNewOrderNumbers: [...watchedNew],
  };
}

/**
 * Mark every tracking-ready open package as printed (verified), clear their jobs,
 * then turn auto-print on with current orders as baseline so only *new* ones print.
 */
export function markOpenPrintedAndEnableAuto(
  state: ShippingLabelState,
  nowIso: string,
): ShippingLabelState {
  const openStatuses = new Set([
    "unprinted",
    "queued",
    "printing",
    "needs_check",
  ]);
  const markedIds = new Set<string>();
  const packages = state.packages.map((pkg) => {
    if (!openStatuses.has(pkg.printStatus)) return pkg;
    if (!isValidCargoTrackingNumber(pkg.cargoTrackingNumber)) return pkg;
    markedIds.add(pkg.packageId);
    return {
      ...pkg,
      printStatus: "printed" as const,
      printVerifiedAt: nowIso,
      autoEligible: false,
      holdReason: null,
      holdUntil: null,
    };
  });
  const jobs = state.jobs.filter((job) => !markedIds.has(job.packageId));
  const baselineIds = packages.map((pkg) => pkg.packageId);
  const baselineOrderNumbers = uniqueStrings(packages.map((pkg) => pkg.orderNumber));
  return setAutoPrintEnabled(
    {
      ...state,
      packages,
      jobs,
      queuePaused: false,
    },
    true,
    nowIso,
    baselineIds,
    baselineOrderNumbers,
  );
}

export function setAutoPrintEnabled(
  state: ShippingLabelState,
  enabled: boolean,
  nowIso: string,
  baselineIds?: string[],
  baselineOrderNumbers?: string[],
): ShippingLabelState {
  if (!enabled) {
    return {
      ...state,
      settings: { autoPrintEnabled: false, autoPrintEnabledAt: null },
      autoBaselineIds: [],
      autoBaselineOrderNumbers: [],
      watchedNewOrderNumbers: [],
      jobs: state.jobs.filter((job) => job.mode === "manual" || job.claimedBy),
      packages: state.packages.map((pkg) =>
        pkg.printStatus === "queued" &&
        !state.jobs.some((job) => job.packageId === pkg.packageId && job.claimedBy)
          ? {
              ...pkg,
              printStatus: isValidCargoTrackingNumber(pkg.cargoTrackingNumber)
                ? "unprinted"
                : "waiting_tracking",
              autoEligible: false,
            }
          : { ...pkg, autoEligible: false },
      ),
    };
  }
  return {
    ...state,
    settings: { autoPrintEnabled: true, autoPrintEnabledAt: nowIso },
    autoBaselineIds: baselineIds ?? state.packages.map((pkg) => pkg.packageId),
    autoBaselineOrderNumbers:
      baselineOrderNumbers ?? uniqueStrings(state.packages.map((pkg) => pkg.orderNumber)),
    watchedNewOrderNumbers: [],
  };
}

export function findPackagesByTracking(
  state: ShippingLabelState,
  cargoTrackingNumber: string,
): TrackedPackage[] {
  const tracking = cargoTrackingNumber.trim();
  if (!tracking) return [];
  return state.packages.filter((pkg) => pkg.cargoTrackingNumber === tracking);
}

export function enqueueManualPrint(
  state: ShippingLabelState,
  packageId: string,
  options?: { confirmReprint?: boolean },
): ShippingLabelState {
  const pkg = state.packages.find((item) => item.packageId === packageId);
  if (!pkg || !isPrintReadyPackage(pkg)) {
    return state;
  }
  if (pkg.printStatus === "printed" && !options?.confirmReprint) {
    return state;
  }
  if (pkg.printStatus === "needs_check" && !options?.confirmReprint) {
    return state;
  }
  const key = printKey(pkg.packageId, pkg.cargoTrackingNumber);
  if (state.jobs.some((job) => job.key === key || job.packageId === packageId)) {
    return state;
  }
  const job: PrintJob = {
    key,
    packageId: pkg.packageId,
    cargoTrackingNumber: pkg.cargoTrackingNumber,
    mode: "manual",
    claimedBy: null,
    claimedUntil: null,
    ...labelMetaForPackage(pkg),
  };
  return {
    ...state,
    jobs: [...state.jobs, job],
    packages: state.packages.map((item) =>
      item.packageId === packageId
        ? { ...item, printStatus: "queued", printVerifiedAt: null }
        : item,
    ),
  };
}

export function enqueuePrintReadyBatch(
  state: ShippingLabelState,
  limit?: number,
): ShippingLabelState {
  const ready = remainingPrintReady(state.packages);
  const selected = typeof limit === "number" ? ready.slice(0, Math.max(0, limit)) : ready;
  let next = state;
  for (const pkg of selected) {
    next = enqueueManualPrint(next, pkg.packageId);
  }
  return next;
}

export function uncertainCheckPackage(state: ShippingLabelState): TrackedPackage | null {
  const cursor = nextSequentialPackage(state.packages, state.sequentialNextId);
  if (cursor?.printStatus === "needs_check") return cursor;
  return state.packages.find((pkg) => pkg.printStatus === "needs_check") ?? null;
}

function checkBlockReason(pkg: TrackedPackage): string {
  const detail = pkg.holdReason?.trim();
  return detail
    ? `Paket ${pkg.packageId}: ${detail}`
    : `Paket ${pkg.packageId} için baskı sonucu belirsiz. Otomatik tekrar yok. Etiket çıktı veya Etiket çıkmadı seçin.`;
}

export function enqueueNextSequential(state: ShippingLabelState): {
  state: ShippingLabelState;
  package: TrackedPackage | null;
  done: boolean;
  blockedReason: string | null;
} {
  const blocked = uncertainCheckPackage(state);
  if (blocked) {
    return {
      state: {
        ...state,
        queuePaused: true,
        sequentialNextId: blocked.packageId,
      },
      package: blocked,
      done: false,
      blockedReason: checkBlockReason(blocked),
    };
  }
  if (state.queuePaused) {
    return {
      state,
      package: null,
      done: false,
      blockedReason: "Kuyruk duraklatıldı.",
    };
  }
  if (state.sequentialDone) {
    return { state, package: null, done: true, blockedReason: null };
  }
  const target = nextSequentialPackage(state.packages, state.sequentialNextId);
  if (!target) {
    return {
      state: { ...state, sequentialDone: true },
      package: null,
      done: true,
      blockedReason: null,
    };
  }
  if (state.jobs.some((job) => job.packageId === target.packageId)) {
    return {
      state: { ...state, sequentialNextId: target.packageId, sequentialDone: false },
      package: target,
      done: false,
      blockedReason: null,
    };
  }
  const queued = enqueueManualPrint(state, target.packageId, {
    confirmReprint: false,
  });
  return {
    state: { ...queued, sequentialNextId: target.packageId, sequentialDone: false },
    package: target,
    done: false,
    blockedReason: null,
  };
}

export function resetSequential(state: ShippingLabelState): ShippingLabelState {
  return {
    ...state,
    sequentialNextId: null,
    sequentialDone: false,
    queuePaused: false,
  };
}

export function resumePausedQueue(state: ShippingLabelState): {
  state: ShippingLabelState;
  blockedReason: string | null;
} {
  const blocked = uncertainCheckPackage(state);
  if (blocked) {
    return {
      state: {
        ...state,
        queuePaused: true,
        sequentialNextId: blocked.packageId,
      },
      blockedReason: checkBlockReason(blocked),
    };
  }
  return { state: { ...state, queuePaused: false }, blockedReason: null };
}

export function resolveUncertainPrint(
  state: ShippingLabelState,
  packageId: string,
  resolution: "printed" | "retry",
): ShippingLabelState {
  const pkg = state.packages.find((item) => item.packageId === packageId);
  if (!pkg || pkg.printStatus !== "needs_check") return state;
  if (resolution === "printed") {
    return applyPrintResult(state, {
      packageId: pkg.packageId,
      cargoTrackingNumber: pkg.cargoTrackingNumber,
      outcome: "printed",
      mode: "manual",
    });
  }
  const cleared: ShippingLabelState = {
    ...state,
    queuePaused: false,
    sequentialNextId: pkg.packageId,
    sequentialDone: false,
    packages: state.packages.map((item) =>
      item.packageId === packageId
        ? {
            ...item,
            printStatus: "unprinted",
            printVerifiedAt: null,
            holdReason: null,
            holdUntil: null,
          }
        : item,
    ),
    jobs: state.jobs.filter((job) => job.packageId !== packageId),
  };
  return enqueueManualPrint(cleared, packageId, { confirmReprint: true });
}

const MAX_CLAIM_LEASE_MS = 20_000;

export function expireStalePrints(
  state: ShippingLabelState,
  nowMs: number,
): ShippingLabelState {
  const expiredKeys = new Set(
    state.jobs
      .filter((job) => {
        if (job.claimedUntil == null) return false;
        if (job.claimedUntil < nowMs) return true;
        return job.claimedUntil - nowMs > MAX_CLAIM_LEASE_MS;
      })
      .map((job) => job.key),
  );
  const remainingJobs = state.jobs.filter((job) => !expiredKeys.has(job.key));
  const liveClaimKeys = new Set(
    remainingJobs
      .filter((job) => job.claimedBy && job.claimedUntil && job.claimedUntil >= nowMs)
      .map((job) => job.key),
  );
  let paused = state.queuePaused;
  let changed = expiredKeys.size > 0;
  const packages = state.packages.map((pkg) => {
    const key = printKey(pkg.packageId, pkg.cargoTrackingNumber);
    if (pkg.printStatus !== "printing") return pkg;
    if (liveClaimKeys.has(key)) return pkg;
    changed = true;
    paused = true;
    return {
      ...pkg,
      printStatus: "needs_check" as const,
      holdReason: "Baskı isteği süre sınırını aştı. Yazıcı sonucu belirsiz.",
      holdUntil: null,
    };
  });
  if (!changed) return state;
  return {
    ...state,
    queuePaused: paused,
    packages,
    jobs: remainingJobs.filter((job) => {
      const pkg = packages.find((item) => item.packageId === job.packageId);
      return pkg?.printStatus !== "needs_check";
    }),
  };
}

export function claimNextJob(
  state: ShippingLabelState,
  tabId: string,
  nowMs: number,
  leaseMs: number,
): { state: ShippingLabelState; job: PrintJob | null } {
  const expired = expireStalePrints(state, nowMs);
  const jobs = expired.jobs.map((job) =>
    job.claimedUntil && job.claimedUntil < nowMs
      ? { ...job, claimedBy: null, claimedUntil: null }
      : job,
  );
  const livePresent = expired.packages.some(
    (pkg) => !isDemoPackageRef(pkg.packageId, pkg.origin),
  );
  if (expired.queuePaused) {
    return { state: { ...expired, jobs }, job: null };
  }
  const stillClaimed = jobs.some(
    (job) => job.claimedBy && job.claimedUntil && job.claimedUntil >= nowMs,
  );
  if (stillClaimed) {
    return { state: { ...expired, jobs }, job: null };
  }
  const next = jobs.find((job) => {
    if (job.claimedBy && job.claimedBy !== tabId) return false;
    if (livePresent && isDemoPackageRef(job.packageId)) return false;
    if (!expired.settings.autoPrintEnabled && job.mode === "auto") return false;
    const pkg = expired.packages.find((item) => item.packageId === job.packageId);
    if (!pkg) return false;
    if (!isPrintReadyPackage(pkg) && pkg.printStatus !== "queued" && pkg.printStatus !== "printing") {
      return false;
    }
    if (!isProcessingStageStatus(pkg.trendyolStatus)) return false;
    if (!isValidCargoTrackingNumber(pkg.cargoTrackingNumber)) return false;
    if (pkg.cargoTrackingNumber !== job.cargoTrackingNumber) return false;
    if (pkg.printStatus === "needs_check") return false;
    if (pkg.holdUntil && pkg.holdUntil > nowMs) return false;
    return true;
  });
  if (!next) {
    return { state: { ...expired, jobs }, job: null };
  }
  const claimed: PrintJob = {
    ...next,
    claimedBy: tabId,
    claimedUntil: nowMs + leaseMs,
  };
  return {
    state: {
      ...expired,
      jobs: jobs.map((job) => (job.key === claimed.key ? claimed : job)),
      packages: expired.packages.map((pkg) =>
        pkg.packageId === claimed.packageId &&
        pkg.cargoTrackingNumber === claimed.cargoTrackingNumber
          ? { ...pkg, printStatus: "printing", holdReason: null, holdUntil: null }
          : pkg,
      ),
    },
    job: claimed,
  };
}

export function applyHold(
  state: ShippingLabelState,
  input: {
    packageId: string;
    cargoTrackingNumber: string;
    reason: string;
    holdUntil: number;
  },
): ShippingLabelState {
  const key = printKey(input.packageId, input.cargoTrackingNumber);
  return {
    ...state,
    jobs: state.jobs.map((job) =>
      job.key === key ? { ...job, claimedBy: null, claimedUntil: null } : job,
    ),
    packages: state.packages.map((pkg) =>
      pkg.packageId === input.packageId
        ? {
            ...pkg,
            printStatus: pkg.printStatus === "printing" ? "queued" : pkg.printStatus,
            holdReason: input.reason,
            holdUntil: input.holdUntil,
          }
        : pkg,
    ),
  };
}

export function applyPrintResult(
  state: ShippingLabelState,
  input: {
    packageId: string;
    cargoTrackingNumber: string;
    outcome: "printed" | "needs_check" | "release";
    mode: "auto" | "manual";
    reason?: string;
  },
): ShippingLabelState {
  const key = printKey(input.packageId, input.cargoTrackingNumber);
  if (input.outcome === "release") {
    return {
      ...state,
      jobs: state.jobs.map((job) =>
        job.key === key ? { ...job, claimedBy: null, claimedUntil: null } : job,
      ),
      packages: state.packages.map((pkg) =>
        pkg.packageId === input.packageId && pkg.printStatus === "printing"
          ? { ...pkg, printStatus: "queued" }
          : pkg,
      ),
    };
  }

  const autoPrintedKeys =
    input.outcome === "printed" && input.mode === "auto"
      ? Array.from(new Set([...state.autoPrintedKeys, key]))
      : input.outcome === "needs_check"
        ? Array.from(new Set([...state.autoPrintedKeys, key]))
        : state.autoPrintedKeys;

  const packages = state.packages.map((pkg) => {
    const samePackage = pkg.packageId === input.packageId;
    const sameTracking =
      !input.cargoTrackingNumber ||
      !pkg.cargoTrackingNumber ||
      pkg.cargoTrackingNumber === input.cargoTrackingNumber;
    if (!samePackage || !sameTracking) return pkg;
    return {
      ...pkg,
      printStatus: (input.outcome === "printed" ? "printed" : "needs_check") as PrintStatus,
      printVerifiedAt: input.outcome === "printed" ? new Date().toISOString() : null,
      holdReason:
        input.outcome === "needs_check"
          ? (input.reason ?? "Yazdır tıklandı; yazıcı teyidi yok.")
          : null,
      holdUntil: null,
    };
  });

  let sequentialNextId = state.sequentialNextId;
  let sequentialDone = state.sequentialDone;
  if (input.outcome === "printed" && state.sequentialNextId === input.packageId) {
    const follow = followingSequentialId(packages);
    sequentialNextId = follow.nextId;
    sequentialDone = follow.done;
  }

  return {
    ...state,
    autoPrintedKeys,
    queuePaused: input.outcome === "needs_check" ? true : false,
    sequentialNextId,
    sequentialDone,
    jobs: state.jobs.filter((job) => job.key !== key),
    packages,
  };
}
