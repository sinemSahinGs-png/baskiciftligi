"use client";

import { useEffect, useState } from "react";

import {
  loadAutoPrintStore,
  overlayClientPrintState,
  rememberPrinted,
  rememberSkipped,
  shouldAutoPrintPackage,
} from "@/components/admin/shipping-labels/auto-print-store";
import {
  b1Printer,
  b1TestPrintUnlocked,
  type B1PrintOutcome,
  type B1PrintPayload,
} from "@/components/admin/shipping-labels/b1-printer";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import type { ShippingLabelState, TrackedPackage } from "@/domain/shipping-labels/types";

export type B1OpPhase =
  | "idle"
  | "queued"
  | "preparing"
  | "sending"
  | "printed"
  | "needs_check"
  | "waiting";

export type B1RuntimeSnap = {
  connected: boolean;
  name: string | null;
  op: { packageId: string | null; phase: B1OpPhase; detail: string };
  lastPayload: B1PrintPayload | null;
  lastPrintedId: string | null;
  flashPrintedId: string | null;
  state: ShippingLabelState | null;
};

type Listener = (snap: B1RuntimeSnap) => void;

const listeners = new Set<Listener>();
const flashed = new Set<string>();
let started = false;
let drainBusy = false;
let pollTimer = 0;
let drainTimer = 0;
let wakeResumeTimer = 0;
let current: B1RuntimeSnap = {
  connected: false,
  name: null,
  op: { packageId: null, phase: "idle", detail: "Bekliyor." },
  lastPayload: null,
  lastPrintedId: null,
  flashPrintedId: null,
  state: null,
};

function tabId() {
  const key = "octo-label-tab";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return id;
}

