"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  ChevronDown,
  Printer,
  RotateCcw,
  Timer,
} from "lucide-react";

import { TrendyolSyncPanel } from "@/components/admin/trendyol-sync-panel";
import {
  formatIstanbulDateTime,
  nextCourierAtMs,
  remainingLabel,
} from "@/domain/shipping-labels/istanbul-clock";
import {
  deriveShortProductName,
  matchedColor,
  summarizeLabelItems,
} from "@/domain/shipping-labels/label-summary";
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
  nextCourierAt: string;
  now: string;
  source?: ShippingDataSource;
  error?: string;
};

const FILTERS: { id: PrepFilter; label: string; countKey: keyof Board["counts"] | null }[] = [
  { id: "acil", label: "Acil", countKey: "acil" },
  { id: "hazirlanacak", label: "Hazırlanacak", countKey: "hazirlanacak" },
  { id: "kargo-hazir", label: "Kargo hazır", countKey: "kargoHazir" },
  { id: "barkod-basildi", label: "Barkod basıldı", countKey: "barkodBasildi" },
];

function thumbsFor(items: PrepLine[]) {
  return items.filter((item) => item.imageUrl).slice(0, 3);
}

function extraCount(items: PrepLine[]) {
  return Math.max(0, items.length - 1);
}

export function TrendyolPrepBoard({
  configured,
  flags,
}: {
  configured: boolean;
  flags: { sellerId: boolean; apiKey: boolean; apiSecret: boolean };
}) {
  const reduceMotion = useReducedMotion();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PrepFilter>("all");
  const [flashReady, setFlashReady] = useState<string | null>(null);
  const [exitingId, setExitingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [bumpKey, setBumpKey] = useState<string | null>(null);
  const prevCounts = useRef(board?.counts);
  const seenPrinted = useRef(new Set<string>());

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/prep-orders", { cache: "no-store" });
    const json = (await response.json()) as Board;
    if (!response.ok) throw new Error(json.error ?? "Liste alınamadı.");
    for (const pkg of json.packages) {
      if (pkg.barcodePrinted) seenPrinted.current.add(pkg.packageId);
    }
    setBoard(json);
    setError(json.source?.error ?? null);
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
    const prev = prevCounts.current;
    const next = board?.counts;
    if (prev && next) {
      const grew =
        next.kargoHazir > prev.kargoHazir
          ? "kargoHazir"
          : next.barkodBasildi > prev.barkodBasildi
            ? "barkodBasildi"
            : null;
      if (grew) {
        setBumpKey(grew);
        window.setTimeout(() => setBumpKey(null), 280);
      }
    }
    prevCounts.current = next;
  }, [board?.counts]);

  const nextCourierMs = nextCourierAtMs(nowMs ?? Date.now());
  const courierLeft = nowMs == null ? "—" : remainingLabel(nextCourierMs - nowMs);
  const visible = useMemo(() => {
    const rows = filterPrepCards(board?.packages ?? [], filter);
    if (exitingId && !rows.some((pkg) => pkg.packageId === exitingId)) {
      const extra = board?.packages.find((pkg) => pkg.packageId === exitingId);
      if (extra) return [extra, ...rows];
    }
    return rows;
  }, [board?.packages, filter, exitingId]);

  async function setReady(packageId: string, ready: boolean) {
    setError(null);
    const snapshot = board;
    if (ready && snapshot) {
      const current = snapshot.packages.find((pkg) => pkg.packageId === packageId);
      setFlashReady(packageId);
      setBoard({
        ...snapshot,
        packages: snapshot.packages.map((pkg) =>
          pkg.packageId === packageId ? { ...pkg, cargoReady: true } : pkg,
        ),
        counts: {
          ...snapshot.counts,
          acil:
            current && !current.cargoReady && current.tone === "red"
              ? Math.max(0, snapshot.counts.acil - 1)
              : snapshot.counts.acil,
          hazirlanacak: current && !current.cargoReady
            ? Math.max(0, snapshot.counts.hazirlanacak - 1)
            : snapshot.counts.hazirlanacak,
          kargoHazir: current && !current.cargoReady
            ? snapshot.counts.kargoHazir + 1
            : snapshot.counts.kargoHazir,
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
      setBoard(snapshot);
      return;
    }
    const hides =
      ready && (filter === "hazirlanacak" || filter === "acil");
    if (ready) {
      if (hides) setExitingId(packageId);
      window.setTimeout(() => {
        void load().catch(() => undefined);
        setExitingId(null);
        setFlashReady((current) => (current === packageId ? null : current));
      }, reduceMotion ? 0 : 520);
      return;
    }
    void load().catch(() => undefined);
  }

  const counts = board?.counts ?? { acil: 0, hazirlanacak: 0, kargoHazir: 0, barkodBasildi: 0 };

  return (
    <div className="prep-board space-y-3">
      <div className="prep-toolbar">
        <section className="prep-hero">
          <div>
            <p className="prep-kicker">İşleme Alınanlar</p>
            <p className="prep-hero-title font-heading">Kurye 13:00</p>
          </div>
          <p className="prep-countdown">
            <Timer className="size-4" aria-hidden />
            <span className="tabular-nums">{courierLeft || "—"}</span>
          </p>
        </section>
        <div className="prep-stats">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            const value = item.countKey ? counts[item.countKey] : 0;
            const bump =
              (item.countKey === "kargoHazir" && bumpKey === "kargoHazir") ||
              (item.countKey === "barkodBasildi" && bumpKey === "barkodBasildi");
            return (
              <button
                key={item.id}
                type="button"
                className={cn("prep-stat", item.id, active && "on")}
                onClick={() => setFilter(active ? "all" : item.id)}
              >
                <span>{item.label}</span>
                <strong className={cn("tabular-nums", bump && "count-bump")}>{value}</strong>
              </button>
            );
          })}
        </div>
      </div>

      {error ? <p className="admin-status admin-status-err">{error}</p> : null}

      <div className="prep-list">
        {visible.length === 0 ? (
          <p className="arcade-empty">Bu filtrede paket yok.</p>
        ) : (
          <AnimatePresence initial={false}>
            {visible.map((pkg) => (
              <PrepRow
                key={pkg.packageId}
                pkg={pkg}
                nowMs={nowMs}
                flash={flashReady === pkg.packageId}
                open={openId === pkg.packageId}
                exiting={exitingId === pkg.packageId}
                reduceMotion={Boolean(reduceMotion)}
                printJustNow={
                  pkg.barcodePrinted && !seenPrinted.current.has(pkg.packageId)
                }
                onToggle={() =>
                  setOpenId((current) => (current === pkg.packageId ? null : pkg.packageId))
                }
                onReady={() => void setReady(pkg.packageId, true)}
                onUndo={() => void setReady(pkg.packageId, false)}
              />
            ))}
          </AnimatePresence>
        )}
      </div>

      <details className="arcade-sync">
        <summary>Ürün senkronu</summary>
        <div className="mt-3">
          <TrendyolSyncPanel configured={configured} flags={flags} />
        </div>
      </details>
    </div>
  );
}

