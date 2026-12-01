"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Clock, Minus, Plus } from "lucide-react";

import { TrendyolSyncPanel } from "@/components/admin/trendyol-sync-panel";
import { TrendyolWorkspaceNav } from "@/components/admin/trendyol-workspace-nav";
import {
  bumpDailyCount,
  readDailyTally,
  subscribeDailyTally,
} from "@/components/admin/trendyol-lobby/daily-tally-store";
import { SafeThumb } from "@/components/admin/trendyol-lobby/safe-thumb";
import { remainingLabel } from "@/domain/shipping-labels/istanbul-clock";
import { deriveShortProductName } from "@/domain/shipping-labels/label-summary";
import {
  aggregatePickingVariants,
  packingQueueTotals,
  tallyFillPercent,
  tallyRemainder,
  variantIdentity,
  type VariantTallyRow,
} from "@/domain/shipping-labels/daily-variant-tally";
import { nextHandoffBadges } from "@/domain/shipping-labels/handoff-urgency";
import {
  allocateDailyCountsToPackages,
  sortPrepCardsByCountReadiness,
} from "@/domain/shipping-labels/packing-count-allocation";
import type { PrepCard, PrepLine } from "@/domain/shipping-labels/prep";
import type { ShippingDataSource } from "@/domain/shipping-labels/types";
import { packingCoverageLabel } from "@/domain/workshop-stock/logic";
import type { VariantStockCoverage } from "@/domain/workshop-stock/types";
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

function lineTitle(line: PrepLine) {
  const name = deriveShortProductName(line.name, line.shortName) || line.name;
  const color = line.color.trim() || line.variant.trim();
  return color && !name.toLocaleLowerCase("tr-TR").includes(color.toLocaleLowerCase("tr-TR"))
    ? `${name} · ${color}`
    : name;
}

function variantDetail(row: VariantTallyRow) {
  const label = row.variantLabel.trim();
  if (!label) return "";
  const name = row.name.toLocaleLowerCase("tr-TR");
  if (name.includes(label.toLocaleLowerCase("tr-TR"))) return "";
  return label;
}

