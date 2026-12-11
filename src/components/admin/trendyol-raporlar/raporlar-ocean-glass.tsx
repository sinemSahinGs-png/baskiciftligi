"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  ChevronDown,
  RefreshCw,
  Upload,
  Zap,
} from "lucide-react";

import { SafeThumb } from "@/components/admin/trendyol-lobby/safe-thumb";
import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";
import type {
  RaporPeriodKind,
  RaporProductTier,
  RaporSnapshot,
} from "@/domain/trendyol/rapor";
import { viewBandLabel } from "@/domain/trendyol/rapor-signals";
import { hardAdminError } from "@/lib/admin/hard-admin-error";
import { cn } from "@/lib/utils";

import "@/styles/raporlar-ocean-glass.css";

const PERIODS: Array<{ id: RaporPeriodKind; label: string }> = [
  { id: "today", label: "Bugün" },
  { id: "last_7", label: "7 gün" },
  { id: "last_30", label: "30 gün" },
  { id: "this_month", label: "Bu ay" },
];

function clip(text: string, max = 72) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function tierLabel(tier: RaporProductTier) {
  switch (tier) {
    case "hot":
      return "HOT";
    case "rising":
      return "↑";
    case "steady":
      return "OK";
    case "soft":
      return "SOFT";
    case "cold":
      return "COLD";
  }
}

function trendClass(value: number | null) {
  if (value == null) return "";
  if (value > 0) return "is-up";
  if (value < 0) return "is-down";
  return "";
}

