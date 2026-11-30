import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  applyHold,
  applyPrintResult,
  claimNextJob,
  emptyShippingLabelState,
  setCargoReadyFlag,
  expireStalePrints,
  hydratePrintVerification,
  enqueueManualPrint,
  enqueueNextSequential,
  enqueuePrintReadyBatch,
  mergeShipmentSnapshot,
  resetSequential,
  resolveUncertainPrint,
  resumePausedQueue,
  setAutoPrintEnabled,
  type MergeShipmentOptions,
} from "@/domain/shipping-labels/queue";
import type {
  ExpressPackage,
  PrintJob,
  ShippingLabelState,
} from "@/domain/shipping-labels/types";

const storeFile = () =>
  path.join(process.cwd(), ".octo-data", "shipping-labels.json");

const CLAIM_LEASE_MS = 12_000;

let chain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readState(): Promise<ShippingLabelState> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ storeFile(), "utf8");
    const parsed = JSON.parse(raw) as ShippingLabelState;
    const empty = emptyShippingLabelState();
    const hydrated: ShippingLabelState = {
      ...empty,
      ...parsed,
      settings: {
        autoPrintEnabled: Boolean(parsed.settings?.autoPrintEnabled),
        autoPrintEnabledAt: parsed.settings?.autoPrintEnabledAt ?? null,
      },
      packages: Array.isArray(parsed.packages) ? parsed.packages : [],
      autoPrintedKeys: Array.isArray(parsed.autoPrintedKeys)
        ? parsed.autoPrintedKeys
        : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      autoBaselineIds: Array.isArray(parsed.autoBaselineIds)
        ? parsed.autoBaselineIds
        : [],
      autoBaselineOrderNumbers: Array.isArray(parsed.autoBaselineOrderNumbers)
        ? parsed.autoBaselineOrderNumbers
        : [],
      watchedNewOrderNumbers: Array.isArray(parsed.watchedNewOrderNumbers)
        ? parsed.watchedNewOrderNumbers
        : [],
      sequentialNextId: parsed.sequentialNextId ?? null,
      sequentialDone: Boolean(parsed.sequentialDone),
      queuePaused: Boolean(parsed.queuePaused),
      cargoReadyByPackageId:
        parsed.cargoReadyByPackageId && typeof parsed.cargoReadyByPackageId === "object"
          ? parsed.cargoReadyByPackageId
          : {},
    };
    return hydratePrintVerification(expireStalePrints(hydrated, Date.now()));
  } catch {
    return emptyShippingLabelState();
  }
}

async function writeState(state: ShippingLabelState) {
  const file = storeFile();
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  await writeFile(
    /* turbopackIgnore: true */ file,
    JSON.stringify(state, null, 2),
    "utf8",
  );
}

export async function loadShippingLabelState(): Promise<ShippingLabelState> {
  return withLock(async () => readState());
}

export async function syncShippingLabelPackages(
  incoming: ExpressPackage[],
  nowIso = new Date().toISOString(),
  options?: MergeShipmentOptions,
): Promise<ShippingLabelState> {
  return withLock(async () => {
    const previous = await readState();
    const next = mergeShipmentSnapshot(previous, incoming, nowIso, options);
    await writeState(next);
    return next;
  });
}

export async function persistShippingLabelState(
  state: ShippingLabelState,
): Promise<ShippingLabelState> {
  return withLock(async () => {
    await writeState(state);
    return state;
  });
}

export async function updateAutoPrint(
  enabled: boolean,
  baselineIds?: string[],
  baselineOrderNumbers?: string[],
): Promise<ShippingLabelState> {
  return withLock(async () => {
    const previous = await readState();
    const toggled = setAutoPrintEnabled(
      previous,
      enabled,
      new Date().toISOString(),
      baselineIds,
      baselineOrderNumbers,
    );
    await writeState(toggled);
    return toggled;
  });
}

export async function queueManualPrint(
  packageId: string,
  options?: { confirmReprint?: boolean },
): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = enqueueManualPrint(await readState(), packageId, options);
    await writeState(next);
    return next;
  });
}

export async function queuePrintReadyBatch(limit?: number): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = enqueuePrintReadyBatch(await readState(), limit);
    await writeState(next);
    return next;
  });
}

export async function queueNextSequential(): Promise<{
  state: ShippingLabelState;
  packageId: string | null;
  done: boolean;
  blockedReason: string | null;
}> {
  return withLock(async () => {
    const result = enqueueNextSequential(await readState());
    await writeState(result.state);
    return {
      state: result.state,
      packageId: result.package?.packageId ?? null,
      done: result.done,
      blockedReason: result.blockedReason,
    };
  });
}

export async function resetSequentialProgress(): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = resetSequential(await readState());
    await writeState(next);
    return next;
  });
}

export async function resumePrintQueue(): Promise<{
  state: ShippingLabelState;
  blockedReason: string | null;
}> {
  return withLock(async () => {
    const result = resumePausedQueue(await readState());
    await writeState(result.state);
    return result;
  });
}

export async function resolveCheckPrint(
  packageId: string,
  resolution: "printed" | "retry",
): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = resolveUncertainPrint(await readState(), packageId, resolution);
    await writeState(next);
    return next;
  });
}

export async function claimPrintJob(
  tabId: string,
  nowMs = Date.now(),
): Promise<{ state: ShippingLabelState; job: PrintJob | null }> {
  return withLock(async () => {
    const result = claimNextJob(await readState(), tabId, nowMs, CLAIM_LEASE_MS);
    await writeState(result.state);
    return result;
  });
}

export async function holdPrintJob(input: {
  packageId: string;
  cargoTrackingNumber: string;
  reason: string;
  holdMs?: number;
}): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = applyHold(await readState(), {
      packageId: input.packageId,
      cargoTrackingNumber: input.cargoTrackingNumber,
      reason: input.reason,
      holdUntil: Date.now() + (input.holdMs ?? 20_000),
    });
    await writeState(next);
    return next;
  });
}

export async function recordPrintResult(input: {
  packageId: string;
  cargoTrackingNumber: string;
  outcome: "printed" | "needs_check" | "release";
  mode: "auto" | "manual";
  reason?: string;
}): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = applyPrintResult(await readState(), input);
    await writeState(next);
    return next;
  });
}

export async function setCargoReady(
  packageId: string,
  ready: boolean,
): Promise<ShippingLabelState> {
  return withLock(async () => {
    const next = setCargoReadyFlag(
      await readState(),
      packageId,
      ready,
      new Date().toISOString(),
    );
    await writeState(next);
    return next;
  });
}

export async function setDemoTick(tick: number): Promise<ShippingLabelState> {
  return withLock(async () => {
    const previous = await readState();
    const next = { ...previous, demoTick: tick };
    await writeState(next);
    return next;
  });
}