export function PackingOceanGlass({
  configured,
  flags,
}: {
  configured: boolean;
  flags: { sellerId: boolean; apiKey: boolean; apiSecret: boolean };
}) {
  const panelRef = useRef<HTMLElement>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [variantKey, setVariantKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [plusVariant, setPlusVariant] = useState<string | null>(null);
  const [completeSweep, setCompleteSweep] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<Record<string, VariantStockCoverage>>({});

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/prep-orders", { cache: "no-store" });
    const json = (await response.json()) as Board;
    if (!response.ok) throw new Error(json.error ?? "Liste alınamadı.");
    setBoard(json);
    setError(json.source?.error ?? json.error ?? null);
    return json;
  }, []);

  const loadCoverage = useCallback(async () => {
    const response = await fetch("/api/admin/workshop-stock?scope=coverage", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const json = (await response.json()) as { coverage?: Record<string, VariantStockCoverage> };
    if (json.coverage) setCoverage(json.coverage);
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Yüklenemedi.");
    });
    void loadCoverage().catch(() => undefined);
    const timer = window.setInterval(() => {
      void load().catch(() => undefined);
      void loadCoverage().catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [load, loadCoverage]);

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

  const variants = useMemo(() => {
    const rows = aggregatePickingVariants(board?.packages ?? []);
    return [...rows].sort((a, b) => {
      const aDone = (counts[a.key] ?? 0) >= a.required ? 1 : 0;
      const bDone = (counts[b.key] ?? 0) >= b.required ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const name = a.name.localeCompare(b.name, "tr");
      if (name !== 0) return name;
      return a.key.localeCompare(b.key, "en");
    });
  }, [board?.packages, counts]);

  const readyPackages = useMemo(
    () => sortPrepCardsByCountReadiness(board?.packages ?? [], readiness),
    [board?.packages, readiness],
  );

  const selectedVariant =
    variants.find((row) => row.key === variantKey) ?? variants[0] ?? null;

  useEffect(() => {
    if (selectedVariant && selectedVariant.key !== variantKey) {
      setVariantKey(selectedVariant.key);
    }
  }, [selectedVariant, variantKey]);

  useEffect(() => {
    if (!selectedVariant?.key) return;
    document
      .querySelector<HTMLElement>(`[data-ocean-row="${CSS.escape(selectedVariant.key)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedVariant?.key]);

  function move(delta: number) {
    if (variants.length === 0) return;
    const index = Math.max(0, variants.findIndex((row) => row.key === selectedVariant?.key));
    const next = variants[(index + delta + variants.length) % variants.length];
    if (next) setVariantKey(next.key);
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
      window.setTimeout(() => setCompleteSweep((key) => (key === row.key ? null : key)), 420);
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
      if (event.repeat) return;
      if (tag === "BUTTON") return;
      event.preventDefault();
      if (selectedVariant) changeCount(selectedVariant, 1);
    }
  }

  const packingTotals = packingQueueTotals(variants, counts);
  const packingSurplus = variants.reduce(
    (sum, row) => sum + tallyRemainder(counts[row.key] ?? 0, row.required).surplus,
    0,
  );
  const handoffBadges =
    nowMs != null ? nextHandoffBadges(board?.packages ?? [], counts, nowMs) : new Map();

  const previewTitle = selectedVariant
    ? `${selectedVariant.name}${selectedVariant.variantLabel ? ` · ${selectedVariant.variantLabel}` : ""}`
    : "Ürün seçin";

  return (
    <div className="ocean-glass ty-ocean-shell is-packing">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="ocean-glass-bg"
        src="/images/admin/packing-ocean-glass-background.png"
        alt=""
        aria-hidden
      />

      <div className="ocean-glass-stage">
        <div className="ocean-glass-frame">
          <div className="ocean-glass-halo" aria-hidden />
          <div className="ocean-glass-bevel" aria-hidden />
          <div className="ocean-glass-static" aria-hidden />
          <div className="ocean-glass-travel" aria-hidden>
            <span className="is-top" />
            <span className="is-bottom" />
          </div>

          <section className="ocean-glass-console" aria-label="Paketleme konsolu">
          <aside className="ocean-glass-nav">
            <TrendyolWorkspaceNav variant="hud" tone="yellow" compact />
          </aside>

          <section
            ref={panelRef}
            className="ocean-glass-main"
            tabIndex={0}
            onKeyDown={onPanelKey}
            aria-label="Paketleme sayım alanı"
          >
            <header className="ocean-glass-head">
              <h1>Paketleme</h1>
              <p className="ocean-glass-summary">
                <span className="is-ready">{packingTotals.ready} hazır</span>
                {" · "}
                <span className="is-missing">{packingTotals.missing} eksik</span>
                {packingSurplus > 0 ? (
                  <>
                    {" · "}
                    <span className="is-surplus">{packingSurplus} fazla</span>
                  </>
                ) : null}
              </p>
            </header>
            <p className="ocean-glass-note">
              Sayımı artırınca acil siparişler önce yeşile döner. Eksik ürünler üstte, hazırlar altta.
            </p>
            {error ? <p className="ocean-glass-error">{error}</p> : null}

            <div className="ocean-glass-table">
              <div className="ocean-glass-cols" aria-hidden>
                <span>Ürün</span>
                <span>Hazır / Hedef</span>
                <span>Kalan</span>
                <span>İşlem</span>
              </div>
              <div className="ocean-glass-list">
                {variants.length === 0 ? (
                  <p className="ocean-glass-note">Picking kuyruğunda ürün yok.</p>
                ) : (
                  variants.map((row) => {
                    const counted = counts[row.key] ?? 0;
                    const { remaining, surplus, complete } = tallyRemainder(
                      counted,
                      row.required,
                    );
                    const fill = tallyFillPercent(counted, row.required);
                    const active = row.key === selectedVariant?.key;
                    const handoff = handoffBadges.get(row.key);
                    const showHandoff = Boolean(handoff && remaining > 0);
                    const detail = variantDetail(row);
                    const mixedWith = [
                      ...new Set(
                        (board?.packages ?? [])
                          .filter(
                            (pkg) =>
                              row.packageIds.includes(pkg.packageId) && pkg.items.length > 1,
                          )
                          .flatMap((pkg) =>
                            pkg.items
                              .filter((item) => variantIdentity(item) !== row.key)
                              .map((item) => lineTitle(item)),
                          ),
                      ),
                    ];
                    return (
                      <article
                        key={row.key}
                        data-ocean-row={row.key}
                        className={cn(
                          "ocean-glass-row",
                          active && "is-selected",
                          complete && "is-complete",
                          completeSweep === row.key && "is-sweep",
                        )}
                        onClick={() => {
                          setVariantKey(row.key);
                          panelRef.current?.focus();
                        }}
                      >
                        <div className="ocean-glass-product">
                          <SafeThumb src={row.imageUrl} className="ocean-glass-thumb" />
                          <div className="ocean-glass-copy">
                            <strong>{row.name}</strong>
                            {detail ? <span>{detail}</span> : null}
                            {surplus > 0 ? <em>{surplus} fazla</em> : null}
                            {mixedWith.length > 0 ? (
                              <details
                                onClick={(event) => event.stopPropagation()}
                              >
                                <summary>Aynı sipariş</summary>
                                <em>{mixedWith.join(" · ")}</em>
                              </details>
                            ) : null}
                            {showHandoff ? (
                              <p className="ocean-glass-badge">
                                <AlertTriangle className="size-3.5" aria-hidden />
                                Sonraki kargoya
                                {handoff && handoff.missing > 0
                                  ? ` · ${handoff.missing} eksik`
                                  : ""}
                              </p>
                            ) : null}
                            <p className="ocean-glass-note" style={{ marginTop: "0.2rem" }}>
                              {packingCoverageLabel(coverage[row.key], row.required)}
                              <span style={{ opacity: 0.75 }}> · günlük sayım ayrı</span>
                            </p>
                          </div>
                        </div>

                        <div className="ocean-glass-meter">
                          <div className="ocean-glass-meter-row">
                            <strong>
                              {counted} / {row.required}
                            </strong>
                            {plusVariant === row.key ? (
                              <span className="ocean-glass-plus">+1</span>
                            ) : null}
                          </div>
                          <div className="ocean-glass-bar" aria-hidden>
                            <span style={{ width: `${fill}%` }} />
                          </div>
                        </div>

                        <p className="ocean-glass-remain">{remaining}</p>

                        <div className="ocean-glass-ops">
                          <button
                            type="button"
                            className="ocean-glass-step"
                            aria-label={`${row.name} azalt`}
                            onClick={(event) => {
                              event.stopPropagation();
                              changeCount(row, -1);
                            }}
                          >
                            <Minus className="size-4" strokeWidth={2.6} />
                          </button>
                          <button
                            type="button"
                            className="ocean-glass-step"
                            aria-label={`${row.name} artır`}
                            onClick={(event) => {
                              event.stopPropagation();
                              changeCount(row, 1);
                            }}
                          >
                            <Plus className="size-4" strokeWidth={2.6} />
                          </button>
                          {complete ? (
                            <span className="ocean-glass-check" aria-hidden>
                              <Check className="size-4" strokeWidth={2.8} />
                            </span>
                          ) : null}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>

            <section className="ocean-pack-orders" aria-label="Sipariş hazırlığı">
              <h2>Sipariş hazırlığı</h2>
              <p className="ocean-glass-note">
                Erken kargo öncelikli. Yeşil dolunca Hazır; eksikler üstte kalır.
              </p>
              <div className="ocean-pack-order-list">
                {readyPackages.length === 0 ? (
                  <p className="ocean-glass-note">Açık paket yok.</p>
                ) : (
                  readyPackages.map((pkg) => {
                    const packReady = readiness.get(pkg.packageId);
                    const fillPct = Math.round((packReady?.fillRatio ?? 0) * 100);
                    const countReady = packReady?.status === "ready";
                    const partial = packReady?.status === "partial";
                    const title = pkg.items.map((item) => lineTitle(item)).join(" · ");
                    const due =
                      pkg.lastDispatchAt && nowMs != null
                        ? remainingLabel(Date.parse(pkg.lastDispatchAt) - nowMs)
                        : "Son gönderim yok";
                    return (
                      <article
                        key={pkg.packageId}
                        className={cn(
                          "ocean-pack-order",
                          (pkg.cargoReady || countReady) && "is-ready",
                          partial && !pkg.cargoReady && "is-partial",
                          !pkg.cargoReady && !countReady && pkg.tone === "red" && "is-urgent",
                        )}
                        style={{
                          ["--fill" as `--${string}`]: `${pkg.cargoReady ? 100 : fillPct}%`,
                        }}
                      >
                        <span className="ocean-pack-order-fill" aria-hidden />
                        <div className="ocean-pack-order-copy">
                          <strong>{title || `Sipariş ${pkg.orderNumber}`}</strong>
                          <span>
                            <Clock className="mr-1 inline size-3.5" aria-hidden />
                            {due}
                          </span>
                        </div>
                        <p className="ocean-pack-order-status">
                          {pkg.cargoReady || countReady ? (
                            <>
                              <Check className="mr-1 inline size-3.5" aria-hidden />
                              Hazır
                            </>
                          ) : partial ? (
                            <>Kısmen · %{fillPct}</>
                          ) : (
                            <>Bekliyor</>
                          )}
                        </p>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </section>

          <aside className="ocean-glass-preview" aria-label="Seçili ürün">
            <div className="ocean-glass-preview-frame">
              <SafeThumb src={selectedVariant?.imageUrl} />
            </div>
            <p>{previewTitle}</p>
          </aside>
          </section>
        </div>
      </div>

      <details className="ocean-glass-sync arcade-sync">
        <summary>Ürün senkronu</summary>
        <div className="mt-3">
          <TrendyolSyncPanel configured={configured} flags={flags} />
        </div>
      </details>
    </div>
  );
}
