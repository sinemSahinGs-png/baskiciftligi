"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cable, Check, Printer, Radio, RefreshCw } from "lucide-react";
import { motion } from "motion/react";

import {
  overlayClientPrintState,
  setAutoPrintEnabled,
} from "@/components/admin/shipping-labels/auto-print-store";
import { syncB1RuntimeState } from "@/components/admin/shipping-labels/b1-print-runtime";
import {
  B1_TEST_PRODUCT_LINE,
  B1_TEST_TRACKING,
  b1Printer,
  b1TestPrintUnlocked,
  markB1TestPrintOk,
  type B1PrintOutcome,
  type B1PrintPayload,
} from "@/components/admin/shipping-labels/b1-printer";
import { createCargoLabelCanvas } from "@/components/admin/shipping-labels/label-canvas";
import { callNiimBlue, type NiimBlueResult } from "@/components/admin/shipping-labels/niimblue-bridge";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import { DEMO_TRACKING_16 } from "@/domain/shipping-labels/demo-fixtures";
import {
  nextSequentialPackage,
  remainingPrintReady,
} from "@/domain/shipping-labels/print-selection";
import { emptyPrintTrace, type PrintTrace } from "@/domain/shipping-labels/print-trace";
import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";
import type {
  ShippingDataSource,
  ShippingLabelState,
  TrackedPackage,
} from "@/domain/shipping-labels/types";
import { cn } from "@/lib/utils";

type Snapshot = {
  state: ShippingLabelState;
  demo: boolean;
  durableQueue: boolean;
  source?: ShippingDataSource;
};

const TAB_CLOSED_MESSAGE = "NiimBlue sekmesini açın ve B1’i bağlayın";

function tabId(): string {
  const key = "octo-label-tab";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return id;
}

