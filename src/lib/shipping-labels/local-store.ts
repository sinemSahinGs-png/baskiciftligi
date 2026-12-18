import "server-only";

import {
  applyHold,
  applyPrintResult,
  claimNextJob,
  setCargoReadyFlag,
  enqueueManualPrint,
  enqueueNextSequential,
  enqueuePrintReadyBatch,
  markOpenPrintedAndEnableAuto,
  mergeShipmentSnapshot,
  resetSequential,
  resolveUncertainPrint,
  resumePausedQueue,
  setAutoPrintEnabled,
  type MergeShipmentOptions,
} from "@/domain/shipping-labels/queue";
import type { ExpressPackage, PrintJob, ShippingLabelState } from "@/domain/shipping-labels/types";
import {
  loadShippingLabelStateRaw,
  mutateShippingLabelState,
} from "@/lib/shipping-labels/persist";

const CLAIM_LEASE_MS = 12_000;

export async function loadShippingLabelState(): Promise<ShippingLabelState> {
  return loadShippingLabelStateRaw();
}

export async function syncShippingLabelPackages(
  incoming: ExpressPackage[],
  nowIso = new Date().toISOString(),
  options?: MergeShipmentOptions,
): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = mergeShipmentSnapshot(previous, incoming, nowIso, options);
    return { state: next, value: next };
  });
}

export async function persistShippingLabelState(
  state: ShippingLabelState,
): Promise<ShippingLabelState> {
  return mutateShippingLabelState(() => ({ state, value: state }));
}

export async function updateAutoPrint(
  enabled: boolean,
  baselineIds?: string[],
  baselineOrderNumbers?: string[],
): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const toggled = setAutoPrintEnabled(
      previous,
      enabled,
      new Date().toISOString(),
      baselineIds,
      baselineOrderNumbers,
    );
    return { state: toggled, value: toggled };
  });
}

export async function markOpenPrintedEnableAuto(): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = markOpenPrintedAndEnableAuto(previous, new Date().toISOString());
    return { state: next, value: next };
  });
}

export async function queueManualPrint(
  packageId: string,
  options?: { confirmReprint?: boolean },
): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = enqueueManualPrint(previous, packageId, options);
    return { state: next, value: next };
  });
}

export async function queuePrintReadyBatch(limit?: number): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = enqueuePrintReadyBatch(previous, limit);
    return { state: next, value: next };
  });
}

export async function queueNextSequential(): Promise<{
  state: ShippingLabelState;
  packageId: string | null;
  done: boolean;
  blockedReason: string | null;
}> {
  return mutateShippingLabelState((previous) => {
    const result = enqueueNextSequential(previous);
    return {
      state: result.state,
      value: {
        state: result.state,
        packageId: result.package?.packageId ?? null,
        done: result.done,
        blockedReason: result.blockedReason,
      },
    };
  });
}

export async function resetSequentialProgress(): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = resetSequential(previous);
    return { state: next, value: next };
  });
}

export async function resumePrintQueue(): Promise<{
  state: ShippingLabelState;
  blockedReason: string | null;
}> {
  return mutateShippingLabelState((previous) => {
    const result = resumePausedQueue(previous);
    return { state: result.state, value: result };
  });
}

export async function resolveCheckPrint(
  packageId: string,
  resolution: "printed" | "retry",
): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = resolveUncertainPrint(previous, packageId, resolution);
    return { state: next, value: next };
  });
}

export async function claimPrintJob(
  tabId: string,
  nowMs = Date.now(),
): Promise<{ state: ShippingLabelState; job: PrintJob | null }> {
  return mutateShippingLabelState((previous) => {
    const result = claimNextJob(previous, tabId, nowMs, CLAIM_LEASE_MS);
    return { state: result.state, value: result };
  });
}

export async function holdPrintJob(input: {
  packageId: string;
  cargoTrackingNumber: string;
  reason: string;
  holdMs?: number;
}): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = applyHold(previous, {
      packageId: input.packageId,
      cargoTrackingNumber: input.cargoTrackingNumber,
      reason: input.reason,
      holdUntil: Date.now() + (input.holdMs ?? 20_000),
    });
    return { state: next, value: next };
  });
}

export async function recordPrintResult(input: {
  packageId: string;
  cargoTrackingNumber: string;
  outcome: "printed" | "needs_check" | "release";
  mode: "auto" | "manual";
  reason?: string;
}): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = applyPrintResult(previous, input);
    return { state: next, value: next };
  });
}

export async function setCargoReady(
  packageId: string,
  ready: boolean,
): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = setCargoReadyFlag(previous, packageId, ready, new Date().toISOString());
    return { state: next, value: next };
  });
}

export async function setDemoTick(tick: number): Promise<ShippingLabelState> {
  return mutateShippingLabelState((previous) => {
    const next = { ...previous, demoTick: tick };
    return { state: next, value: next };
  });
}
