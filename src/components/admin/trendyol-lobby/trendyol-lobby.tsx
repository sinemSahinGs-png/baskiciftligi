"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Clock, Printer, RotateCcw } from "lucide-react";

import { TrendyolSyncPanel } from "@/components/admin/trendyol-sync-panel";
import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";
import {
  bumpDailyCount,
  readDailyTally,
  subscribeDailyTally,
} from "@/components/admin/trendyol-lobby/daily-tally-store";
import { SafeThumb } from "@/components/admin/trendyol-lobby/safe-thumb";
import { remainingLabel } from "@/domain/shipping-labels/istanbul-clock";
import {
  deriveShortProductName,
  matchedColor,
} from "@/domain/shipping-labels/label-summary";
import {
  aggregatePickingVariants,
  packingQueueTotals,
  tallyRemainder,
  type VariantTallyRow,
} from "@/domain/shipping-labels/daily-variant-tally";
import { nextHandoffBadges } from "@/domain/shipping-labels/handoff-urgency";
import {
  allocateDailyCountsToPackages,
  sortPrepCardsByCountReadiness,
} from "@/domain/shipping-labels/packing-count-allocation";
import {
  filterPrepCards,
  type PrepCard,
  type PrepFilter,
  type PrepLine,
} from "@/domain/shipping-labels/prep";
import type { ShippingDataSource } from "@/domain/shipping-labels/types";
import { cn } from "@/lib/utils";

type Board = {
  packages: PrepCard[];
  counts: {
    acil: number;
    hazirlanacak: number;
    kargoHazir: number;
    barkodBasildi: number;
  };
  source?: ShippingDataSource;
  error?: string;
};

export type LobbyView = "siparisler" | "paketleme";

function lineTitle(line: PrepLine) {
  const name = deriveShortProductName(line.name, line.shortName) || line.name;
  const color = matchedColor(line);
  return color ? `${name} · ${color}` : name;
}

function dueLabel(pkg: PrepCard, nowMs: number | null) {
  if (!pkg.lastDispatchAt || nowMs == null) return "Son gönderim yok";
  const due = Date.parse(pkg.lastDispatchAt);
  if (!Number.isFinite(due)) return "Son gönderim yok";
  return remainingLabel(due - nowMs);
}

function buyerLabel(pkg: Pick<PrepCard, "buyerName">) {
  const name = pkg.buyerName?.trim();
  return name || "Alıcı bilgisi yok";
}