export function ShippingLabelsPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bridge, setBridge] = useState("B1 bağlı değil");
  const [extensionOn, setExtensionOn] = useState(false);
  const [tabOpen, setTabOpen] = useState<boolean | null>(null);
  const [printerConnected, setPrinterConnected] = useState(false);
  const [printerName, setPrinterName] = useState<string | null>(null);
  const [linkKind, setLinkKind] = useState<"bluetooth" | "usb" | null>(null);
  const [bulkUnlocked, setBulkUnlocked] = useState(false);
  const [lastApplied, setLastApplied] = useState<string | null>(null);
  const [printTrace, setPrintTrace] = useState<PrintTrace>(emptyPrintTrace());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<B1PrintPayload | null>(null);
  const autoLoop = useRef(false);
  const printerOnRef = useRef(false);
  const bulkUnlockedRef = useRef(false);
  const [op, setOp] = useState<{
    packageId: string | null;
    phase: "idle" | "queued" | "preparing" | "sending" | "printed" | "needs_check" | "waiting";
    detail: string;
  }>({ packageId: null, phase: "idle", detail: "Bekliyor." });
  const [manualTracking, setManualTracking] = useState("");
  const [manualNote, setManualNote] = useState<string | null>(null);
  const [manualPkg, setManualPkg] = useState<TrackedPackage | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [flashPrintedId, setFlashPrintedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/shipping-labels", { cache: "no-store" });
    const json = (await response.json()) as Snapshot & { error?: string };
    if (!response.ok && !json.state) {
      throw new Error(json.error ?? json.source?.error ?? "Siparişler alınamadı.");
    }
    const payload = json.state
      ? { ...json, state: overlayClientPrintState(json.state) }
      : json;
    setSnapshot(payload);
    if (payload.state) syncB1RuntimeState(payload.state);
    if (json.source?.error) {
      setError(json.source.error);
    } else if (json.source?.mode === "live" || json.source?.mode === "demo") {
      setError(null);
    }
    return json;
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Yüklenemedi.");
    });
    const timer = window.setInterval(() => {
      void load().catch(() => undefined);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const ping = () => {
      void callNiimBlue("extension-ping", "", 4000).then((result) => {
        const on = Boolean(result.ok || result.installed);
        setExtensionOn(on);
        setTabOpen(result.tabOpen ?? null);
        if (result.printTrace) setPrintTrace(result.printTrace);
      });
    };
    ping();
    const timer = window.setInterval(ping, 8000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unlocked = b1TestPrintUnlocked();
    setBulkUnlocked(unlocked);
    bulkUnlockedRef.current = unlocked;
    void b1Printer.tryResume();
    return b1Printer.subscribe((connected, name) => {
      printerOnRef.current = connected;
      setPrinterConnected(connected);
      setPrinterName(name);
      setLinkKind(b1Printer.linkKind());
      setBridge(
        connected
          ? `B1 ${b1Printer.linkKind() === "usb" ? "kablo" : "Bluetooth"}${name ? ` · ${name}` : ""}`
          : "B1 bağlı değil",
      );
    });
  }, []);

  const selected = useMemo(() => {
    const packages = snapshot?.state.packages ?? [];
    return packages.find((pkg) => pkg.packageId === selectedId) ?? packages[0] ?? null;
  }, [selectedId, snapshot]);

  const previewTracking = manualTracking.trim()
    ? manualTracking.trim()
    : selected && isValidCargoTrackingNumber(selected.cargoTrackingNumber)
      ? selected.cargoTrackingNumber
      : DEMO_TRACKING_16;
  const previewProductLine =
    manualPkg && manualPkg.cargoTrackingNumber === previewTracking
      ? manualPkg.labelSummary || summarizeLabelItems(manualPkg.items)
      : selected && selected.cargoTrackingNumber === previewTracking
        ? selected.labelSummary || summarizeLabelItems(selected.items)
        : "";

  useEffect(() => {
    const canvas = createCargoLabelCanvas(previewTracking, previewProductLine);
    setPreviewUrl(canvas.toDataURL("image/png"));
  }, [previewTracking, previewProductLine]);

  async function postLabels(body: unknown) {
    const response = await fetch("/api/admin/shipping-labels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as Snapshot & { error?: string };
    if (!response.ok) throw new Error(json.error ?? "İşlem başarısız.");
    const payload = json.state
      ? { ...json, state: overlayClientPrintState(json.state) }
      : json;
    setSnapshot(payload);
    if (payload.state) syncB1RuntimeState(payload.state);
    return payload;
  }

  async function postJob(body: unknown) {
    const response = await fetch("/api/admin/shipping-labels/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as {
      state?: ShippingLabelState;
      job?: { packageId: string; cargoTrackingNumber: string; mode: "auto" | "manual" } | null;
      error?: string;
      done?: boolean;
      packageId?: string | null;
      stale?: boolean;
      blockedReason?: string | null;
      match?: "none" | "one" | "many";
      packages?: TrackedPackage[];
      reprint?: boolean;
      needsCheck?: boolean;
    };
    if (!response.ok) throw new Error(json.error ?? "İşlem başarısız.");
    if (json.state) {
      const state = overlayClientPrintState(json.state);
      setSnapshot((prev) => (prev ? { ...prev, state } : prev));
    }
    return json;
  }

  function describeFailure(result: NiimBlueResult) {
    const step = result.failedStep ? `Kopan adım: ${result.failedStep}. ` : "";
    return `${step}${result.reason ?? "NiimBlue hazırlığı başarısız."}`;
  }

  async function applyBridgeResult(
    tracking: string,
    meta: { packageId: string; mode: "auto" | "manual" },
    result: NiimBlueResult,
    clickPrint: boolean,
  ) {
    if (result.printTrace) setPrintTrace(result.printTrace);
    const verified =
      result.applied === tracking &&
      (result.barcodeVerified === true || result.previewUpdated === true);
    const reason =
      result.failedStep === "tab" ? TAB_CLOSED_MESSAGE : describeFailure(result);
    if (!clickPrint) {
      if (verified) {
        setLastApplied(result.applied ?? tracking);
        setBridge(`Hazırlandı: NiimBlue İçerik ${result.applied}.`);
        return;
      }
      setError(reason);
      setBridge(reason);
      return;
    }
    if (result.timedOut || result.needsCheck || result.failedStep === "preview" || result.uncertain) {
      await postJob({
        action: "result",
        packageId: meta.packageId,
        cargoTrackingNumber: tracking,
        outcome: "needs_check",
        mode: meta.mode,
        reason: result.reason ?? "Yazıcı sonucu belirsiz. Otomatik tekrar yok.",
      });
      setError(result.reason ?? "Kontrol gerekli");
      setBridge(result.reason ?? "Kontrol gerekli");
      return;
    }
    if (!result.ok || !verified) {
      if (result.failedStep === "tab" || result.failedStep === "printer" || result.waitPrinter) {
        await postJob({
          action: "result",
          packageId: meta.packageId,
          cargoTrackingNumber: tracking,
          outcome: "release",
          mode: meta.mode,
        });
        setError(reason);
        setBridge(reason);
        return;
      }
      await postJob({
        action: "hold",
        packageId: meta.packageId,
        cargoTrackingNumber: tracking,
        reason,
        holdMs: 12_000,
      });
      setError(reason);
      setBridge(reason);
      return;
    }
    setLastApplied(result.applied ?? tracking);
    if (result.printerConfirmed) {
      await postJob({
        action: "result",
        packageId: meta.packageId,
        cargoTrackingNumber: tracking,
        outcome: "printed",
        mode: meta.mode,
      });
      setBridge("NiimBlue yazıcı teyidi alındı");
      return;
    }
    await postJob({
      action: "result",
      packageId: meta.packageId,
      cargoTrackingNumber: tracking,
      outcome: "needs_check",
      mode: meta.mode,
      reason: result.reason ?? "Yazdır tıklandı; yazıcı teyidi yok.",
    });
    setBridge(result.reason ?? "Yazdır tıklandı; sonuç belirsiz — kontrol gerekli");
  }

  async function applyB1Result(
    tracking: string,
    meta: { packageId: string; mode: "auto" | "manual" },
    result: B1PrintOutcome,
  ) {
    if (result.waitPrinter) {
      await postJob({
        action: "result",
        packageId: meta.packageId,
        cargoTrackingNumber: tracking,
        outcome: "release",
        mode: meta.mode,
      });
      setError(result.error ?? "B1 bağlı değil. B1’i bağla.");
      setBridge(result.error ?? "B1 bağlı değil. B1’i bağla.");
      return;
    }
    if (result.confirmed) {
      setLastApplied(tracking);
      await postJob({
        action: "result",
        packageId: meta.packageId,
        cargoTrackingNumber: tracking,
        outcome: "printed",
        mode: meta.mode,
      });
      setBridge("B1 yazdırdı");
      return;
    }
    await postJob({
      action: "result",
      packageId: meta.packageId,
      cargoTrackingNumber: tracking,
      outcome: "needs_check",
      mode: meta.mode,
      reason: result.error ?? "Yazıcı sonucu belirsiz. Otomatik tekrar yok.",
    });
    setError(result.error ?? "Kontrol gerekli");
    setBridge(result.error ?? "Kontrol gerekli");
  }

  const drainQueue = useCallback(async () => {
    if (autoLoop.current) return;
    autoLoop.current = true;
    try {
      if (!printerOnRef.current) {
        setOp((prev) => ({
          packageId: prev.packageId,
          phase: "waiting",
          detail: "B1 bağlı değil. B1’i bağla — işler bekliyor.",
        }));
        return;
      }
      if (!bulkUnlockedRef.current) {
        setOp((prev) => ({
          packageId: prev.packageId,
          phase: "waiting",
          detail: "Fiziksel test etiketi doğrulanana kadar kuyruk bekliyor.",
        }));
        return;
      }
      while (printerOnRef.current) {
        const json = await postJob({ action: "claim", tabId: tabId() });
        if (json.stale) {
          setOp((prev) => ({
            packageId: prev.packageId,
            phase: "waiting",
            detail: "Paket listesi güncel değil; kuyruktaki iş duruyor.",
          }));
          break;
        }
        const job = json.job;
        if (!job) break;
        if (job.mode === "auto" && !snapshot?.state.settings.autoPrintEnabled) {
          await postJob({
            action: "result",
            packageId: job.packageId,
            cargoTrackingNumber: job.cargoTrackingNumber,
            outcome: "release",
            mode: "auto",
          });
          break;
        }
        setOp({
          packageId: job.packageId,
          phase: "sending",
          detail: `Paket ${job.packageId} B1’e gönderiliyor.`,
        });
        const result = await b1Printer.printTracking(job.cargoTrackingNumber);
        if (result.payload) setLastPayload(result.payload);
        await applyB1Result(job.cargoTrackingNumber, job, result);
        if (result.waitPrinter) {
          setOp({
            packageId: job.packageId,
            phase: "waiting",
            detail: result.error ?? "B1 bağlı değil. B1’i bağla.",
          });
          break;
        }
        if (!result.confirmed) {
          setOp({
            packageId: job.packageId,
            phase: "needs_check",
            detail: result.error ?? "Yazıcı sonucu belirsiz. Otomatik tekrar yok.",
          });
          break;
        }
        setOp({
          packageId: job.packageId,
          phase: "printed",
          detail: `Paket ${job.packageId} basıldı.`,
        });
      }
    } finally {
      autoLoop.current = false;
    }
  }, [snapshot?.state.settings.autoPrintEnabled]);

  useEffect(() => {
    /* Acil durdurma: otomatik kuyruk boşaltma kapalı. Yalnız düğmeyle bas. */
  }, []);

  async function prepareSelected(pkg: TrackedPackage) {
    setError(null);
    try {
      const result = await callNiimBlue("prepare", pkg.cargoTrackingNumber);
      await applyBridgeResult(
        pkg.cargoTrackingNumber,
        { packageId: pkg.packageId, mode: "manual" },
        result,
        false,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "NiimBlue’ya gönderilemedi.");
    }
  }

  const packages = snapshot?.state.packages ?? [];
  const remaining = remainingPrintReady(packages);
  const nextSequential = nextSequentialPackage(
    packages,
    snapshot?.state.sequentialNextId ?? null,
  );
  const checkPackage =
    packages.find(
      (pkg) =>
        pkg.printStatus === "needs_check" &&
        (snapshot?.state.sequentialNextId === pkg.packageId ||
          nextSequential?.packageId === pkg.packageId),
    ) ?? packages.find((pkg) => pkg.printStatus === "needs_check") ?? null;
  const activePkg =
    packages.find((pkg) => pkg.packageId === op.packageId) ??
    checkPackage ??
    nextSequential ??
    selected;

  async function resolveCheck(resolution: "printed" | "retry") {
    if (!checkPackage) return;
    if (resolution === "retry") {
      const ok = window.confirm(
        `Paket ${checkPackage.packageId} için etiket çıkmadı. Yalnız bu iş yeniden kuyruğa alınsın mı?`,
      );
      if (!ok) return;
    }
    setError(null);
    try {
      await postJob({
        action: "resolveCheck",
        packageId: checkPackage.packageId,
        resolution,
      });
      if (resolution === "retry") await drainQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kontrol kaydedilemedi.");
    }
  }

  async function enqueueBatch(limit?: number) {
    if (!bulkUnlocked) {
      setError("Önce B1 test etiketini basıp fiziksel çıktıyı doğrulayın.");
      return;
    }
    const count =
      typeof limit === "number" ? Math.min(limit, remaining.length) : remaining.length;
    if (count <= 0) {
      setError("Baskıya uygun paket yok.");
      return;
    }
    if (
      typeof limit !== "number" &&
      !window.confirm(
        `${count} etiket basılacak. Tüm İşleme Alınanlar listesi kuyruğa alınsın mı?`,
      )
    ) {
      return;
    }
    try {
      await postJob({ action: "batch", limit });
      await drainQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kuyruk eklenemedi.");
    }
  }

  async function enqueueSequential() {
    if (!bulkUnlocked) {
      setError("Önce B1 test etiketini basıp fiziksel çıktıyı doğrulayın.");
      return;
    }
    const targetId = nextSequential?.packageId ?? null;
    setError(null);
    setOp({
      packageId: targetId,
      phase: "queued",
      detail: targetId ? `Paket ${targetId} kuyruğa alınıyor.` : "Sırada paket yok.",
    });
    try {
      const json = await postJob({ action: "sequential" });
      if (json.blockedReason) {
        setError(json.blockedReason);
        setBridge(json.blockedReason);
        return;
      }
      if (json.done) {
        setOp({ packageId: null, phase: "idle", detail: "Sıra bitti." });
        setBridge("Sıra bitti.");
        return;
      }
      setOp({
        packageId: json.packageId ?? targetId,
        phase: "queued",
        detail: `Paket ${json.packageId ?? targetId} kuyrukta.`,
      });
      await drainQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sıradaki paket kuyruğa alınamadı.");
    }
  }

  async function queueOne(pkg: TrackedPackage) {
    if (!bulkUnlocked) {
      setError("Önce B1 test etiketini basıp fiziksel çıktıyı doğrulayın.");
      return;
    }
    if (pkg.printStatus === "printed" || pkg.printStatus === "needs_check") {
      const ok = window.confirm(
        `Paket ${pkg.packageId} daha önce basıldı veya kontrol bekliyor. Tekrar basılsın mı?`,
      );
      if (!ok) return;
    }
    try {
      await postJob({
        action: "manual",
        packageId: pkg.packageId,
        confirmReprint: pkg.printStatus === "printed" || pkg.printStatus === "needs_check",
      });
      await drainQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kuyruk eklenemedi.");
    }
  }

  const sequentialDisabledReason = checkPackage
    ? `Önce paket ${checkPackage.packageId} için Etiket çıktı veya Etiket çıkmadı seçin.`
    : snapshot?.state.sequentialDone
      ? "Sıra bitti."
      : !nextSequential
        ? "Sırada baskıya uygun paket yok."
        : null;
  const batchDisabledReason = !bulkUnlocked
    ? "Toplu baskı, B1 test etiketi doğrulanana kadar kapalı."
    : remaining.length === 0
      ? "Kuyruğa eklenecek yeni paket yok."
      : null;
  const sequentialBlockedReason = !bulkUnlocked
    ? "Önce B1 test etiketini basıp fiziksel çıktıyı doğrulayın."
    : sequentialDisabledReason;

  function productLineFor(pkg: TrackedPackage | null) {
    if (!pkg) return "";
    return pkg.labelSummary || summarizeLabelItems(pkg.items);
  }

  async function resolveManualPackage(tracking: string): Promise<TrackedPackage | null> {
    const local = (snapshot?.state.packages ?? []).filter(
      (pkg) => pkg.cargoTrackingNumber === tracking,
    );
    if (local.length === 1) return local[0] ?? null;
    try {
      const json = await postJob({ action: "lookup", cargoTrackingNumber: tracking });
      if (json.match === "one" && json.packages?.[0]) return json.packages[0];
    } catch {
      /* yoksa yine de bas */
    }
    return null;
  }

  async function printTypedTracking(raw: string) {
    const tracking = raw.trim();
    if (!tracking) return;
    if (!b1Printer.isConnected()) {
      setError("Önce B1’i bağla.");
      return;
    }
    setManualBusy(true);
    setError(null);
    setManualNote(null);
    const pkg = await resolveManualPackage(tracking);
    setManualPkg(pkg);
    if (pkg) setSelectedId(pkg.packageId);
    setOp({
      packageId: pkg?.packageId ?? null,
      phase: "sending",
      detail: `${tracking} B1’e gönderiliyor.`,
    });
    try {
      const result = await b1Printer.printTracking(tracking, productLineFor(pkg));
      if (result.payload) setLastPayload(result.payload);
      if (result.waitPrinter) {
        setOp({
          packageId: pkg?.packageId ?? null,
          phase: "waiting",
          detail: result.error ?? "B1 bağlı değil.",
        });
        setError(result.error ?? "B1 bağlı değil. B1’i bağla.");
        return;
      }
      if (!result.confirmed) {
        setOp({
          packageId: pkg?.packageId ?? null,
          phase: "needs_check",
          detail: result.error ?? "Kontrol gerekli",
        });
        setError(result.error ?? "Kontrol gerekli");
        return;
      }
      setLastApplied(tracking);
      setOp({
        packageId: pkg?.packageId ?? null,
        phase: "printed",
        detail: pkg ? `Barkod basıldı · ${pkg.packageId}` : `Barkod basıldı · ${tracking}`,
      });
      if (pkg) {
        await postJob({
          action: "result",
          packageId: pkg.packageId,
          cargoTrackingNumber: tracking,
          outcome: "printed",
          mode: "manual",
        });
        setFlashPrintedId(pkg.packageId);
        window.setTimeout(() => {
          setFlashPrintedId((current) => (current === pkg.packageId ? null : current));
        }, 900);
        setManualNote("Barkod basıldı");
      }
      setManualTracking("");
    } finally {
      setManualBusy(false);
    }
  }

  async function connectB1() {
    setError(null);
    try {
      const name = await b1Printer.connectFromClick();
      setLinkKind("bluetooth");
      setBridge(`B1 Bluetooth${name ? ` · ${name}` : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "B1 bağlanamadı.");
    }
  }

  async function connectB1Usb() {
    setError(null);
    try {
      const name = await b1Printer.connectUsbFromClick();
      setLinkKind("usb");
      setBridge(`B1 kablo${name ? ` · ${name}` : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "USB bağlanamadı.");
    }
  }

  async function printTestLabel() {
    setError(null);
    if (!b1Printer.isConnected()) {
      setError("Önce B1’i bağla.");
      return;
    }
    setOp({
      packageId: null,
      phase: "sending",
      detail: `Test etiketi ${B1_TEST_TRACKING} basılıyor.`,
    });
    const result = await b1Printer.printTracking(B1_TEST_TRACKING, B1_TEST_PRODUCT_LINE);
    if (result.payload) setLastPayload(result.payload);
    if (result.waitPrinter) {
      setOp({ packageId: null, phase: "waiting", detail: result.error ?? "B1 bağlı değil." });
      setError(result.error ?? "B1 bağlı değil. B1’i bağla.");
      return;
    }
    if (result.confirmed) {
      markB1TestPrintOk();
      bulkUnlockedRef.current = true;
      setBulkUnlocked(true);
      setLastApplied(B1_TEST_TRACKING);
      setOp({
        packageId: null,
        phase: "printed",
        detail: `Test etiketi ${B1_TEST_TRACKING} · ${result.payload?.jobs ?? 1} iş · ${result.payload?.copies ?? 1} kopya.`,
      });
      setBridge(
        `Test etiketi basıldı · ${B1_TEST_TRACKING} · ${result.payload?.jobs ?? 1} iş · ${result.payload?.copies ?? 1} kopya`,
      );
      return;
    }
    setOp({
      packageId: null,
      phase: "needs_check",
      detail: result.error ?? "Test baskısı belirsiz.",
    });
    setError(result.error ?? "Kontrol gerekli — test etiketi sonucu belirsiz.");
  }

  const printingActive = op.phase === "sending" || op.phase === "preparing";
  const printedCount = packages.filter((pkg) => pkg.printStatus === "printed").length;
  const waitingCount = packages.filter(
    (pkg) => pkg.printStatus === "unprinted" || pkg.printStatus === "queued",
  ).length;
  const checkCount = packages.filter((pkg) => pkg.printStatus === "needs_check").length;
  const linkLabel =
    linkKind === "usb" ? "Kablo" : linkKind === "bluetooth" ? "Bluetooth" : "Kapalı";

  return (
    <div className="barkod-desk prep-board">
      <div className="prep-toolbar">
        <section className="prep-hero barkod-hero">
          <div>
            <p className="prep-kicker">Barkod</p>
            <p className="prep-hero-title font-heading">B1 {linkLabel}</p>
          </div>
          <p className="prep-countdown">
            {linkKind === "usb" ? <Cable className="size-4" /> : <Radio className="size-4" />}
            <span>{printerConnected ? printerName || "Bağlı" : "Bağlı değil"}</span>
          </p>
        </section>
        <div className="prep-stats">
          <div className={cn("prep-stat", waitingCount > 0 && "acil")}>
            <span>Bekleyen</span>
            <strong className="tabular-nums">{waitingCount}</strong>
          </div>
          <div className={cn("prep-stat", printedCount > 0 && "kargo-hazir")}>
            <span>Basıldı</span>
            <strong className="tabular-nums">{printedCount}</strong>
          </div>
          <div className={cn("prep-stat", checkCount > 0 && "hazirlanacak")}>
            <span>Kontrol</span>
            <strong className="tabular-nums">{checkCount}</strong>
          </div>
        </div>
      </div>

      <section className="barkod-hero">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="admin-btn admin-btn-primary" onClick={() => void connectB1()}>
            <Radio className="size-3.5" />
            Bluetooth
          </button>
          <button type="button" className="admin-btn admin-btn-ghost" onClick={() => void connectB1Usb()}>
            <Cable className="size-3.5" />
            Kablo
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            disabled={!printerConnected}
            onClick={() => void printTestLabel()}
          >
            Test
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            onClick={() => {
              void load().catch((err: unknown) =>
                setError(err instanceof Error ? err.message : "Yenilenemedi."),
              );
            }}
          >
            <RefreshCw className="size-3.5" />
          </button>
          <label className="inline-flex min-h-8 items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={Boolean(snapshot?.state.settings.autoPrintEnabled)}
              onChange={(event) => {
                const enabled = event.target.checked;
                const picking = (snapshot?.state.packages ?? [])
                  .filter((pkg) => pkg.trendyolStatus === "Picking")
                  .map((pkg) => pkg.orderNumber);
                const local = setAutoPrintEnabled(enabled, picking);
                if (snapshot?.state) {
                  const state = overlayClientPrintState({
                    ...snapshot.state,
                    settings: {
                      ...snapshot.state.settings,
                      autoPrintEnabled: local.enabled,
                    },
                  });
                  setSnapshot({ ...snapshot, state });
                  syncB1RuntimeState(state);
                }
                void postLabels({
                  action: "autoPrint",
                  autoPrintEnabled: enabled,
                }).catch((err: unknown) =>
                  setError(err instanceof Error ? err.message : "Ayar kaydedilemedi."),
                );
              }}
            />
            Otomatik
          </label>
          {snapshot?.state.settings.autoPrintEnabled && !printerConnected ? (
            <span className="text-xs font-semibold text-[var(--arcade-red,#e11d48)]">
              Yazıcı bağlı değil — yeni barkod basılmaz
            </span>
          ) : null}
        </div>
        <form
          className="barkod-manual"
          onSubmit={(event) => {
            event.preventDefault();
            void printTypedTracking(manualTracking);
          }}
        >
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Takip numarası"
            value={manualTracking}
            onChange={(event) => {
              setManualTracking(event.target.value);
              setManualNote(null);
            }}
          />
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={manualBusy || !printerConnected || !manualTracking.trim()}
          >
            Yazdır
          </button>
        </form>
        {manualNote ? (
          <p className="prep-print-badge">{manualNote}</p>
        ) : null}
      </section>

      <section className="admin-job-band">
        <p className="prep-kicker">Aktif iş</p>
        <p className="prep-title tabular-nums">
          {activePkg?.labelSummary ||
            (activePkg ? summarizeLabelItems(activePkg.items) : "—")}
        </p>
        <p className="prep-sub tabular-nums">
          {activePkg?.cargoTrackingNumber ?? "—"}
        </p>
        {printingActive ? (
          <div className="barkod-progress mt-2" aria-hidden>
            <span />
          </div>
        ) : (
          <p className="mt-1 text-xs text-[var(--arcade-muted)]">
            {activePkg?.cargoTrackingNumber ? op.detail : "Bekliyor."}
          </p>
        )}
      </section>

      {error ? <p className="admin-status admin-status-err">{error}</p> : null}

      {checkPackage ? (
        <div className="admin-status admin-status-err">
          <p className="font-bold">Kontrol gerekli</p>
          <p className="tabular-nums text-xs">{checkPackage.cargoTrackingNumber}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="admin-btn admin-btn-primary" onClick={() => void resolveCheck("printed")}>
              Çıktı
            </button>
            <button type="button" className="admin-btn admin-btn-ghost" onClick={() => void resolveCheck("retry")}>
              Çıkmadı
            </button>
          </div>
        </div>
      ) : null}

      <div className="prep-list">
        {packages.length === 0 ? (
          <p className="arcade-empty">İşleme Alınanlar’da paket yok.</p>
        ) : (
          packages.map((pkg) => (
            <BarkodRow
              key={pkg.packageId}
              pkg={pkg}
              active={selected?.packageId === pkg.packageId}
              flash={flashPrintedId === pkg.packageId}
              busy={printingActive && op.packageId === pkg.packageId}
              onSelect={() => setSelectedId(pkg.packageId)}
              onPrint={() => void printTypedTracking(pkg.cargoTrackingNumber)}
            />
          ))
        )}
      </div>

      <details className="arcade-sync">
        <summary>Toplu ve önizleme</summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={Boolean(sequentialBlockedReason)}
              onClick={() => void enqueueSequential()}
            >
              Sıradaki
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-ghost"
              disabled={Boolean(batchDisabledReason)}
              onClick={() => void enqueueBatch(5)}
            >
              Son 5
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-ghost"
              disabled={Boolean(batchDisabledReason)}
              onClick={() => void enqueueBatch()}
            >
              Tümü ({remaining.length})
            </button>
          </div>
          {snapshot?.state.queuePaused ? (
            <button
              type="button"
              className="admin-btn admin-btn-ghost"
              onClick={() => {
                void postJob({ action: "resumeQueue" }).then((json) => {
                  if (json.blockedReason) setError(json.blockedReason);
                  else void drainQueue();
                });
              }}
            >
              Kuyruğu sürdür
            </button>
          ) : null}
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={lastPayload?.png ?? previewUrl}
              alt=""
              className="rounded-sm border border-[rgb(36_32_61_/_0.12)] bg-white"
              style={{ width: "50mm", height: "30mm", imageRendering: "pixelated" }}
            />
          ) : null}
        </div>
      </details>
    </div>
  );
}

