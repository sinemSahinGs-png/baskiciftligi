"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import { TrendyolWorkspaceNav } from "@/components/admin/trendyol-workspace-nav";
import { invoiceFilterLabel } from "@/domain/invoices/labels";
import type {
  InvoiceQueueFilter,
  InvoiceQueueRow,
} from "@/domain/invoices/types";
import type { MuhasebeSnapshot } from "@/domain/workshop-stock/muhasebe";
import { cn } from "@/lib/utils";

type PeriodKey = "today" | "yesterday" | "this_month" | "last_month";
type MainTab = "satislar" | "faturalar";

const FATURALAR_TAB_QUERY = "tab=faturalar";

const PERIODS: Array<{ id: PeriodKey; label: string }> = [
  { id: "today", label: "Bugün" },
  { id: "yesterday", label: "Dün" },
  { id: "this_month", label: "Bu ay" },
  { id: "last_month", label: "Geçen ay" },
];

const INVOICE_FILTERS: InvoiceQueueFilter[] = [
  "kesilmemis",
  "all",
  "yukleme_bekliyor",
  "tamamlanan",
];

function money(value: number | null) {
  if (value == null) return "Veri yok";
  return `${value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`;
}

function formatOrderDate(iso: string) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString("tr-TR");
}

export function MuhasebeOceanGlass({
  initialTab = "satislar",
}: {
  initialTab?: MainTab;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [mainTab, setMainTabState] = useState<MainTab>(initialTab);
  const [period, setPeriod] = useState<PeriodKey>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<MuhasebeSnapshot | null>(null);
  const [invoiceFilter, setInvoiceFilter] = useState<InvoiceQueueFilter>("kesilmemis");
  const [invoices, setInvoices] = useState<InvoiceQueueRow[]>([]);
  const [invoiceCounts, setInvoiceCounts] = useState<Record<InvoiceQueueFilter, number>>({
    kesilmemis: 0,
    all: 0,
    yukleme_bekliyor: 0,
    tamamlanan: 0,
  });
  const [setupNote, setSetupNote] = useState<string | null>(null);
  const [activationSteps, setActivationSteps] = useState<string[]>([]);
  const [canPreviewBridge, setCanPreviewBridge] = useState(false);
  const [bridgeAllowApprove, setBridgeAllowApprove] = useState(false);
  const [bridgeLoggedIn, setBridgeLoggedIn] = useState(false);
  const [invoiceNote, setInvoiceNote] = useState<string | null>(null);
  const [robomLookupNote, setRobomLookupNote] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    code: string;
    message: string;
    draft?: {
      orderNumber: string;
      buyerName: string | null;
      amountTry: number | null;
      invoiceNumber: string | null;
      status: string;
      approveVisible: boolean;
      alreadyIssued: boolean;
      rowText?: string;
    } | null;
    comparison?: { buyerOk: boolean; amountOk: boolean; orderOk: boolean };
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [zipFrom, setZipFrom] = useState("");
  const [zipTo, setZipTo] = useState("");
  const cache = useMemo(() => new Map<string, MuhasebeSnapshot>(), []);

  const queryKey = useMemo(() => {
    if (from && to) return `range:${from}:${to}`;
    return period;
  }, [from, period, to]);

  const loadSales = useCallback(async () => {
    if (cache.has(queryKey)) {
      setData(cache.get(queryKey)!);
      setLoading(false);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams();
    if (from && to) {
      params.set("period", "range");
      params.set("from", `${from}T00:00:00.000Z`);
      params.set("to", `${to}T23:59:59.999Z`);
    } else {
      params.set("period", period);
    }
    const response = await fetch(`/api/admin/trendyol-muhasebe?${params}`, { cache: "no-store" });
    const json = (await response.json()) as MuhasebeSnapshot & { error?: string };
    if (!response.ok) throw new Error(json.error ?? "Muhasebe alınamadı.");
    cache.set(queryKey, json);
    setData(json);
    setLoading(false);
  }, [cache, from, period, queryKey, to]);

  const loadInvoices = useCallback(async (filter: InvoiceQueueFilter) => {
    setInvoicesLoading(true);
    const response = await fetch(
      `/api/admin/trendyol-faturalar?filter=${encodeURIComponent(filter)}`,
      { cache: "no-store" },
    );
    const json = (await response.json()) as {
      rows?: InvoiceQueueRow[];
      counts?: Record<InvoiceQueueFilter, number>;
      setupNote?: string;
      activationSteps?: string[];
      canPreviewViaUiBridge?: boolean;
      bridgeAllowApprove?: boolean;
      bridgeLoggedIn?: boolean;
      note?: string;
      robomLookupNote?: string | null;
      error?: string;
    };
    if (!response.ok) throw new Error(json.error ?? "Faturalar alınamadı.");
    setInvoices(json.rows ?? []);
    if (json.counts) setInvoiceCounts(json.counts);
    setSetupNote(json.setupNote ?? null);
    setActivationSteps(json.activationSteps ?? []);
    setCanPreviewBridge(Boolean(json.canPreviewViaUiBridge));
    setBridgeAllowApprove(Boolean(json.bridgeAllowApprove));
    setBridgeLoggedIn(Boolean(json.bridgeLoggedIn));
    setInvoiceNote(json.note ?? null);
    setRobomLookupNote(json.robomLookupNote ?? null);
    setInvoicesLoading(false);
  }, []);

  const setMainTab = useCallback(
    (tab: MainTab) => {
      setMainTabState(tab);
      const href =
        tab === "faturalar" ? `${pathname}?${FATURALAR_TAB_QUERY}` : pathname;
      // Querystring tab switch — not a typed App Router path.
      router.replace(href as never, { scroll: false });
    },
    [pathname, router],
  );

  useEffect(() => {
    setMainTabState(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadSales().catch((err: unknown) => {
      setLoading(false);
      setError(err instanceof Error ? err.message : "Yüklenemedi.");
    });
  }, [loadSales]);

  useEffect(() => {
    void loadInvoices("kesilmemis").catch(() => {
      /* badge prefetch — errors shown when Faturalar opens */
    });
  }, [loadInvoices]);

  useEffect(() => {
    if (mainTab !== "faturalar") return;
    void loadInvoices(invoiceFilter).catch((err: unknown) => {
      setInvoicesLoading(false);
      setError(err instanceof Error ? err.message : "Faturalar yüklenemedi.");
    });
  }, [invoiceFilter, loadInvoices, mainTab]);

  const review = invoices.find((row) => row.id === reviewId) ?? null;
  const maxUnits = Math.max(1, ...(data?.days.map((day) => day.unitCount) ?? [1]));
  const hasChart = (data?.days.length ?? 0) > 0;

  async function onRetryUpload(row: InvoiceQueueRow) {
    setBusyId(row.id);
    setError(null);
    setOk(null);
    try {
      const response = await fetch("/api/admin/trendyol-faturalar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retryUpload",
          orderNumber: row.orderNumber,
          packageId: row.packageId,
        }),
      });
      const json = (await response.json()) as { ok?: boolean; error?: string | null };
      if (!response.ok || !json.ok) {
        throw new Error(json.error ?? "Yükleme yeniden denenemedi.");
      }
      setOk("Trendyol yüklemesi doğrulandı.");
      await loadInvoices(invoiceFilter);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Yükleme başarısız.");
    } finally {
      setBusyId(null);
    }
  }

  function artifactHref(orderNumber: string, kind: "pdf" | "xml") {
    return `/api/admin/trendyol-faturalar/artifact?orderNumber=${encodeURIComponent(orderNumber)}&kind=${kind}`;
  }

  function onDownloadZip(includeXml: boolean) {
    setError(null);
    if (!zipFrom || !zipTo) {
      setError("ZIP için başlangıç ve bitiş tarihi seçin.");
      return;
    }
    const params = new URLSearchParams({
      zip: "1",
      from: `${zipFrom}T00:00:00.000Z`,
      to: `${zipTo}T23:59:59.999Z`,
      kind: includeXml ? "all" : "pdf",
    });
    window.location.href = `/api/admin/trendyol-faturalar/artifact?${params}`;
  }

  async function onOpenRobomSession() {
    setError(null);
    setOk(null);
    try {
      const response = await fetch("/api/admin/trendyol-faturalar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "openRobomSession" }),
      });
      const json = (await response.json()) as {
        message?: string;
        error?: string;
        loggedIn?: boolean;
      };
      if (!response.ok) throw new Error(json.error ?? "Oturum açılamadı.");
      setOk(json.message ?? "Robom profil penceresi açıldı — giriş yapın.");
      await loadInvoices(invoiceFilter);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Oturum açılamadı.");
    }
  }

  async function onPreviewIssue(row: InvoiceQueueRow) {
    setBusyId(row.id);
    setError(null);
    setOk(null);
    setPreview(null);
    setReviewId(row.id);
    try {
      const response = await fetch("/api/admin/trendyol-faturalar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview",
          orderNumber: row.orderNumber,
          buyerName: row.buyerName,
          amountTry: row.amountTry,
        }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        code?: string;
        message?: string;
        error?: string;
        draft?: {
          orderNumber: string;
          buyerName: string | null;
          amountTry: number | null;
          invoiceNumber: string | null;
          status: string;
          approveVisible: boolean;
          alreadyIssued: boolean;
          rowText?: string;
        } | null;
        comparison?: { buyerOk: boolean; amountOk: boolean; orderOk: boolean };
      };
      if (!response.ok && !json.draft) {
        throw new Error(json.message ?? json.error ?? "Taslak önizlenemedi.");
      }
      setPreview({
        code: json.code ?? (json.ok ? "PREVIEW_READY" : "ERROR"),
        message: json.message ?? json.error ?? "",
        draft: json.draft,
        comparison: json.comparison,
      });
      if (json.code === "PREVIEW_READY") {
        setOk("Taslak bulundu — önizleme hazır (henüz kesilmedi).");
      } else if (json.code === "ALREADY_ISSUED") {
        setOk(json.message ?? "Fatura zaten kesilmiş.");
      } else if (!json.ok) {
        setError(json.message ?? "Önizleme durdu.");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Önizleme başarısız.");
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmIssue(row: InvoiceQueueRow) {
    if (!bridgeAllowApprove) {
      setError(
        "Gerçek kesim kapalı. Önce önizlemeyi doğrulayın; kesim için `npm run robom:bridge:approve` ile köprüyü açın.",
      );
      return;
    }
    setBusyId(row.id);
    setError(null);
    setOk(null);
    try {
      const response = await fetch("/api/admin/trendyol-faturalar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "issue",
          confirm: true,
          viaUiBridge: true,
          orderNumber: row.orderNumber,
          packageId: row.packageId,
          packageIds: row.packageIds,
          buyerName: row.buyerName,
          orderDate: row.orderDate,
          amountTry: row.amountTry,
          trendyolInvoiceStatus: row.trendyolInvoiceStatus,
        }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        error?: string | null;
        code?: string;
        liveBlocked?: boolean;
        invoiceNumber?: string | null;
        robomStatus?: string | null;
        trendyolUploadStatus?: string | null;
      };
      if (!response.ok || !json.ok) {
        throw new Error(json.error ?? "Fatura kesilemedi.");
      }
      setOk(
        [
          `Robom: ${json.robomStatus ?? (json.code === "ISSUED" ? "Kesildi" : "Tamam")}`,
          `Fatura no: ${json.invoiceNumber ?? "görünmedi"}`,
          `Trendyol yükleme: ${json.trendyolUploadStatus ?? "ayrı doğrulanacak"}`,
        ].join(" · "),
      );
      setPreview(null);
      setReviewId(null);
      await loadInvoices(invoiceFilter);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Fatura kesilemedi.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ocean-glass ty-ocean-shell is-muhasebe">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="ocean-glass-bg"
        src="/images/admin/packing-ocean-glass-background.png"
        alt=""
      />
      <div className="ocean-glass-stage">
        <div className="ocean-glass-frame">
          <div className="ocean-glass-halo" aria-hidden />
          <div className="ocean-glass-bevel" aria-hidden />
          <div className="ocean-glass-static" aria-hidden />
          <section className="ocean-glass-console" aria-label="Muhasebe konsolu">
            <aside className="ocean-glass-nav">
              <TrendyolWorkspaceNav variant="hud" tone="cyan" compact hideBrand />
            </aside>
            <section className="ocean-glass-main ty-ocean-work">
              <header className="ocean-glass-head">
                <h1>Muhasebe</h1>
                <p className="ocean-glass-summary stock-muted">
                  {mainTab === "satislar" ? (data?.periodLabel ?? "") : "Faturalar"}
                </p>
              </header>

              <div className="stock-tabs" role="tablist" aria-label="Muhasebe sekmeleri">
                <button
                  type="button"
                  role="tab"
                  id="muhasebe-tab-satislar"
                  aria-selected={mainTab === "satislar"}
                  aria-controls="muhasebe-panel-satislar"
                  className={cn("stock-tab", mainTab === "satislar" && "is-active")}
                  onClick={() => setMainTab("satislar")}
                >
                  Satışlar
                </button>
                <button
                  type="button"
                  role="tab"
                  id="muhasebe-tab-faturalar"
                  aria-selected={mainTab === "faturalar"}
                  aria-controls="muhasebe-panel-faturalar"
                  className={cn("stock-tab", mainTab === "faturalar" && "is-active")}
                  onClick={() => setMainTab("faturalar")}
                >
                  Faturalar
                  {invoiceCounts.kesilmemis > 0 ? (
                    <span className="muh-badge">{invoiceCounts.kesilmemis}</span>
                  ) : null}
                </button>
              </div>

              {error ? <p className="stock-error">{error}</p> : null}
              {ok ? <p className="stock-ok">{ok}</p> : null}

              {mainTab === "satislar" ? (
                <div id="muhasebe-panel-satislar" role="tabpanel" aria-labelledby="muhasebe-tab-satislar">
                  <div className="muh-period-row">
                    {PERIODS.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        className={cn("muh-period", period === row.id && !from && "is-active")}
                        onClick={() => {
                          setFrom("");
                          setTo("");
                          setPeriod(row.id);
                        }}
                      >
                        {row.label}
                      </button>
                    ))}
                    <label className="muh-period" style={{ display: "inline-flex", gap: "0.35rem" }}>
                      Başlangıç
                      <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                    </label>
                    <label className="muh-period" style={{ display: "inline-flex", gap: "0.35rem" }}>
                      Bitiş
                      <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                    </label>
                  </div>

                  {loading && !data ? <p className="stock-muted">Yükleniyor…</p> : null}

                  {data ? (
                    <>
                      <div className="muh-grid">
                        <div className="muh-metric">
                          <span>Sipariş sayısı</span>
                          <strong>{data.totals.siparisSayisi}</strong>
                        </div>
                        <div className="muh-metric">
                          <span>Satılan adet</span>
                          <strong>{data.totals.satilanAdet}</strong>
                        </div>
                        <div className="muh-metric">
                          <span>Net satış / ciro</span>
                          <strong>{money(data.totals.netSatis)}</strong>
                        </div>
                        <div className="muh-metric">
                          <span>Brüt satış</span>
                          <strong>{money(data.totals.brutSatis)}</strong>
                        </div>
                        <div className="muh-metric">
                          <span>İptal</span>
                          <strong>{data.totals.iptal}</strong>
                        </div>
                      </div>

                      <details
                        className="muh-section"
                        open={sourceOpen}
                        onToggle={(e) => setSourceOpen((e.target as HTMLDetailsElement).open)}
                      >
                        <summary>Veri kaynağı</summary>
                        <ul className="mt-2">
                          <li>Satıcı indirimi: {money(data.totals.saticiIndirimi)}</li>
                          <li>İade: {money(data.totals.iade)}</li>
                          <li>Komisyon: {money(data.fees.komisyon)}</li>
                          <li>Net payout: {money(data.fees.netPayout)}</li>
                          <li>Filament maliyeti: {money(data.stockCosts.filamentTry)}</li>
                        </ul>
                      </details>

                      <section className="muh-section">
                        <h2>Günlük dağılım</h2>
                        {!hasChart ? (
                          <p className="stock-muted">Satır yok</p>
                        ) : (
                          <>
                            <div className="muh-chart" aria-hidden>
                              {data.days.map((day) => (
                                <div
                                  key={day.date}
                                  className="muh-bar"
                                  style={{
                                    height: `${Math.max(8, (day.unitCount / maxUnits) * 100)}%`,
                                  }}
                                  title={`${day.date}: ${day.unitCount}`}
                                />
                              ))}
                            </div>
                            <table className="muh-table">
                              <thead>
                                <tr>
                                  <th>Tarih</th>
                                  <th>Sipariş</th>
                                  <th>Adet</th>
                                </tr>
                              </thead>
                              <tbody>
                                {data.days.map((day) => (
                                  <tr key={day.date}>
                                    <td>{day.date}</td>
                                    <td>{day.orderCount}</td>
                                    <td>{day.unitCount}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </>
                        )}
                      </section>
                    </>
                  ) : null}
                </div>
              ) : (
                <div id="muhasebe-panel-faturalar" role="tabpanel" aria-labelledby="muhasebe-tab-faturalar">
                  <div className="muh-period-row" role="tablist" aria-label="Fatura filtreleri">
                    {INVOICE_FILTERS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={cn("muh-period", invoiceFilter === id && "is-active")}
                        onClick={() => {
                          setInvoiceFilter(id);
                          setReviewId(null);
                          setPreview(null);
                        }}
                      >
                        {invoiceFilterLabel(id)}
                        {id === "kesilmemis" ? ` (${invoiceCounts.kesilmemis})` : null}
                      </button>
                    ))}
                  </div>

                  {robomLookupNote ? (
                    <p
                      className={cn(
                        "mb-2",
                        /başarısız|atlandı|hata/i.test(robomLookupNote)
                          ? "stock-error"
                          : "stock-ok",
                      )}
                    >
                      {robomLookupNote}
                    </p>
                  ) : null}
                  <div className="muh-period-row mb-2">
                    <button type="button" className="stock-btn" onClick={() => void onOpenRobomSession()}>
                      Robom profilini aç
                    </button>
                    <span className="stock-muted">
                      Köprü: {canPreviewBridge ? "açık" : "kapalı"}
                      {" · "}
                      Oturum: {bridgeLoggedIn ? "girişli" : "bekleniyor"}
                      {" · "}
                      Kesim: {bridgeAllowApprove ? "izinli" : "önizleme-only"}
                    </span>
                  </div>

                  <div className="muh-period-row mb-2" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                    <label className="stock-muted">
                      ZIP başlangıç{" "}
                      <input
                        type="date"
                        value={zipFrom}
                        onChange={(event) => setZipFrom(event.target.value)}
                      />
                    </label>
                    <label className="stock-muted">
                      bitiş{" "}
                      <input
                        type="date"
                        value={zipTo}
                        onChange={(event) => setZipTo(event.target.value)}
                      />
                    </label>
                    <button type="button" className="stock-btn" onClick={() => onDownloadZip(false)}>
                      PDF ZIP indir
                    </button>
                    <button type="button" className="stock-btn" onClick={() => onDownloadZip(true)}>
                      PDF+XML ZIP
                    </button>
                  </div>

                  {invoicesLoading ? <p className="stock-muted">Faturalar yükleniyor…</p> : null}

                  <div className="stock-table">
                    <div
                      className="stock-cols"
                      style={{
                        gridTemplateColumns:
                          "minmax(9rem,1.2fr) 7rem 7rem 6rem 8rem minmax(8rem,1fr) 12rem",
                      }}
                    >
                      <span>Sipariş</span>
                      <span>Alıcı</span>
                      <span>Sipariş tarihi</span>
                      <span>Tutar</span>
                      <span>Durum</span>
                      <span>Fatura / hata</span>
                      <span>İşlem</span>
                    </div>
                    {invoices.length === 0 && !invoicesLoading ? (
                      <p className="stock-muted p-4">
                        {invoiceFilter === "kesilmemis"
                          ? "Kesilmemiş fatura yok."
                          : "Bu filtrede kayıt yok."}
                      </p>
                    ) : (
                      invoices.map((row) => (
                        <article
                          key={row.id}
                          className="stock-row"
                          style={{
                            gridTemplateColumns:
                              "minmax(9rem,1.2fr) 7rem 7rem 6rem 8rem minmax(8rem,1fr) 12rem",
                          }}
                        >
                          <div>
                            <strong>{row.orderNumber}</strong>
                            <p className="stock-muted">
                              {row.sourceLabel ? `${row.sourceLabel} · ` : null}
                              {row.packageIds.length > 1
                                ? `${row.packageIds.length} paket`
                                : row.packageId}
                            </p>
                          </div>
                          <p>{row.buyerName}</p>
                          <p>{formatOrderDate(row.orderDate)}</p>
                          <p>{money(row.amountTry)}</p>
                          <p>{row.statusLabel}</p>
                          <div>
                            <p>{row.invoiceNumber || "—"}</p>
                            {row.lastError ? (
                              <p className="stock-error" title={row.lastError}>
                                {row.lastError.length > 80
                                  ? `${row.lastError.slice(0, 80)}…`
                                  : row.lastError}
                              </p>
                            ) : null}
                          </div>
                          <div className="stock-ops" style={{ flexWrap: "wrap" }}>
                            {row.status === "kesilmemis" || row.status === "durum_dogrulanamadi" ? (
                              <button
                                type="button"
                                className="stock-btn is-primary"
                                disabled={busyId === row.id || !canPreviewBridge}
                                onClick={() => void onPreviewIssue(row)}
                              >
                                Fatura Kes
                              </button>
                            ) : null}
                            {row.canRetryUpload ? (
                              <button
                                type="button"
                                className="stock-btn"
                                disabled={busyId === row.id}
                                onClick={() => void onRetryUpload(row)}
                              >
                                Yüklemeyi tekrar dene
                              </button>
                            ) : null}
                            {row.canDownloadPdf ? (
                              <a className="stock-btn" href={artifactHref(row.orderNumber, "pdf")}>
                                PDF indir
                              </a>
                            ) : null}
                            {row.canDownloadXml ? (
                              <a className="stock-btn" href={artifactHref(row.orderNumber, "xml")}>
                                XML
                              </a>
                            ) : null}
                            {row.canOpenRobom ? (
                              <a
                                className="stock-btn"
                                href={row.robomUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Robom’da aç
                              </a>
                            ) : null}
                          </div>
                        </article>
                      ))
                    )}
                  </div>

                  {review ? (
                    <div className="muh-section mt-3">
                      <h2>Robom önizleme · {review.orderNumber}</h2>
                      <p className="stock-muted">
                        OCTO: {review.buyerName} · {money(review.amountTry)}
                      </p>
                      {preview ? (
                        <>
                          <p className="muh-note">
                            {preview.code}: {preview.message}
                          </p>
                          {preview.draft ? (
                            <ul className="mt-2">
                              <li>Robom alıcı: {preview.draft.buyerName ?? "—"}</li>
                              <li>Robom tutar: {money(preview.draft.amountTry)}</li>
                              <li>Durum: {preview.draft.status}</li>
                              <li>Fatura no: {preview.draft.invoiceNumber ?? "yok"}</li>
                              <li>
                                Onay düğmesi: {preview.draft.approveVisible ? "görünür" : "yok"}
                              </li>
                              {preview.draft.rowText ? (
                                <li className="stock-muted">{preview.draft.rowText}</li>
                              ) : null}
                            </ul>
                          ) : null}
                          {preview.comparison ? (
                            <p className="stock-muted mt-2">
                              Eşleşme — sipariş: {preview.comparison.orderOk ? "ok" : "hayır"} ·
                              alıcı: {preview.comparison.buyerOk ? "ok" : "hayır"} · tutar:{" "}
                              {preview.comparison.amountOk ? "ok" : "hayır"}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <p className="stock-muted">Önizleme yükleniyor veya henüz istenmedi.</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="stock-btn"
                          disabled={busyId === review.id || !canPreviewBridge}
                          onClick={() => void onPreviewIssue(review)}
                        >
                          Taslağı yeniden bul
                        </button>
                        {preview?.code === "PREVIEW_READY" && bridgeAllowApprove ? (
                          <button
                            type="button"
                            className="stock-btn is-primary"
                            disabled={busyId === review.id}
                            onClick={() => void onConfirmIssue(review)}
                          >
                            Robom’da bir kez onayla
                          </button>
                        ) : null}
                        {preview?.code === "PREVIEW_READY" && !bridgeAllowApprove ? (
                          <span className="stock-muted">
                            İlk test: önizleme tamam. Gerçek kesim için köprüyü approve modunda
                            açın ve tek siparişi onaylayın.
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="stock-btn"
                          onClick={() => {
                            setReviewId(null);
                            setPreview(null);
                          }}
                        >
                          Kapat
                        </button>
                      </div>
                      {!canPreviewBridge ? (
                        <ul className="muh-note mt-2">
                          {activationSteps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </section>
        </div>
      </div>
    </div>
  );
}