function sessionAwake() {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

function emit(patch: Partial<B1RuntimeSnap>) {
  const state = patch.state ? overlayClientPrintState(patch.state) : current.state;
  current = { ...current, ...patch, ...(patch.state ? { state } : {}) };
  for (const listener of listeners) listener(current);
}

function autoOn() {
  // Match panel overlay: server auto when localStorage has no toggle yet.
  if (current.state) return Boolean(current.state.settings.autoPrintEnabled);
  return loadAutoPrintStore().enabled;
}

function productLineFor(pkg: TrackedPackage | undefined, fallback = "") {
  if (!pkg) return fallback;
  return pkg.labelSummary || summarizeLabelItems(pkg.items) || fallback;
}

function buyerNameFor(pkg: TrackedPackage | undefined) {
  return pkg?.buyerName?.trim() || "";
}

function buyerAddressFor(pkg: TrackedPackage | undefined) {
  return pkg?.buyerAddressLine?.trim() || "";
}

function resolveJobPackage(
  job: { packageId: string; cargoTrackingNumber: string },
  packages: TrackedPackage[] | undefined,
) {
  const list = packages ?? [];
  return (
    list.find((item) => item.packageId === job.packageId) ??
    list.find((item) => item.cargoTrackingNumber === job.cargoTrackingNumber)
  );
}

/** Prefer fields frozen on the job; fall back to live package list. */
function labelArgsForJob(
  job: {
    packageId: string;
    cargoTrackingNumber: string;
    buyerName?: string;
    buyerAddressLine?: string;
    productLine?: string;
  },
  packages: TrackedPackage[] | undefined,
) {
  const pkg = resolveJobPackage(job, packages);
  return {
    productLine: job.productLine?.trim() || productLineFor(pkg),
    buyerName: job.buyerName?.trim() || buyerNameFor(pkg),
    buyerAddress: job.buyerAddressLine?.trim() || buyerAddressFor(pkg),
  };
}

async function postJob(body: unknown) {
  const response = await fetch("/api/admin/shipping-labels/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as {
    state?: ShippingLabelState;
    job?: {
      packageId: string;
      cargoTrackingNumber: string;
      mode: "auto" | "manual";
      buyerName?: string;
      buyerAddressLine?: string;
      productLine?: string;
    } | null;
    error?: string;
    stale?: boolean;
  };
  if (!response.ok) throw new Error(json.error ?? "İşlem başarısız.");
  if (json.state) emit({ state: json.state });
  return json;
}

async function postJobSafe(body: unknown) {
  try {
    return await postJob(body);
  } catch {
    return null;
  }
}

async function applyB1Result(
  tracking: string,
  meta: { packageId: string; mode: "auto" | "manual" },
  result: B1PrintOutcome,
) {
  if (result.waitPrinter) {
    await postJobSafe({
      action: "result",
      packageId: meta.packageId,
      cargoTrackingNumber: tracking,
      outcome: "release",
      mode: meta.mode,
    });
    emit({
      op: {
        packageId: meta.packageId,
        phase: "waiting",
        detail: result.error ?? "B1 bağlı değil. B1’i bağla.",
      },
    });
    return;
  }
  if (result.confirmed) {
    rememberPrinted(meta.packageId, tracking);
    if (current.state) emit({ state: current.state });
    await postJobSafe({
      action: "result",
      packageId: meta.packageId,
      cargoTrackingNumber: tracking,
      outcome: "printed",
      mode: meta.mode,
    });
    const flash = flashed.has(meta.packageId) ? current.flashPrintedId : meta.packageId;
    flashed.add(meta.packageId);
    emit({
      lastPrintedId: meta.packageId,
      flashPrintedId: flash,
      op: {
        packageId: meta.packageId,
        phase: "printed",
        detail: `Paket ${meta.packageId} basıldı.`,
      },
    });
    window.setTimeout(() => {
      if (current.flashPrintedId === meta.packageId) {
        emit({ flashPrintedId: null });
      }
    }, 900);
    return;
  }
  rememberSkipped(meta.packageId, tracking);
  await postJobSafe({
    action: "result",
    packageId: meta.packageId,
    cargoTrackingNumber: tracking,
    outcome: "needs_check",
    mode: meta.mode,
    reason: result.error ?? "Yazıcı sonucu belirsiz. Otomatik tekrar yok.",
  });
  emit({
    op: {
      packageId: meta.packageId,
      phase: "needs_check",
      detail: result.error ?? "Kontrol gerekli",
    },
  });
}

export async function drainB1Queue() {
  if (drainBusy) return;
  if (!sessionAwake()) {
    emit({
      op: {
        packageId: current.op.packageId,
        phase: "waiting",
        detail: "Kapak kapalı / sekme gizli — yazdırma bekliyor.",
      },
    });
    return;
  }
  if (!b1Printer.isConnected()) {
    emit({
      op: {
        packageId: current.op.packageId,
        phase: "waiting",
        detail: "B1 uyku/kopuk — yeniden bağlanılıyor…",
      },
    });
    const name = await b1Printer.ensureConnected({ attempts: 6, gapMs: 500 });
    if (!name || !b1Printer.isConnected()) {
      emit({
        op: {
          packageId: current.op.packageId,
          phase: "waiting",
          detail: "B1 bağlı değil. Kablo/Bluetooth hazır olunca sipariş basılır.",
        },
      });
      return;
    }
  }
  if (!b1TestPrintUnlocked() && !autoOn()) {
    emit({
      op: {
        packageId: current.op.packageId,
        phase: "waiting",
        detail: "Fiziksel test etiketi doğrulanana kadar kuyruk bekliyor.",
      },
    });
    return;
  }
  drainBusy = true;
  try {
    while (true) {
      if (!b1Printer.isConnected()) {
        const name = await b1Printer.ensureConnected({ attempts: 4, gapMs: 400 });
        if (!name || !b1Printer.isConnected()) break;
      }
      const json = await postJob({ action: "claim", tabId: tabId() });
      if (json.stale) {
        emit({
          op: {
            packageId: current.op.packageId,
            phase: "waiting",
            detail: "Paket listesi güncel değil; kuyruktaki iş duruyor.",
          },
        });
        break;
      }
      const job = json.job;
      if (!job) break;
      if (job.mode === "auto" && !autoOn()) {
        await postJob({
          action: "result",
          packageId: job.packageId,
          cargoTrackingNumber: job.cargoTrackingNumber,
          outcome: "release",
          mode: "auto",
        });
        break;
      }
      // Same gate as ShippingLabelsPanel.drainQueue: test unlock OR auto-on.
      if (job.mode !== "auto" && !b1TestPrintUnlocked() && !autoOn()) {
        await postJob({
          action: "result",
          packageId: job.packageId,
          cargoTrackingNumber: job.cargoTrackingNumber,
          outcome: "release",
          mode: job.mode,
        });
        emit({
          op: {
            packageId: job.packageId,
            phase: "waiting",
            detail: "Toplu/manuel kuyruk için önce test etiketi bas.",
          },
        });
        break;
      }
      emit({
        op: {
          packageId: job.packageId,
          phase: "sending",
          detail: `Paket ${job.packageId} B1’e gönderiliyor.`,
        },
      });
      const label = labelArgsForJob(
        job,
        json.state?.packages ?? current.state?.packages,
      );
      const result = await b1Printer.printTracking(
        job.cargoTrackingNumber,
        label.productLine,
        label.buyerName,
        label.buyerAddress,
      );
      if (result.payload) emit({ lastPayload: result.payload });
      await applyB1Result(job.cargoTrackingNumber, job, result);
      if (result.waitPrinter || !result.confirmed) break;
    }
  } finally {
    drainBusy = false;
  }
}

async function pollLabels() {
  try {
    const response = await fetch("/api/admin/shipping-labels", { cache: "no-store" });
    const json = (await response.json()) as { state?: ShippingLabelState };
    if (json.state) emit({ state: json.state });
    const jobs = json.state?.jobs ?? [];
    const pending = jobs.some((job) => job.mode === "manual" || (job.mode === "auto" && autoOn()));
    const hasClientAuto =
      autoOn() &&
      (json.state?.packages ?? []).some((item) =>
        shouldAutoPrintPackage({
          orderNumber: item.orderNumber,
          packageId: item.packageId,
          tracking: item.cargoTrackingNumber,
          trendyolStatus: item.trendyolStatus,
        }),
      );
    if ((pending || hasClientAuto) && !json.state?.queuePaused) {
      if (!b1Printer.isConnected()) {
        await b1Printer.ensureConnected({ attempts: 5, gapMs: 450 });
      }
      if (b1Printer.isConnected()) {
        void drainB1Queue();
        void drainClientAutos();
      }
    }
  } catch {
    /* panel açık kalır; bir sonraki turda dener */
  }
}

async function drainClientAutos() {
  if (drainBusy || !autoOn() || !sessionAwake()) return;
  if (!b1Printer.isConnected()) {
    const name = await b1Printer.ensureConnected({ attempts: 5, gapMs: 450 });
    if (!name || !b1Printer.isConnected()) return;
  }
  drainBusy = true;
  try {
    while (autoOn()) {
      if (!b1Printer.isConnected()) {
        const name = await b1Printer.ensureConnected({ attempts: 4, gapMs: 400 });
        if (!name || !b1Printer.isConnected()) return;
      }
      const pkg = (current.state?.packages ?? []).find((item) =>
        shouldAutoPrintPackage({
          orderNumber: item.orderNumber,
          packageId: item.packageId,
          tracking: item.cargoTrackingNumber,
          trendyolStatus: item.trendyolStatus,
        }),
      );
      if (!pkg) return;
      emit({
        op: {
          packageId: pkg.packageId,
          phase: "sending",
          detail: `Paket ${pkg.packageId} B1’e gönderiliyor.`,
        },
      });
      const label = labelArgsForJob(
        {
          packageId: pkg.packageId,
          cargoTrackingNumber: pkg.cargoTrackingNumber,
          buyerName: pkg.buyerName,
          buyerAddressLine: pkg.buyerAddressLine,
          productLine: productLineFor(pkg),
        },
        current.state?.packages,
      );
      const result = await b1Printer.printTracking(
        pkg.cargoTrackingNumber,
        label.productLine,
        label.buyerName,
        label.buyerAddress,
      );
      if (result.payload) emit({ lastPayload: result.payload });
      await applyB1Result(pkg.cargoTrackingNumber, { packageId: pkg.packageId, mode: "auto" }, result);
      if (result.waitPrinter || !result.confirmed) return;
    }
  } catch {
    /* sonraki taramada yeniden dener */
  } finally {
    drainBusy = false;
  }
}

export function syncB1RuntimeState(state: ShippingLabelState) {
  emit({ state });
  if (autoOn()) {
    void (async () => {
      if (!b1Printer.isConnected()) {
        await b1Printer.ensureConnected({ attempts: 5, gapMs: 450 });
      }
      if (!b1Printer.isConnected()) return;
      void drainB1Queue();
      void drainClientAutos();
    })();
  }
}

async function resumeAfterLidWake() {
  // Never force-drop USB. Soft reconnect only if already down.
  if (b1Printer.isConnected()) {
    void drainB1Queue();
    void drainClientAutos();
    return;
  }
  emit({
    op: {
      packageId: current.op.packageId,
      phase: "waiting",
      detail: "B1 kablo bağlantısı yenileniyor…",
    },
  });
  const name = await b1Printer.recoverAfterWake({
    attempts: 12,
    gapMs: 300,
    force: false,
  });
  if (!name || !b1Printer.isConnected()) {
    emit({
      op: {
        packageId: current.op.packageId,
        phase: "waiting",
        detail: "B1 kablo bekleniyor — takılı kalınca otomatik bağlanır.",
      },
    });
    return;
  }
  emit({
    connected: true,
    name,
    op: {
      packageId: current.op.packageId,
      phase: "queued",
      detail: "B1 USB hazır — bekleyen etiketler basılıyor.",
    },
  });
  void drainB1Queue();
  void drainClientAutos();
}

function scheduleResumeAfterLidWake() {
  window.clearTimeout(wakeResumeTimer);
  wakeResumeTimer = window.setTimeout(() => {
    if (!sessionAwake()) return;
    void resumeAfterLidWake();
  }, 400);
}

export function ensureB1PrintRuntime() {
  if (typeof window === "undefined" || started) return;
  started = true;
  b1Printer.startLinkWatch();
  b1Printer.subscribe((connected, name) => {
    emit({ connected, name });
    if (connected && autoOn() && sessionAwake()) {
      void drainB1Queue();
      void drainClientAutos();
    }
  });
  void b1Printer.tryResume().then(() => {
    if (autoOn() && sessionAwake()) {
      void drainB1Queue();
      void drainClientAutos();
    }
  });
  void pollLabels();
  pollTimer = window.setInterval(() => {
    if (!sessionAwake()) return;
    void pollLabels();
  }, 5_000);
  drainTimer = window.setInterval(() => {
    if (!autoOn() || !sessionAwake()) return;
    void drainB1Queue();
    void drainClientAutos();
  }, 3_500);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    scheduleResumeAfterLidWake();
  });
  window.addEventListener("focus", () => {
    if (!sessionAwake()) return;
    scheduleResumeAfterLidWake();
  });
  void pollTimer;
  void drainTimer;
}

export function subscribeB1Runtime(listener: Listener) {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function getB1Runtime() {
  return current;
}

export function useB1PrintRuntime() {
  const [snap, setSnap] = useState(current);
  useEffect(() => {
    ensureB1PrintRuntime();
    const stop = subscribeB1Runtime(setSnap);
    return () => {
      stop();
    };
  }, []);
  return snap;
}