function trendText(value: number | null) {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}%`;
}

function priceActionLabel(action: string) {
  switch (action) {
    case "fix_cargo":
      return "⚠ 200+";
    case "raise":
      return "↑ YÜKSELT";
    case "cut":
      return "↓ İNDİR";
    case "anchor":
      return "◎ ÇAPA";
    default:
      return "TUT";
  }
}

function toneLabel(tone: string) {
  switch (tone) {
    case "opportunity":
      return "QUEST";
    case "risk":
      return "ALERT";
    case "ops":
      return "OPS";
    case "growth":
      return "BOOST";
    case "trust":
      return "TRUST";
    default:
      return tone.toUpperCase();
  }
}

function shortHeadline(text: string) {
  const cut = text.split(/[—–\-:]/)[0]?.trim() || text;
  return clip(cut, 42);
}

export function RaporlarOceanGlass() {
  const [period, setPeriod] = useState<RaporPeriodKind>("last_7");
  const [snapshot, setSnapshot] = useState<RaporSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openQuest, setOpenQuest] = useState<string | null>(null);
  const [funnelBusy, setFunnelBusy] = useState(false);
  const [funnelMsg, setFunnelMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (nextPeriod: RaporPeriodKind) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/trendyol-raporlar?period=${encodeURIComponent(nextPeriod)}`,
        { cache: "no-store" },
      );
      const json = (await response.json()) as RaporSnapshot & { error?: string };
      if (!response.ok) throw new Error(json.error ?? "Rapor alınamadı.");
      setSnapshot(json);
      setOpenQuest(json.expert.narratives[0]?.id ?? null);
    } catch (err) {
      setError(hardAdminError(err instanceof Error ? err.message : "Yüklenemedi."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

  const maxDayUnits = useMemo(
    () => Math.max(1, ...(snapshot?.days.map((day) => day.unitCount) ?? [1])),
    [snapshot?.days],
  );

  const quests = snapshot?.expert.narratives.slice(0, 6) ?? [];

  const uploadFunnel = useCallback(
    async (text: string) => {
      setFunnelBusy(true);
      setFunnelMsg(null);
      try {
        const response = await fetch("/api/admin/trendyol-raporlar/funnel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        const json = (await response.json()) as { error?: string; productCount?: number };
        if (!response.ok) throw new Error(json.error ?? "Yükleme başarısız.");
        setFunnelMsg(`${json.productCount ?? 0} SKU hunisi işlendi`);
        await load(period);
      } catch (err) {
        setFunnelMsg(err instanceof Error ? err.message : "Yükleme hatası");
      } finally {
        setFunnelBusy(false);
      }
    },
    [load, period],
  );

  return (
    <TrendyolOceanShell theme="stock" label="Raporlar" className="is-raporlar">
      <div className="raporlar-panel">
        <header className="raporlar-head">
          <div>
            <p className="raporlar-kicker">
              <Zap className="size-3.5" aria-hidden />
              QUEST BOARD
            </p>
            <h1>Rapor Arena</h1>
            <p className="raporlar-lead">Buybox · 200₺ kargo · yılbaşı · panel hunisi</p>
          </div>
          <div className="raporlar-actions">
            <div className="raporlar-periods" role="tablist" aria-label="Dönem">
              {PERIODS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={period === item.id}
                  className={cn("raporlar-period", period === item.id && "is-active")}
                  onClick={() => setPeriod(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="raporlar-refresh"
              disabled={loading}
              onClick={() => void load(period)}
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden />
              Sync
            </button>
          </div>
        </header>

        {error ? <p className="ocean-glass-error">{error}</p> : null}

        {snapshot ? (
          <>
            {snapshot.buybox ? (
              <section className="raporlar-buybox" aria-label="Buybox bildirimleri">
                <div className="raporlar-buybox-head">
                  <h2>Rakip satıcılar</h2>
                  <span>
                    {snapshot.buybox.multiSellerCount ?? 0} çok satıcılı ·{" "}
                    {snapshot.buybox.lostCount} dışarıda
                  </span>
                </div>
                {snapshot.buybox.alerts.length === 0 ? (
                  <p className="raporlar-buybox-ok">
                    {snapshot.buybox.note || "Başka satıcılı ürün yok."}
                  </p>
                ) : (
                  <div className="raporlar-buybox-list">
                    {snapshot.buybox.alerts.slice(0, 24).map((alert) => (
                      <article
                        key={alert.id}
                        className={cn("raporlar-buybox-alert", `is-${alert.kind}`)}
                      >
                        <span className="raporlar-buybox-kind">
                          {alert.kind === "lost"
                            ? "KAYBETTİN"
                            : alert.kind === "still_out"
                              ? "RAKİP ÖNDE"
                              : alert.kind === "won"
                                ? "SENDE + RAKİP"
                                : "RAKİP VAR"}
                        </span>
                        <strong>{clip(alert.headline, 56)}</strong>
                        <em>{clip(alert.detail, 100)}</em>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            <section className="raporlar-hud" aria-label="Skor">
              <div className="raporlar-xp">
                <div
                  className="raporlar-xp-ring"
                  style={{ ["--xp" as string]: snapshot.expert.progressScore }}
                >
                  <strong>{snapshot.expert.progressScore}</strong>
                  <span>XP</span>
                </div>
                <div className="raporlar-xp-copy">
                  <em>{snapshot.expert.progressLabel}</em>
                  <p>
                    {snapshot.totals.siparisSayisi} sipariş · {snapshot.totals.satilanAdet} adet ·{" "}
                    {trendText(snapshot.totals.unitTrendPct)} · {snapshot.season.phaseLabel}
                  </p>
                  <div className="raporlar-progress-bar" aria-hidden>
                    <i style={{ width: `${snapshot.expert.progressScore}%` }} />
                  </div>
                </div>
              </div>
              <div className="raporlar-kpis">
                <article className="raporlar-kpi" style={{ ["--i" as string]: 0 }}>
                  <span>Sipariş</span>
                  <strong>{snapshot.totals.siparisSayisi}</strong>
                  <em className={trendClass(snapshot.totals.orderTrendPct)}>
                    {trendText(snapshot.totals.orderTrendPct)}
                  </em>
                </article>
                <article className="raporlar-kpi" style={{ ["--i" as string]: 1 }}>
                  <span>Adet</span>
                  <strong>{snapshot.totals.satilanAdet}</strong>
                  <em className={trendClass(snapshot.totals.unitTrendPct)}>
                    {trendText(snapshot.totals.unitTrendPct)}
                  </em>
                </article>
                <article className="raporlar-kpi" style={{ ["--i" as string]: 2 }}>
                  <span>Yılbaşı %</span>
                  <strong>{snapshot.season.seasonalSharePct}</strong>
                  <em>{snapshot.season.phaseLabel}</em>
                </article>
                <article className="raporlar-kpi" style={{ ["--i" as string]: 3 }}>
                  <span>Panel huni</span>
                  <strong>
                    {snapshot.funnel.source === "panel-excel"
                      ? snapshot.funnel.productCount
                      : "—"}
                  </strong>
                  <em>
                    {snapshot.funnel.source === "panel-excel"
                      ? `${snapshot.funnel.totals.addToCart} sepet`
                      : "Excel yok"}
                  </em>
                </article>
              </div>
            </section>

            <section className="raporlar-card raporlar-funnel-upload" aria-label="Panel hunisi">
              <div className="raporlar-card-head">
                <Upload className="size-4" aria-hidden />
                <h2>Favori & Görüntülenme</h2>
                <span>
                  {snapshot.funnel.source === "panel-excel" ? "bağlı" : "gerekli"}
                </span>
              </div>
              <p className="raporlar-note">
                partner.trendyol.com → Rapor → Favori & Görüntülenme → Excel indir → CSV kaydet
                veya tabloyu yapıştır. API’de bu veri yok.
              </p>
              <div className="raporlar-upload-row">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void file.text().then((text) => uploadFunnel(text));
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="raporlar-refresh"
                  disabled={funnelBusy}
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="size-4" aria-hidden />
                  CSV yükle
                </button>
                <button
                  type="button"
                  className="raporlar-period"
                  disabled={funnelBusy}
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText();
                      if (!text.trim()) {
                        setFunnelMsg("Pano boş — Excel’den kopyala.");
                        return;
                      }
                      await uploadFunnel(text);
                    } catch {
                      setFunnelMsg("Panoya erişilemedi — CSV yükle.");
                    }
                  }}
                >
                  Yapıştır
                </button>
                {funnelMsg ? <em className="raporlar-funnel-msg">{funnelMsg}</em> : null}
              </div>
              {snapshot.funnel.insights.length > 0 ? (
                <div className="raporlar-chip-list" style={{ marginTop: "0.65rem" }}>
                  {snapshot.funnel.insights.slice(0, 6).map((row) => (
                    <article key={`${row.kind}-${row.barcode}`} className="raporlar-chip">
                      <div className="raporlar-chip-row">
                        <strong>{clip(row.productName, 28)}</strong>
                        <span className="raporlar-vis-band">{row.kind}</span>
                      </div>
                      <em>{clip(row.detail, 70)}</em>
                    </article>
                  ))}
                </div>
              ) : null}
            </section>

            <section className="raporlar-card raporlar-quests" aria-label="Görevler">
              <div className="raporlar-card-head">
                <ChartNoAxesCombined className="size-4" aria-hidden />
                <h2>Görevler</h2>
                <span>{quests.length} aktif</span>
              </div>
              <div className="raporlar-quest-grid">
                {quests.map((item, index) => {
                  const open = openQuest === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={cn("raporlar-quest", `is-${item.tone}`, open && "is-open")}
                      style={{ ["--i" as string]: index }}
                      onClick={() => setOpenQuest(open ? null : item.id)}
                    >
                      <div className="raporlar-quest-top">
                        <span className="raporlar-badge">{toneLabel(item.tone)}</span>
                        <em>
                          {item.impact} · {item.horizonDays}g
                        </em>
                        <ChevronDown className="raporlar-quest-chev" aria-hidden />
                      </div>
                      <strong>{shortHeadline(item.headline)}</strong>
                      <p>{clip(item.thesis, 88)}</p>
                      {open ? (
                        <ul className="raporlar-quest-moves">
                          {item.moves.slice(0, 3).map((step) => (
                            <li key={`${item.id}-${step.step}`}>
                              <b>{step.step}</b>
                              <span>{clip(step.title, 48)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="raporlar-quest-hint">Dokun → 3 adım</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="raporlar-grid raporlar-grid-3">
              <section className="raporlar-card" aria-label="Fiyat">
                <div className="raporlar-card-head">
                  <h2>Barem · 200₺</h2>
                  <span>{snapshot.pricing.length}</span>
                </div>
                {snapshot.pricing.length === 0 ? (
                  <p className="raporlar-note">Aksiyon yok</p>
                ) : (
                  <div className="raporlar-chip-list">
                    {snapshot.pricing.slice(0, 10).map((row) => (
                      <article key={`${row.barcode}-${row.action}`} className="raporlar-chip">
                        <div className="raporlar-chip-row">
                          <strong>{clip(row.productName, 22)}</strong>
                          <span className={cn("raporlar-price-action", `is-${row.action}`)}>
                            {priceActionLabel(row.action)}
                          </span>
                        </div>
                        <em>
                          {row.saleTry}→{row.suggestedSaleTry}₺ · {row.baremCode}
                          {row.campaignTrap ? " · tuzak" : ""}
                        </em>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="raporlar-card" aria-label="Sezon">
                <div className="raporlar-card-head">
                  <h2>Sezon</h2>
                  <span className={cn("raporlar-pill", `is-${snapshot.season.phase}`)}>
                    {snapshot.season.phaseLabel}
                  </span>
                </div>
                <p className="raporlar-termin-head">{clip(snapshot.season.headline, 52)}</p>
                <p className="raporlar-note">{clip(snapshot.season.detail, 100)}</p>
                <ul className="raporlar-quest-moves is-static">
                  {snapshot.season.steps.map((step) => (
                    <li key={`season-${step.step}`}>
                      <b>{step.step}</b>
                      <span>{clip(step.title, 44)}</span>
                    </li>
                  ))}
                </ul>
                <div className="raporlar-chip-list" style={{ marginTop: "0.55rem" }}>
                  {snapshot.season.addIdeas.slice(0, 3).map((idea) => (
                    <article key={idea} className="raporlar-chip">
                      <em>{clip(idea, 90)}</em>
                    </article>
                  ))}
                </div>
                {snapshot.season.seasonalProducts.filter((p) => p.tag === "yilbasi").length > 0 ? (
                  <div className="raporlar-chip-list" style={{ marginTop: "0.45rem" }}>
                    {snapshot.season.seasonalProducts
                      .filter((p) => p.tag === "yilbasi")
                      .slice(0, 5)
                      .map((row) => (
                        <article key={row.barcode || row.productName} className="raporlar-chip">
                          <div className="raporlar-chip-row">
                            <strong>{clip(row.productName, 22)}</strong>
                            <span className="raporlar-vis-band">{row.risk}</span>
                          </div>
                          <em>
                            {row.unitCount} adet
                            {row.stockQty != null ? ` · stok ${row.stockQty}` : ""}
                          </em>
                        </article>
                      ))}
                  </div>
                ) : null}
              </section>

              <section className="raporlar-card" aria-label="Termin">
                <div className="raporlar-card-head">
                  <h2>Termin</h2>
                  <span className={cn("raporlar-pill", `is-${snapshot.termin.action}`)}>
                    {snapshot.termin.action}
                  </span>
                </div>
                <p className="raporlar-termin-head">{clip(snapshot.termin.headline, 48)}</p>
                <div className="raporlar-termin-kpis">
                  <span>
                    Geç <b>{snapshot.termin.overdue}</b>
                  </span>
                  <span>
                    Dar <b>{snapshot.termin.tight}</b>
                  </span>
                  <span>
                    Hedef{" "}
                    <b>
                      {snapshot.termin.recommendPromisedHours != null
                        ? `${snapshot.termin.recommendPromisedHours}sa`
                        : "—"}
                    </b>
                  </span>
                </div>
                <ul className="raporlar-quest-moves is-static">
                  {snapshot.termin.steps.slice(0, 3).map((step) => (
                    <li key={`termin-${step.step}`}>
                      <b>{step.step}</b>
                      <span>{clip(step.title, 44)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="raporlar-grid">
              <section className="raporlar-card" aria-label="Ürünler">
                <div className="raporlar-card-head">
                  <h2>Leaderboard</h2>
                  <span>top {Math.min(16, snapshot.products.length)}</span>
                </div>
                {snapshot.products.length === 0 ? (
                  <p className="raporlar-note">Satış yok</p>
                ) : (
                  <div className="raporlar-product-list">
                    {snapshot.products.slice(0, 16).map((row, index) => (
                      <article
                        key={row.key}
                        className="raporlar-product"
                        style={{ ["--i" as string]: index }}
                      >
                        <SafeThumb src={row.imageUrl} className="raporlar-thumb" />
                        <div className="raporlar-product-copy">
                          <strong>
                            {clip(row.shortName, 28)}
                            {row.color ? ` · ${clip(row.color, 12)}` : ""}
                          </strong>
                          <p>
                            %{row.sharePct.toFixed(0)} · {row.unitsPerDay}/g
                            {row.saleTry != null ? ` · ${row.saleTry}₺` : ""}
                            {row.listTry != null &&
                            row.saleTry != null &&
                            row.listTry > row.saleTry
                              ? ` (liste ${row.listTry})`
                              : ""}
                            {row.trendPct != null ? ` · ${trendText(row.trendPct)}` : ""}
                          </p>
                          <span className={cn("raporlar-tier", `is-${row.tier}`)}>
                            {tierLabel(row.tier)}
                          </span>
                        </div>
                        <div className="raporlar-product-stats">
                          <strong>{row.unitCount}</strong>
                          <span>adet</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <aside className="raporlar-card" aria-label="Haftalık plan">
                <div className="raporlar-card-head">
                  <h2>Hafta</h2>
                </div>
                <div className="raporlar-week">
                  {snapshot.expert.weeklyPlan.map((day) => (
                    <div key={day.day} className="raporlar-week-row">
                      <strong>{day.day}</strong>
                      <em>{clip(day.focus, 36)}</em>
                    </div>
                  ))}
                </div>
                <div className="raporlar-card-head" style={{ marginTop: "0.85rem" }}>
                  <h2>Radar</h2>
                </div>
                <div className="raporlar-chip-list">
                  {snapshot.visibility.slice(0, 6).map((row) => (
                    <article key={row.barcode || row.productName} className="raporlar-chip">
                      <div className="raporlar-chip-row">
                        <strong>{clip(row.productName, 22)}</strong>
                        <span className="raporlar-vis-band">{viewBandLabel(row.viewBand)}</span>
                      </div>
                      <em>skor {row.visibilityScore}</em>
                    </article>
                  ))}
                </div>
              </aside>
            </div>

            <section className="raporlar-card" aria-label="Günlük">
              <div className="raporlar-card-head">
                <h2>Ritim</h2>
              </div>
              {snapshot.days.length === 0 ? (
                <p className="raporlar-note">Veri yok</p>
              ) : (
                <div className="raporlar-days">
                  {snapshot.days.map((day) => (
                    <div key={day.date} className="raporlar-day">
                      <span>{day.date.slice(5)}</span>
                      <div className="raporlar-day-bar" aria-hidden>
                        <i style={{ width: `${(day.unitCount / maxDayUnits) * 100}%` }} />
                      </div>
                      <strong>
                        {day.unitCount} · {day.orderCount}s
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : loading ? (
          <p className="raporlar-note raporlar-loading">Arena yükleniyor…</p>
        ) : null}
      </div>
    </TrendyolOceanShell>
  );
}