function PrepRow({
  pkg,
  nowMs,
  flash,
  open,
  exiting,
  reduceMotion,
  printJustNow,
  onToggle,
  onReady,
  onUndo,
}: {
  pkg: PrepCard;
  nowMs: number | null;
  flash: boolean;
  open: boolean;
  exiting: boolean;
  reduceMotion: boolean;
  printJustNow: boolean;
  onToggle: () => void;
  onReady: () => void;
  onUndo: () => void;
}) {
  const dueMs = pkg.lastDispatchAt ? Date.parse(pkg.lastDispatchAt) : NaN;
  const short = summarizeLabelItems(pkg.items);
  const extra = extraCount(pkg.items);
  const photos = thumbsFor(pkg.items);
  const first = pkg.items[0];
  const title =
    short ||
    (first
      ? `${deriveShortProductName(first.name, first.shortName)}${matchedColor(first) ? ` · ${matchedColor(first)}` : ""}`
      : "Ürün");

  return (
    <motion.article
      layout={false}
      data-package={pkg.packageId}
      className={cn(
        "prep-card",
        `tone-${pkg.tone}`,
        flash && "prep-flash",
        printJustNow && "print-flash",
        pkg.cargoReady && "is-ready",
      )}
      initial={false}
      animate={
        exiting && !reduceMotion
          ? { opacity: 0, height: 0, marginBottom: 0 }
          : { opacity: 1, height: "auto" }
      }
      transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeOut" }}
    >
      <div className="prep-card-rail" aria-hidden />
      <div className="prep-card-body">
        <div className="prep-thumbs">
          {photos.length > 0 ? (
            photos.map((item, index) => (
              <div key={`${pkg.packageId}-ph-${index}`} className="prep-photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.imageUrl} alt={title} />
                <em>×{item.quantity}</em>
              </div>
            ))
          ) : (
            <div
              className="prep-photo is-miss"
              title={
                first?.imageMiss === "barcode"
                  ? "Barkod yok; görsel eşleşmedi"
                  : first?.imageMiss === "sku"
                    ? "SKU eşleşmedi"
                    : "Doğrulanmış görsel yok"
              }
            >
              <span>Yok</span>
              <em>×{first?.quantity ?? 1}</em>
            </div>
          )}
        </div>
        <div className="prep-mid min-w-0">
          <p className="prep-title">{title}</p>
          {extra > 0 && !title.includes("+") ? <p className="prep-sub">+{extra} ürün</p> : null}
          <div className="prep-badges">
            {pkg.barcodePrinted ? (
              <span className="prep-print-badge">
                <Printer className="size-3" aria-hidden />
                Barkod basıldı
              </span>
            ) : null}
            {pkg.cargoReady ? (
              <span className="prep-ready-badge">Hazır</span>
            ) : null}
          </div>
        </div>
        <div className="prep-due">
          <p
            className={cn(
              "prep-due-time tabular-nums",
              pkg.tone === "red" && "is-urgent",
              pkg.tone === "amber" && "is-wait",
            )}
          >
            {nowMs != null && pkg.lastDispatchAt && Number.isFinite(dueMs)
              ? remainingLabel(dueMs - nowMs)
              : "—"}
          </p>
          <div className="prep-actions">
            {pkg.cargoReady ? (
              <button type="button" className="admin-btn admin-btn-ghost" onClick={onUndo}>
                <RotateCcw className="size-3.5" />
                Geri al
              </button>
            ) : (
              <button type="button" className="admin-btn admin-btn-primary prep-ready-btn" onClick={onReady}>
                <Check className="size-4 prep-check" />
                Hazır
              </button>
            )}
            <button
              type="button"
              className="prep-more"
              aria-expanded={open}
              onClick={onToggle}
            >
              <ChevronDown className={cn("size-4", open && "rotate-180")} />
              <span className="sr-only">Ayrıntı</span>
            </button>
          </div>
        </div>
        {open ? (
          <div className="prep-detail">
            {pkg.items.map((item, index) => (
              <p key={`${pkg.packageId}-d-${index}`}>
                {item.name}
                {item.color || item.variant
                  ? ` · ${[item.color, item.variant].filter(Boolean).join(" · ")}`
                  : ""}
                {` · ×${item.quantity}`}
                {item.barcode ? ` · ${item.barcode}` : ""}
                {!item.imageUrl && item.imageMiss
                  ? item.imageMiss === "barcode"
                    ? " · görsel yok (barkod)"
                    : item.imageMiss === "sku"
                      ? " · görsel yok (SKU)"
                      : " · görsel yok"
                  : ""}
              </p>
            ))}
            <p className="tabular-nums">Takip {pkg.cargoTrackingNumber || "yok"}</p>
            <p>Paket {pkg.packageId}</p>
            {pkg.lastDispatchAt ? (
              <p>Son gönderim {formatIstanbulDateTime(pkg.lastDispatchAt)}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </motion.article>
  );
}