export function TrendyolLobby({
  view,
  configured,
  flags,
}: {
  view: LobbyView;
  configured: boolean;
  flags: { sellerId: boolean; apiKey: boolean; apiSecret: boolean };
}) {
  const panelRef = useRef<HTMLElement>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PrepFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lineIndex, setLineIndex] = useState(0);
  const [variantKey, setVariantKey] = useState<string | null>(null);
  const [flashReady, setFlashReady] = useState<string | null>(null);
  const [plusReady, setPlusReady] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [plusVariant, setPlusVariant] = useState<string | null>(null);
  const [completeSweep, setCompleteSweep] = useState<string | null>(null);
  const knownReady = useRef(new Set<string>());

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/prep-orders", { cache: "no-store" });
    const json = (await response.json()) as Board;
    if (!response.ok) throw new Error(json.error ?? "Liste alınamadı.");
    for (const pkg of json.packages) {
      if (pkg.cargoReady) knownReady.current.add(pkg.packageId);
    }
    setBoard(json);
    setError(json.source?.error ?? json.error ?? null);
    return json;
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Yüklenemedi.");
    });
    const timer = window.setInterval(() => {
      void load().catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const sync = () => setCounts(readDailyTally().counts);
    sync();
    return subscribeDailyTally(sync);
  }, []);

  const readiness = useMemo(
    () => allocateDailyCountsToPackages(board?.packages ?? [], counts),
    [board?.packages, counts],
  );
  const ordered = useMemo(
    () =>
      sortPrepCardsByCountReadiness(
        filterPrepCards(board?.packages ?? [], filter),
        readiness,
      ),
    [board?.packages, filter, readiness],
  );
  const orderLines = useMemo(
    () =>
      ordered.flatMap((pkg) =>
        pkg.items.map((line, lineIndex) => ({ pkg, line, lineIndex })),
      ),
    [ordered],
  );
  const variants = useMemo(
    () => aggregatePickingVariants(board?.packages ?? []),
    [board?.packages],
  );

  const selectedPkg =
    ordered.find((pkg) => pkg.packageId === selectedId) ?? ordered[0] ?? null;
  const selectedVariant =
    variants.find((row) => row.key === variantKey) ?? variants[0] ?? null;

  useEffect(() => {
    if (view === "siparisler" && selectedPkg && selectedPkg.packageId !== selectedId) {
      setSelectedId(selectedPkg.packageId);
      setLineIndex(0);
    }
  }, [view, selectedPkg, selectedId]);

  useEffect(() => {
    if (view === "paketleme" && selectedVariant && selectedVariant.key !== variantKey) {
      setVariantKey(selectedVariant.key);
    }
  }, [view, selectedVariant, variantKey]);

  useEffect(() => {
    const id =
      view === "paketleme"
        ? selectedVariant?.key
        : selectedPkg
          ? `${selectedPkg.packageId}:${lineIndex}`
          : null;
    if (!id) return;
    document
      .querySelector<HTMLElement>(`[data-lobby-row="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [view, selectedPkg?.packageId, selectedVariant?.key, lineIndex]);

  function move(delta: number) {
    if (view === "paketleme") {
      if (variants.length === 0) return;
      const index = Math.max(0, variants.findIndex((row) => row.key === selectedVariant?.key));
      const next = variants[(index + delta + variants.length) % variants.length];
      if (next) setVariantKey(next.key);
      return;
    }
    if (orderLines.length === 0) return;
    const index = Math.max(
      0,
      orderLines.findIndex(
        (row) => row.pkg.packageId === selectedPkg?.packageId && row.lineIndex === lineIndex,
      ),
    );
    const next = orderLines[(index + delta + orderLines.length) % orderLines.length];
    if (next) {
      setSelectedId(next.pkg.packageId);
      setLineIndex(next.lineIndex);
    }
  }

  function onPanelKey(event: React.KeyboardEvent) {
    const target = event.target as HTMLElement;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "A") return;
    if (target.isContentEditable) return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    }
    if (event.key === "Enter") {
      if (event.repeat || view !== "paketleme") return;
      if (tag === "BUTTON") return;
      event.preventDefault();
      if (selectedVariant) changeCount(selectedVariant, 1);
    }
  }

  async function setReady(packageId: string, ready: boolean) {
    const snapshot = board;
    const current = snapshot?.packages.find((pkg) => pkg.packageId === packageId);
    const wasReady = Boolean(current?.cargoReady);
    setError(null);
    if (ready && snapshot && current && !wasReady) {
      setFlashReady(packageId);
      setPlusReady(packageId);
      setBoard({
        ...snapshot,
        packages: snapshot.packages.map((pkg) =>
          pkg.packageId === packageId ? { ...pkg, cargoReady: true } : pkg,
        ),
        counts: {
          ...snapshot.counts,
          hazirlanacak: Math.max(0, snapshot.counts.hazirlanacak - 1),
          kargoHazir: snapshot.counts.kargoHazir + 1,
        },
      });
    }
    const response = await fetch("/api/admin/prep-orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "cargoReady", packageId, ready }),
    });
    const json = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(json.error ?? "Durum kaydedilemedi.");
      setFlashReady(null);
      setPlusReady(null);
      setBoard(snapshot);
      return;
    }
    if (ready && !wasReady) knownReady.current.add(packageId);
    if (!ready) knownReady.current.delete(packageId);
    window.setTimeout(() => {
      setFlashReady((id) => (id === packageId ? null : id));
      setPlusReady((id) => (id === packageId ? null : id));
      void load().catch(() => undefined);
    }, 480);
  }

  function changeCount(row: VariantTallyRow, delta: number) {
    const before = counts[row.key] ?? 0;
    if (delta < 0 && before <= 0) return;
    const nextStore = bumpDailyCount(row.key, delta);
    const after = nextStore.counts[row.key] ?? 0;
    setCounts(nextStore.counts);
    if (delta > 0) {
      setPlusVariant(row.key);
      window.setTimeout(() => setPlusVariant((key) => (key === row.key ? null : key)), 500);
    }
    if (before < row.required && after >= row.required) {
      setCompleteSweep(row.key);
      window.setTimeout(() => setCompleteSweep((key) => (key === row.key ? null : key)), 400);
    }
  }

  const packingHint = "Bugünkü sayım bu tarayıcıda saklanır. Toplamlar tüm kuyruk içindir.";
  const packingTotals = packingQueueTotals(variants, counts);
  const packingSurplus = variants.reduce(
    (sum, row) => sum + tallyRemainder(counts[row.key] ?? 0, row.required).surplus,
    0,
  );
  const handoffBadges =
    view === "paketleme" && nowMs != null
      ? nextHandoffBadges(board?.packages ?? [], counts, nowMs)
      : new Map();

  const cargoReadyCount = board?.counts.kargoHazir ?? 0;
  const countReadyCount = [...readiness.values()].filter(
    (row) => row.status === "ready" && !(board?.packages.find((pkg) => pkg.packageId === row.packageId)?.cargoReady),
  ).length;

  return (
    <TrendyolOceanShell theme="siparisler" label="Siparişler çalışma alanı">
      <section
        ref={panelRef}
        className="ty-ocean-work-inner"
        tabIndex={0}
        onKeyDown={onPanelKey}
        aria-label="Sipariş listesi"
      >
        <header className="ocean-glass-head">
          <h1>İşleme Alınanlar</h1>
          <p className="ocean-glass-summary">
            <span className="is-ready">
              {countReadyCount} sayım hazır · {cargoReadyCount} kargo hazır
            </span>
            {" · "}
            <Link href="/admin/siparisler-etiket" className="text-[inherit] underline-offset-2 hover:underline">
              <Printer className="mr-1 inline size-4" aria-hidden />
              Etiket Yazdır
            </Link>
          </p>
        </header>

        <div className="siparis-filters">
          {(
            [
              ["all", "Tümü"],
              ["acil", "Acil"],
              ["hazirlanacak", "Hazırlanacak"],
              ["kargo-hazir", "Kargo hazır"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="muh-period"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {error ? <p className="admin-status admin-status-err">{error}</p> : null}

        <div className="siparis-list">
          {orderLines.length === 0 ? (
            <p className="stock-muted">Bu listede paket yok.</p>
          ) : (
            orderLines.map(({ pkg, line, lineIndex: itemIndex }) => {
              const active =
                pkg.packageId === selectedPkg?.packageId && itemIndex === lineIndex;
              const celebrate = flashReady === pkg.packageId && itemIndex === 0;
              const packReady = readiness.get(pkg.packageId);
              const fillPct = Math.round((packReady?.fillRatio ?? 0) * 100);
              const countReady = packReady?.status === "ready";
              const partial = packReady?.status === "partial";
              const mates = pkg.items
                .filter((_, index) => index !== itemIndex)
                .map((item) => lineTitle(item));
              return (
                <article
                  key={`${pkg.packageId}:${itemIndex}`}
                  data-lobby-row={`${pkg.packageId}:${itemIndex}`}
                  className={cn(
                    "siparis-row",
                    active && "is-selected",
                    (pkg.cargoReady || countReady) && "is-ready",
                    partial && !pkg.cargoReady && "is-partial",
                    !pkg.cargoReady && !countReady && pkg.tone === "red" && "is-urgent",
                    celebrate && "prep-flash",
                  )}
                  style={
                    partial || countReady || pkg.cargoReady
                      ? {
                          ["--fill" as `--${string}`]: `${Math.max(fillPct, pkg.cargoReady ? 100 : fillPct)}%`,
                        }
                      : undefined
                  }
                  onClick={() => {
                    setSelectedId(pkg.packageId);
                    setLineIndex(itemIndex);
                    panelRef.current?.focus();
                  }}
                >
                  <span className="siparis-row-fill" aria-hidden />
                  <SafeThumb src={line.imageUrl} />
                  <div>
                    <p className="siparis-product">
                      {lineTitle(line)}
                      <em> ×{line.quantity}</em>
                    </p>
                    {mates.length > 0 ? (
                      <p className="stock-muted">Aynı sipariş · {mates.join(" · ")}</p>
                    ) : null}
                    <p className="stock-muted">{buyerLabel(pkg)}</p>
                    <p className="stock-muted">
                      Sipariş {pkg.orderNumber} · Paket {pkg.packageId}
                    </p>
                  </div>
                  <div className="siparis-meta">
                    <p>
                      <Clock className="mr-1 inline size-3.5" aria-hidden />
                      {dueLabel(pkg, nowMs)}
                    </p>
                    {pkg.cargoReady || countReady ? (
                      <p>
                        <Check className="mr-1 inline size-3.5" aria-hidden />
                        Hazır
                      </p>
                    ) : partial ? (
                      <p>Kısmen hazır · %{fillPct}</p>
                    ) : null}
                    {plusReady === pkg.packageId && itemIndex === 0 ? (
                      <span>Tamamlandı +1</span>
                    ) : null}
                    {itemIndex === 0 ? (
                      pkg.cargoReady ? (
                        <button
                          type="button"
                          className="stock-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            void setReady(pkg.packageId, false);
                          }}
                        >
                          <RotateCcw className="mr-1 inline size-3.5" />
                          Geri al
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="stock-btn is-primary"
                          onClick={(event) => {
                            event.stopPropagation();
                            void setReady(pkg.packageId, true);
                          }}
                        >
                          ✓ Kargo hazır
                        </button>
                      )
                    ) : (
                      <p>Hazırlık bu siparişle ortak</p>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <details className="mt-3">
          <summary className="stock-muted cursor-pointer">Ürün senkronu</summary>
          <div className="mt-3">
            <TrendyolSyncPanel configured={configured} flags={flags} />
          </div>
        </details>

        {view === "paketleme" ? (
          <p className="stock-muted mt-2">
            {packingHint} · {packingTotals.ready} hazır · {packingTotals.missing} eksik
            {packingSurplus > 0 ? ` · ${packingSurplus} fazla` : ""}
            {handoffBadges.size > 0 ? ` · ${handoffBadges.size} acil varyant` : ""}
            {plusVariant || completeSweep ? " · sayım güncellendi" : ""}
          </p>
        ) : null}
      </section>
    </TrendyolOceanShell>
  );
}