function BarkodRow({
  pkg,
  active,
  flash,
  busy,
  onSelect,
  onPrint,
}: {
  pkg: TrackedPackage;
  active: boolean;
  flash: boolean;
  busy: boolean;
  onSelect: () => void;
  onPrint: () => void;
}) {
  const printReady = isValidCargoTrackingNumber(pkg.cargoTrackingNumber);
  const title = pkg.labelSummary || summarizeLabelItems(pkg.items) || "Ürün";
  const printed = pkg.printStatus === "printed";
  const check = pkg.printStatus === "needs_check";
  return (
    <motion.article
      layout={false}
      className={cn(
        "prep-card",
        check && "tone-amber",
        printed && "is-ready",
        flash && "prep-flash print-flash",
        active && !printed && "is-active",
      )}
      onClick={onSelect}
    >
      <div className="prep-card-rail" aria-hidden />
      <div className="prep-card-body">
        <div className="prep-mid min-w-0">
          <p className="prep-title">{title}</p>
          <p className="prep-sub tabular-nums">{pkg.cargoTrackingNumber || "Takip yok"}</p>
          <div className="prep-badges">
            {printed ? (
              <span className="prep-print-badge">
                <Printer className="size-3" />
                Barkod basıldı
              </span>
            ) : null}
            {check ? <span className="prep-ready-badge">Kontrol</span> : null}
            {busy ? <span className="prep-ready-badge">Basılıyor</span> : null}
          </div>
        </div>
        <div className="prep-due">
          {printed ? (
            <span className="prep-print-badge">
              <Check className="size-3.5" />
              Tamam
            </span>
          ) : (
            <button
              type="button"
              className="admin-btn admin-btn-primary prep-ready-btn"
              disabled={!printReady || pkg.printStatus === "cancelled" || busy}
              onClick={(event) => {
                event.stopPropagation();
                onPrint();
              }}
            >
              Yazdır
            </button>
          )}
        </div>
      </div>
    </motion.article>
  );
}
