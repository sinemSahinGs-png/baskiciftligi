"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Barcode,
  Bluetooth,
  Cable,
  Check,
  Filter,
  Hourglass,
  Printer,
  RefreshCw,
  Search,
  ShoppingCart,
} from "lucide-react";

import {
  overlayClientPrintState,
  rememberPrinted,
  setAutoPrintEnabled,
} from "@/components/admin/shipping-labels/auto-print-store";
import { syncB1RuntimeState } from "@/components/admin/shipping-labels/b1-print-runtime";
import {
  B1_TEST_BUYER_ADDRESS,
  B1_TEST_BUYER_NAME,
  B1_TEST_PRODUCT_LINE,
  B1_TEST_TRACKING,
  b1Printer,
  b1TestPrintUnlocked,
  markB1TestPrintOk,
  type B1PrintOutcome,
} from "@/components/admin/shipping-labels/b1-printer";
import { createTrackingBarcodeDataUrl } from "@/components/admin/shipping-labels/label-canvas";
import { callNiimBlue, type NiimBlueResult } from "@/components/admin/shipping-labels/niimblue-bridge";
import { hardAdminError } from "@/lib/admin/hard-admin-error";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import {
  nextSequentialPackage,
  remainingPrintReady,
} from "@/domain/shipping-labels/print-selection";
import { emptyPrintTrace, type PrintTrace } from "@/domain/shipping-labels/print-trace";
import { autoPrintRunBlocker } from "@/domain/shipping-labels/auto-print-blocker";
import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";
import {
  printStatusLabel,
  type ShippingDataSource,
  type ShippingLabelState,
  type TrackedPackage,
} from "@/domain/shipping-labels/types";
import { SafeThumb } from "@/components/admin/trendyol-lobby/safe-thumb";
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
  const autoLoop = useRef(false);
  const printerOnRef = useRef(false);
  const bulkUnlockedRef = useRef(false);
  const pausedRef = useRef(false);
  const autoOnRef = useRef(false);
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
  const [query, setQuery] = useState("");
  const [mobileStation, setMobileStation] = useState(false);
  const [secureOk, setSecureOk] = useState(true);

  useEffect(() => {
    const syncViewport = () => {
      const narrow = window.matchMedia("(max-width: 720px)").matches;
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      setMobileStation(narrow || coarse);
      setSecureOk(window.isSecureContext);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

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
      setError(hardAdminError(json.source.error));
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
      job?: {
        packageId: string;
        cargoTrackingNumber: string;
        mode: "auto" | "manual";
        buyerName?: string;
        buyerAddressLine?: string;
        productLine?: string;
      } | null;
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
          detail: "B1 uyku/kopuk — yeniden bağlanılıyor…",
        }));
        const name = await b1Printer.ensureConnected({ attempts: 6, gapMs: 500 });
        printerOnRef.current = Boolean(name && b1Printer.isConnected());
        if (!printerOnRef.current) {
          setOp((prev) => ({
            packageId: prev.packageId,
            phase: "waiting",
            detail: "Yazıcı bağlantısı bekleniyor",
          }));
          return;
        }
      }
      if (pausedRef.current) {
        setOp((prev) => ({
          packageId: prev.packageId,
          phase: "waiting",
          detail: "Kuyruk duraklatıldı",
        }));
        return;
      }
      if (!bulkUnlockedRef.current && !autoOnRef.current) {
        setOp((prev) => ({
          packageId: prev.packageId,
          phase: "waiting",
          detail: "Fiziksel test etiketi doğrulanana kadar kuyruk bekliyor.",
        }));
        return;
      }
      while (true) {
        if (!printerOnRef.current || !b1Printer.isConnected()) {
          const name = await b1Printer.ensureConnected({ attempts: 4, gapMs: 400 });
          printerOnRef.current = Boolean(name && b1Printer.isConnected());
          if (!printerOnRef.current) break;
        }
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
        // Prefer claim response packages + job snapshot — React snapshot can lag new orders.
        const packages = json.state?.packages ?? snapshot?.state.packages ?? [];
        const jobPkg =
          packages.find((item) => item.packageId === job.packageId) ??
          packages.find((item) => item.cargoTrackingNumber === job.cargoTrackingNumber) ??
          null;
        const result = await b1Printer.printTracking(
          job.cargoTrackingNumber,
          job.productLine?.trim() || productLineFor(jobPkg),
          job.buyerName?.trim() || jobPkg?.buyerName?.trim() || "",
          job.buyerAddressLine?.trim() || jobPkg?.buyerAddressLine?.trim() || "",
        );
        await applyB1Result(job.cargoTrackingNumber, job, result);
        if (result.waitPrinter) {
          setOp({
            packageId: job.packageId,
            phase: "waiting",
            detail: result.error ?? "B1 bağlı değil — yeniden denenecek.",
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
    pausedRef.current = Boolean(snapshot?.state.queuePaused);
    autoOnRef.current = Boolean(snapshot?.state.settings.autoPrintEnabled);
  }, [snapshot?.state.queuePaused, snapshot?.state.settings.autoPrintEnabled]);

  useEffect(() => {
    if (!snapshot?.state.settings.autoPrintEnabled) return;
    if (snapshot.state.queuePaused) return;
    // Soft client lock should not freeze the queue forever when no package is in needs_check.
    const hasPackageCheck = snapshot.state.packages.some(
      (pkg) => pkg.printStatus === "needs_check",
    );
    if (op.phase === "needs_check" && hasPackageCheck) return;
    if (op.phase === "needs_check" && !hasPackageCheck) {
      setOp((prev) =>
        prev.phase === "needs_check"
          ? { packageId: null, phase: "idle", detail: "Kontrol kiliti açıldı." }
          : prev,
      );
      return;
    }
    void drainQueue();
  }, [
    snapshot?.state.settings.autoPrintEnabled,
    snapshot?.state.queuePaused,
    snapshot?.state.jobs.length,
    snapshot?.state.packages,
    printerConnected,
    drainQueue,
    op.phase,
  ]);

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
  const visiblePackages = packages.filter((pkg) => {
    const hay = `${pkg.labelSummary} ${summarizeLabelItems(pkg.items)} ${pkg.orderNumber} ${pkg.packageId} ${pkg.cargoTrackingNumber} ${pkg.buyerName}`.toLocaleLowerCase("tr-TR");
    return hay.includes(query.trim().toLocaleLowerCase("tr-TR"));
  });
  const queueRail = [
    ...packages.filter((pkg) => pkg.printStatus === "queued" || pkg.printStatus === "printing"),
    ...packages.filter((pkg) => pkg.printStatus === "needs_check"),
  ];
  const resends = packages.filter((pkg) => pkg.printStatus === "printed");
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

  async function clearClientCheckLock(detail = "Kontrol kapatıldı. Devam.") {
    setError(null);
    setOp({ packageId: null, phase: "idle", detail });
  }

  async function resolveCheck(resolution: "printed" | "retry") {
    // Client-only lock (print sonucundan kalan op) — paket yoksa da açılsın.
    if (!checkPackage) {
      await clearClientCheckLock(
        resolution === "printed" ? "Kontrol kapatıldı · basıldı sayıldı." : "Kontrol kapatıldı.",
      );
      return;
    }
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
      if (resolution === "printed") {
        rememberPrinted(checkPackage.packageId, checkPackage.cargoTrackingNumber);
      }
      setOp({
        packageId: checkPackage.packageId,
        phase: resolution === "printed" ? "printed" : "queued",
        detail:
          resolution === "printed"
            ? `Kontrol OK · ${checkPackage.cargoTrackingNumber || checkPackage.packageId}`
            : `Yeniden kuyrukta · ${checkPackage.cargoTrackingNumber || checkPackage.packageId}`,
      });
      await postJob({ action: "resumeQueue" }).catch(() => undefined);
      if (resolution === "retry") await drainQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kontrol kaydedilemedi.");
    }
  }

  async function resolveAllChecksAsPrinted() {
    const stuck = packages.filter((pkg) => pkg.printStatus === "needs_check");
    if (stuck.length === 0) {
      await clearClientCheckLock();
      return;
    }
    if (
      !window.confirm(
        `${stuck.length} kontrol bekleyen paket basıldı sayılacak. Devam?`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      for (const pkg of stuck) {
        await postJob({
          action: "resolveCheck",
          packageId: pkg.packageId,
          resolution: "printed",
        });
        rememberPrinted(pkg.packageId, pkg.cargoTrackingNumber);
      }
      await postJob({ action: "resumeQueue" }).catch(() => undefined);
      setOp({
        packageId: null,
        phase: "idle",
        detail: `${stuck.length} kontrol temizlendi.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kontroller temizlenemedi.");
    }
  }

  function applyAutoPrint(enabled: boolean) {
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
  }

  async function markPrintedArmAuto() {
    const open = packages.filter(
      (pkg) =>
        (pkg.printStatus === "unprinted" ||
          pkg.printStatus === "queued" ||
          pkg.printStatus === "printing" ||
          pkg.printStatus === "needs_check") &&
        isValidCargoTrackingNumber(pkg.cargoTrackingNumber),
    );
    if (
      !window.confirm(
        open.length > 0
          ? `${open.length} açık paket basıldı sayılacak; otomatik basım açılacak. Bundan sonrakiler B1 bağlıyken basılır. Devam?`
          : "Açık paket yok. Otomatik basım yine de açılsın mı? (Yeni siparişler basılır.)",
      )
    ) {
      return;
    }
    setError(null);
    try {
      for (const pkg of open) {
        rememberPrinted(pkg.packageId, pkg.cargoTrackingNumber);
      }
      const picking = packages
        .filter((pkg) => pkg.trendyolStatus === "Picking")
        .map((pkg) => pkg.orderNumber);
      setAutoPrintEnabled(true, picking);
      const data = (await postLabels({
        action: "markPrintedArmAuto",
      })) as Snapshot;
      if (data?.state) {
        const state = overlayClientPrintState(data.state);
        setSnapshot({ ...data, state });
        syncB1RuntimeState(state);
      }
      setOp({
        packageId: null,
        phase: "printed",
        detail:
          open.length > 0
            ? `${open.length} paket basıldı sayıldı · otomatik açık`
            : "Otomatik basım açık · yeni siparişler basılacak",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Basıldı sayılamadı.");
    }
  }

  async function printUnprintedThenAuto() {
    if (!printerConnected) {
      setError("Yazıcı bağlı değil. Önce Bluetooth veya Kablo ile B1’i bağlayın.");
      return;
    }
    const count = remaining.length;
    if (
      !window.confirm(
        count > 0
          ? `${count} yazdırılmamış etiket kuyruğa alınacak. Basılanlar işaretlenecek, sonraki siparişler otomatik yazdırılacak.`
          : "Yazdırılmamış etiket yok. Bundan sonra gelen siparişler otomatik yazdırılsın mı?",
      )
    ) {
      return;
    }
    setError(null);
    markB1TestPrintOk();
    setBulkUnlocked(true);
    bulkUnlockedRef.current = true;
    try {
      if (count > 0) {
        await postJob({ action: "batch" });
        await drainQueue();
      }
      applyAutoPrint(true);
      setBridge(
        count > 0
          ? `${count} etiket kuyruğa alındı. Otomatik yazdırma açık.`
          : "Otomatik yazdırma açık.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Toplu yazdırma başlatılamadı.");
    }
  }

  async function queueUnprinted() {
    const count = remaining.length;
    if (count <= 0) {
      setError("Basılmamış paket yok.");
      return;
    }
    if (
      !window.confirm(
        `${count} basılmamış etiket kuyruğa alınacak. Yazıcı bağlıysa basılır; değilse bağlanınca basılır.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await postJob({ action: "batch" });
      if (printerConnected) {
        markB1TestPrintOk();
        setBulkUnlocked(true);
        bulkUnlockedRef.current = true;
        await drainQueue();
        setBridge(`${count} etiket kuyruğa alındı ve yazıcıya gönderiliyor.`);
      } else {
        setBridge(`${count} etiket kuyrukta. B1 bağlanınca basılacak.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kuyruk oluşturulamadı.");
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
      try {
        await b1Printer.connectUsbSilent();
      } catch {
        /* silent reclaim only */
      }
    }
    if (!b1Printer.isConnected()) {
      setError("Önce Kablo veya Bluetooth ile B1’i bağla.");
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
      const result = await b1Printer.printTracking(
        tracking,
        productLineFor(pkg),
        pkg?.buyerName?.trim() || "",
        pkg?.buyerAddressLine?.trim() || "",
      );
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
    const result = await b1Printer.printTracking(
      B1_TEST_TRACKING,
      B1_TEST_PRODUCT_LINE,
      B1_TEST_BUYER_NAME,
      B1_TEST_BUYER_ADDRESS,
    );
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
  const queuedCount = packages.filter(
    (pkg) => pkg.printStatus === "queued" || pkg.printStatus === "printing",
  ).length;
  const runBlocker = autoPrintRunBlocker({
    autoPrintEnabled: Boolean(snapshot?.state.settings.autoPrintEnabled),
    printerConnected,
    testUnlocked: bulkUnlocked,
    queuePaused: Boolean(snapshot?.state.queuePaused),
    needsCheck: Boolean(checkPackage),
    queuedCount,
  });
  const autoOn = Boolean(snapshot?.state.settings.autoPrintEnabled);
  const b1Label = printerConnected
    ? `B1 · ${printerName || (linkKind === "usb" ? "Kablo" : "Bluetooth")}`
    : "B1 · Bağlı değil";
  useEffect(() => {
    if (!runBlocker) return;
    setOp((prev) =>
      prev.detail === runBlocker
        ? prev
        : { ...prev, phase: "waiting", detail: runBlocker },
    );
  }, [runBlocker]);

  return (
    <div className={cn("station-desk", mobileStation && "is-mobile")}>
      <header className="station-title">
        <Barcode className="station-title-mark" aria-hidden />
        <h1>Barkod İstasyonu</h1>
        <div className="station-title-actions">
          <button
            type="button"
            className="station-pill-btn is-ok"
            onClick={() => void markPrintedArmAuto()}
          >
            <Check className="size-4" />
            {mobileStation ? "Basıldı say" : "Basıldı say · otomatik aç"}
          </button>
          <button
            type="button"
            className="station-pill-btn is-cyan"
            disabled={!printerConnected}
            onClick={() => void printUnprintedThenAuto()}
          >
            <Printer className="size-4" />
            {mobileStation ? "Hepsini bas" : "Yazdırılmayanları yazdır"}
            {remaining.length > 0 ? ` (${remaining.length})` : ""}
          </button>
          {!mobileStation ? (
            <button
              type="button"
              className="station-pill-btn"
              disabled={remaining.length === 0}
              onClick={() => void queueUnprinted()}
            >
              Basılmamışları koy
              {remaining.length > 0 ? ` (${remaining.length})` : ""}
            </button>
          ) : null}
        </div>
      </header>

      <div className="station-toolbar">
        <span className={cn("station-status-pill", printerConnected ? "is-on" : "is-off")}>
          <Printer className="size-4" />
          {printerConnected ? `B1 • Bağlı` : b1Label}
        </span>
        <label className={cn("station-switch", autoOn && "is-on")}>
          <span>Otomatik</span>
          <input
            type="checkbox"
            checked={autoOn}
            onChange={(event) => applyAutoPrint(event.target.checked)}
          />
        </label>
        <button type="button" className="station-pill-btn is-cyan" onClick={() => void connectB1()}>
          <Bluetooth className="size-4" />
          {mobileStation ? "B1 bağla" : "Bluetooth"}
        </button>
        {!mobileStation ? (
          <button
            type="button"
            className="station-pill-btn is-cyan"
            onClick={() => void connectB1Usb()}
          >
            <Cable className="size-4" />
            Kablo
          </button>
        ) : null}
        <button
          type="button"
          className="station-pill-btn"
          disabled={!printerConnected}
          onClick={() => void printTestLabel()}
        >
          Test
        </button>
        <button
          type="button"
          className="station-icon-btn"
          onClick={() => {
            void load().catch((err: unknown) =>
              setError(err instanceof Error ? err.message : "Yenilenemedi."),
            );
          }}
        >
          <RefreshCw className="size-4" />
        </button>
        <div className="station-metrics">
          <div className="station-metric is-wait">
            <Hourglass className="size-4" />
            Bekleyen
            <strong>{waitingCount}</strong>
          </div>
          <div className="station-metric is-ok">
            <Check className="size-4" />
            Basıldı
            <strong>{printedCount}</strong>
          </div>
          <div className="station-metric is-check">
            <AlertCircle className="size-4" />
            Kontrol
            <strong>{checkCount}</strong>
          </div>
        </div>
      </div>
      {snapshot && !snapshot.durableQueue && snapshot.source?.mode === "live" ? (
        <p className="station-hint is-warn">
          Kuyruk bu ortamda kalıcı değil. Vercel’de Supabase `shipping_label_state` gerekir.
        </p>
      ) : null}
      {!secureOk ? (
        <p className="station-hint is-warn">
          Bu sayfa güvenli bağlamda değil — B1 Bluetooth/USB için HTTPS kullanın.
        </p>
      ) : null}
      {error ? <p className="admin-status admin-status-err">{error}</p> : null}

      {checkPackage || op.phase === "needs_check" || checkCount > 0 ? (
        <div className="station-blocker is-sticky" role="alertdialog" aria-label="Kontrol gerekli">
          <p>
            {checkPackage
              ? `Kontrol gerekli · ${checkPackage.cargoTrackingNumber || checkPackage.packageId}`
              : checkCount > 0
                ? `${checkCount} paket kontrol bekliyor`
                : "Kontrol kilidi açık — kuyruk bekliyor"}
          </p>
          <div className="station-blocker-actions">
            <button
              type="button"
              className="station-pill-btn is-ok"
              onClick={() => void resolveCheck("printed")}
            >
              Çıktı / Devam
            </button>
            <button
              type="button"
              className="station-pill-btn"
              onClick={() => void resolveCheck("retry")}
            >
              Çıkmadı · Tekrar bas
            </button>
            {checkCount > 1 ? (
              <button
                type="button"
                className="station-pill-btn is-cyan"
                onClick={() => void resolveAllChecksAsPrinted()}
              >
                Hepsini basıldı say
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="station-board">
        <section className="station-table">
          <div className="station-table-head">
            <h2>
              <ShoppingCart className="size-5" />
              Siparişler
            </h2>
            <label className="station-search">
              <Search className="size-4" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Siparişlerde ara..."
              />
            </label>
            <span className="station-filter-chip">
              <Filter className="size-4" />
              Filtre
            </span>
          </div>
          <div className="station-table-scroll">
            <div className="station-cols" aria-hidden>
              <span>Ürün</span>
              <span>Kargo barkodu / işlem</span>
              <span>Adet</span>
              <span>Durum</span>
            </div>
            <div className="station-list">
              {visiblePackages.length === 0 ? (
                <p className="lobby-empty">İşleme Alınanlar’da paket yok.</p>
              ) : (
                visiblePackages.map((pkg) => (
                  <BarkodRow
                    key={pkg.packageId}
                    pkg={pkg}
                    active={selected?.packageId === pkg.packageId}
                    flash={flashPrintedId === pkg.packageId}
                    busy={printingActive && op.packageId === pkg.packageId}
                    printerConnected={printerConnected}
                    onSelect={() => setSelectedId(pkg.packageId)}
                    onPrint={() => void printTypedTracking(pkg.cargoTrackingNumber)}
                    onCheckPrinted={() => setSelectedId(pkg.packageId)}
                  />
                ))
              )}
            </div>
          </div>
        </section>

        <div className="station-side">
          <aside className="station-rail is-resend">
            <h2>
              <RefreshCw className="size-4" />
              Yeniden bas
            </h2>
            <ol>
              {resends.length === 0 ? (
                <li className="is-empty">Basılmış paket yok</li>
              ) : (
                resends.map((pkg) => {
                  const title = pkg.labelSummary || summarizeLabelItems(pkg.items) || "Ürün";
                  return (
                    <li key={pkg.packageId} className="is-ok">
                      <span />
                      <div>
                        <strong>{title}</strong>
                        <em className="station-rail-tracking">
                          {pkg.cargoTrackingNumber || "Takip yok"}
                        </em>
                        <RowBarcode tracking={pkg.cargoTrackingNumber} />
                        <button
                          type="button"
                          className="station-pill-btn is-cyan"
                          disabled={!printerConnected || !pkg.cargoTrackingNumber}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (
                              window.confirm(
                                `${pkg.cargoTrackingNumber} yeniden basılsın mı?`,
                              )
                            ) {
                              void printTypedTracking(pkg.cargoTrackingNumber);
                            }
                          }}
                        >
                          <RefreshCw className="size-3.5" />
                          Tekrar yazdır
                        </button>
                      </div>
                    </li>
                  );
                })
              )}
            </ol>
          </aside>
          <aside className="station-rail">
            <h2>
              <Printer className="size-4" />
              Yazdırma Kuyruğu
            </h2>
            <ol>
              {queueRail.length === 0 ? (
                <li className="is-empty">Kuyruk boş</li>
              ) : (
                queueRail.map((pkg) => {
                  const qty = pkg.items.reduce((sum, item) => sum + Math.max(1, item.quantity || 1), 0);
                  const title = pkg.labelSummary || summarizeLabelItems(pkg.items) || "Ürün";
                  const state =
                    pkg.printStatus === "needs_check"
                      ? "Kontrol"
                      : "Kuyrukta";
                  return (
                    <li
                      key={pkg.packageId}
                      className={cn(
                        pkg.printStatus === "needs_check" && "is-check",
                        (pkg.printStatus === "queued" || pkg.printStatus === "printing") && "is-wait",
                      )}
                    >
                      <span />
                      <div>
                        <strong>{title}</strong>
                        <em>
                          {qty} adet · {state}
                        </em>
                      </div>
                    </li>
                  );
                })
              )}
            </ol>
          </aside>
        </div>
      </div>

      <section className={cn("station-manual-card", printingActive && "is-feeding")}>
        <h2>Manuel yazdırma</h2>
        <form
          className="station-manual"
          onSubmit={(event) => {
            event.preventDefault();
            void printTypedTracking(manualTracking);
          }}
        >
          <input
            type="text"
            inputMode="numeric"
            enterKeyHint="go"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Takip numarası / barkod okut"
            value={manualTracking}
            onChange={(event) => {
              setManualTracking(event.target.value);
              setManualNote(null);
              const tracking = event.target.value.trim();
              const match = packages.find((pkg) => pkg.cargoTrackingNumber === tracking);
              setManualPkg(match ?? null);
            }}
          />
          <button
            type="submit"
            className="station-pill-btn is-cyan"
            disabled={manualBusy || !printerConnected || !manualTracking.trim()}
          >
            Yazdır
          </button>
        </form>
        <p className="station-manual-meta">
          {manualPkg
            ? `${manualPkg.labelSummary || summarizeLabelItems(manualPkg.items)} · ${manualPkg.orderNumber}`
            : "Numarayı yazınca ürün burada görünür. Kayıtsız takip de basılır."}
        </p>
        {manualNote ? <p className="station-badge is-ok">{manualNote}</p> : null}
      </section>

      {mobileStation ? (
        <div className="station-mobile-dock" role="toolbar" aria-label="Hızlı barkod">
          <button
            type="button"
            className={cn("station-dock-btn", printerConnected ? "is-on" : "is-warn")}
            onClick={() => void connectB1()}
          >
            <Bluetooth className="size-5" />
            {printerConnected ? "Bağlı" : "B1 bağla"}
          </button>
          <button
            type="button"
            className="station-dock-btn is-primary"
            disabled={!printerConnected || remaining.length === 0}
            onClick={() => void printUnprintedThenAuto()}
          >
            <Printer className="size-5" />
            Bas ({remaining.length})
          </button>
          <button
            type="button"
            className="station-dock-btn"
            disabled={manualBusy || !printerConnected || !manualTracking.trim()}
            onClick={() => void printTypedTracking(manualTracking)}
          >
            <Barcode className="size-5" />
            Manuel
          </button>
        </div>
      ) : null}
    </div>
  );
}

function RowBarcode({ tracking }: { tracking: string }) {
  const src = useMemo(() => {
    if (!isValidCargoTrackingNumber(tracking)) return "";
    try {
      return createTrackingBarcodeDataUrl(tracking);
    } catch {
      return "";
    }
  }, [tracking]);
  if (!src) return <span className="station-barcode-missing">Barkod yok</span>;
  return <img className="station-barcode" src={src} alt="" />;
}

function BarkodRow({
  pkg,
  active,
  flash,
  busy,
  printerConnected,
  onSelect,
  onPrint,
  onCheckPrinted,
}: {
  pkg: TrackedPackage;
  active: boolean;
  flash: boolean;
  busy: boolean;
  printerConnected: boolean;
  onSelect: () => void;
  onPrint: () => void;
  onCheckPrinted: () => void;
}) {
  const printReady = isValidCargoTrackingNumber(pkg.cargoTrackingNumber);
  const title = pkg.labelSummary || summarizeLabelItems(pkg.items) || "Ürün";
  const printed = pkg.printStatus === "printed";
  const check = pkg.printStatus === "needs_check";
  const queued = pkg.printStatus === "queued" || pkg.printStatus === "printing";
  const qty = pkg.items.reduce((sum, item) => sum + Math.max(1, item.quantity || 1), 0);
  const printBlocked = !printerConnected
    ? "Yazıcı bağlı değil"
    : !printReady
      ? "Geçerli takip numarası yok"
      : pkg.printStatus === "cancelled"
        ? "İptal edildi"
        : busy
          ? "Basılıyor"
          : null;
  return (
    <article
      className={cn(
        "station-row",
        check && "is-check",
        printed && "is-printed",
        queued && !printed && "is-wait",
        flash && "prep-flash",
        active && "is-active",
      )}
      onClick={onSelect}
    >
      <div className="station-product">
        <SafeThumb src={pkg.items[0]?.imageUrl} />
        <div className="station-row-copy">
          <h3>{title}</h3>
          <p className="station-ids">Sipariş {pkg.orderNumber}</p>
        </div>
      </div>
      <div className="station-cargo">
        <strong>{pkg.cargoTrackingNumber || "Takip yok"}</strong>
        <RowBarcode tracking={pkg.cargoTrackingNumber} />
        <div className="station-row-side">
          {printed ? (
            <button
              type="button"
              className="station-pill-btn is-cyan"
              disabled={Boolean(printBlocked)}
              title={printBlocked ?? "Kargo barkodunu B1’e yeniden gönder"}
              onClick={(event) => {
                event.stopPropagation();
                if (
                  window.confirm(
                    `${pkg.cargoTrackingNumber || "Bu paket"} yeniden basılsın mı?`,
                  )
                ) {
                  onPrint();
                }
              }}
            >
              <RefreshCw className="size-4" />
              Tekrar yazdır
            </button>
          ) : check ? (
            <button
              type="button"
              className="station-ghost-btn is-check"
              onClick={(event) => {
                event.stopPropagation();
                onCheckPrinted();
              }}
            >
              Kontrol Et
            </button>
          ) : (
            <button
              type="button"
              className="station-pill-btn is-cyan"
              disabled={Boolean(printBlocked)}
              title={printBlocked ?? undefined}
              onClick={(event) => {
                event.stopPropagation();
                onPrint();
              }}
            >
              <Printer className="size-4" />
              Yazdır
            </button>
          )}
        </div>
      </div>
      <p className="station-qty">{qty} adet</p>
      <span
        className={cn(
          "station-badge",
          printed && "is-ok",
          check && "is-check",
          queued && "is-wait",
        )}
      >
        {printed ? (
          <>
            <Check className="size-3.5" />
            Basıldı
          </>
        ) : check ? (
          <>
            <AlertCircle className="size-3.5" />
            Kontrol gerekli
          </>
        ) : queued || busy ? (
          <>
            <Hourglass className="size-3.5" />
            Kuyrukta
          </>
        ) : (
          printStatusLabel(pkg.printStatus)
        )}
      </span>
    </article>
  );
}
