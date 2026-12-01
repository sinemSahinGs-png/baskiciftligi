"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Minus,
  Package,
  Plus,
  Search,
  Layers3,
  Box,
} from "lucide-react";

import { SafeThumb } from "@/components/admin/trendyol-lobby/safe-thumb";
import { TrendyolWorkspaceNav } from "@/components/admin/trendyol-workspace-nav";
import {
  calculateRemainingAmount,
  november26SampleBreakdown,
  projectedRemainingFromTurnover,
  resolveShippingTl,
  roundMoney,
} from "@/domain/workshop-stock/costing";
import type { RecipeAlert } from "@/domain/workshop-stock/auto-match";
import { recipeReferenceFilamentCost, recipeStatusLabel } from "@/domain/workshop-stock/import-recipes";
import {
  filterCatalogRows,
  type CatalogVariantRow,
  type InventoryFilter,
} from "@/domain/workshop-stock/inventory";
import {
  filamentAvailableGrams,
  filamentCapacityGrams,
  filamentFillPercent,
  formatGramsTr,
  recipeAllowsAutoDeduct,
  recipeComplete,
  suggestedPackLines,
} from "@/domain/workshop-stock/logic";
import { filamentDisplayName } from "@/domain/workshop-stock/shop-filaments";
import type { PrintReconcileReport } from "@/domain/workshop-stock/today-print-reconcile";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import type {
  FilamentForecast,
  RailAlert,
  RecipeImportReport,
  SalesWindowMeta,
  ShortageAlert,
  WorkshopStockState,
} from "@/domain/workshop-stock/types";
import { cn } from "@/lib/utils";

type Tab = "products" | "filament" | "packaging";

type Snapshot = {
  stock: WorkshopStockState;
  packages: PrepCard[];
  alerts: ShortageAlert[];
  products: CatalogVariantRow[];
  forecasts: FilamentForecast[];
  railAlerts: RailAlert[];
  salesMeta: SalesWindowMeta;
  importReport?: RecipeImportReport;
  recipeAlerts?: RecipeAlert[];
  printReconcile?: PrintReconcileReport | null;
  error?: string;
};

function spoolColor(hex: string, name: string) {
  if (hex.trim()) return hex;
  const key = name.toLocaleLowerCase("tr-TR");
  if (key.includes("siyah") || key.includes("black")) return "#1a1a1a";
  if (key.includes("beyaz") || key.includes("white")) return "#f4f7f7";
  if (key.includes("haki") || key.includes("yeşil") || key.includes("green")) return "#6b7a3a";
  return "#5defff";
}

export function StockOceanGlass() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("products");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InventoryFilter>("all");
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [reconcileOpen, setReconcileOpen] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/workshop-stock", { cache: "no-store" });
    const json = (await response.json()) as Snapshot;
    if (!response.ok) throw new Error(json.error ?? "Stok alınamadı.");
    setData(json);
    setError(json.error ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => {
      setLoading(false);
      setError(err instanceof Error ? err.message : "Yüklenemedi.");
    });
    const timer = window.setInterval(() => {
      void load().catch(() => undefined);
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function post(body: Record<string, unknown>, success = "Kaydedildi.") {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const response = await fetch("/api/admin/workshop-stock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as Snapshot;
      if (!response.ok) throw new Error(json.error ?? "Kaydedilemedi.");
      setData(json);
      setOk(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  const products = useMemo(() => {
    const rows = filterCatalogRows(data?.products ?? [], filter, query);
    return [...rows].sort((a, b) => {
      const sa = a.sales30d ?? -1;
      const sb = b.sales30d ?? -1;
      if (sb !== sa) return sb - sa;
      return a.name.localeCompare(b.name, "tr");
    });
  }, [data?.products, filter, query]);
  const recipeAlertCount = data?.recipeAlerts?.length ?? 0;
  const stock = data?.stock;
  const detail = products.find((row) => row.variantKey === detailKey) ?? null;

  return (
    <div className="ocean-glass ty-ocean-shell is-stock">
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
          <div className="ocean-glass-travel" aria-hidden>
            <span className="is-top" />
            <span className="is-bottom" />
          </div>

          <section className="ocean-glass-console" aria-label="Stok konsolu">
            <aside className="ocean-glass-nav">
              <TrendyolWorkspaceNav variant="hud" tone="green" compact hideBrand />
            </aside>

            <section className="ocean-glass-main">
              <header className="ocean-glass-head">
                <h1>Stok</h1>
              </header>

              <div className="stock-tabs" role="tablist" aria-label="Stok sekmeleri">
                {(
                  [
                    ["products", "Ürünler", Package],
                    ["filament", "Filament", Layers3],
                    ["packaging", "Ambalaj", Box],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    className={cn("stock-tab", tab === id && "is-active")}
                    onClick={() => setTab(id)}
                  >
                    <Icon className="mr-1.5 inline size-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>

              {error ? <p className="stock-error">{error}</p> : null}
              {ok ? <p className="stock-ok">{ok}</p> : null}

              {tab === "products" ? (
                <>
                  <div className="stock-toolbar">
                    <label className="relative flex min-w-0 flex-1 items-center">
                      <Search className="pointer-events-none absolute left-3 size-4 text-[#adc6cb]" />
                      <input
                        className="stock-search"
                        style={{ paddingLeft: "2.35rem" }}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Ürün, varyant, barkod veya SKU"
                        aria-label="Stok ara"
                      />
                    </label>
                    <select
                      className="stock-filter"
                      value={filter}
                      onChange={(event) => setFilter(event.target.value as InventoryFilter)}
                      aria-label="Filtre"
                    >
                      <option value="all">Tümü</option>
                      <option value="out">Stokta yok</option>
                      <option value="produce">Üretim gerekli</option>
                      <option value="recipe">Reçete eksik</option>
                    </select>
                    {recipeAlertCount > 0 ? (
                      <button
                        type="button"
                        className="stock-alert-summary-btn"
                        aria-expanded={alertsOpen}
                        onClick={() => {
                          setAlertsOpen((open) => !open);
                          setReconcileOpen(false);
                        }}
                      >
                        Reçete uyarıları · {recipeAlertCount}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="stock-btn"
                      aria-expanded={reconcileOpen}
                      onClick={() => {
                        setReconcileOpen((open) => !open);
                        setAlertsOpen(false);
                      }}
                    >
                      Stok hareketleri
                    </button>
                  </div>

                  {alertsOpen ? (
                    <div className="stock-drawer">
                      <ul className="stock-alert-list">
                        {(data?.recipeAlerts ?? []).map((alert) => (
                          <li key={alert.id} className="stock-alert-item">
                            <div>
                              <strong>{alert.label}</strong>
                              <p className="stock-muted">
                                {alert.statusLabel}
                                {alert.variantKey ? ` · ${alert.variantKey}` : ""}
                              </p>
                              <p className="stock-muted">{alert.detail}</p>
                              <p>{alert.nextAction}</p>
                            </div>
                            {alert.variantKey ? (
                              <button
                                type="button"
                                className="stock-btn"
                                onClick={() => {
                                  setDetailKey(alert.variantKey);
                                  setAlertsOpen(false);
                                }}
                              >
                                Üründe düzelt
                              </button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="stock-btn"
                          disabled={busy}
                          onClick={() =>
                            void post({ action: "autoMatchRecipes" }, "Otomatik eşleşme çalıştırıldı.")
                          }
                        >
                          Otomatik eşleştir
                        </button>
                        <button
                          type="button"
                          className="stock-btn"
                          disabled={busy}
                          onClick={() => void post({ action: "importRecipes" }, "Reçete paketi yenilendi.")}
                        >
                          Reçete paketini yeniden uygula
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {reconcileOpen ? (
                    <div className="stock-drawer">
                      <p className="font-semibold">Bugünkü baskı mutabakatı</p>
                      {data?.printReconcile?.openingConflict ? (
                        <div className="mt-2 space-y-2">
                          <p className="stock-error">
                            Bu baskılar açılış sayımından önce mi sonra mı yapıldı?
                          </p>
                          <p className="stock-muted">{data.printReconcile.openingConflictReason}</p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="stock-btn is-primary"
                              disabled={busy}
                              onClick={() =>
                                void post(
                                  {
                                    action: "reconcileTodayPrints",
                                    openingBaseline: "before_prints",
                                  },
                                  "Açılış baskılardan önce · düşüm uygulandı.",
                                )
                              }
                            >
                              Önce baskı · düş
                            </button>
                            <button
                              type="button"
                              className="stock-btn"
                              disabled={busy}
                              onClick={() =>
                                void post(
                                  {
                                    action: "reconcileTodayPrints",
                                    openingBaseline: "after_prints",
                                  },
                                  "Açılış baskılardan sonra · ikinci düşüm yok.",
                                )
                              }
                            >
                              Sonra sayım · yansımış
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {data?.printReconcile ? (
                        <>
                          <p className="mt-2">
                            {data.printReconcile.istanbulDate} · {data.printReconcile.packageCount} paket ·{" "}
                            {data.printReconcile.processed} işlendi · {data.printReconcile.pending} bekliyor
                          </p>
                          <ul className="mt-2 space-y-1">
                            {data.printReconcile.lines.map((line) => (
                              <li key={line.key} className="stock-muted">
                                {line.status} · {line.name} · {line.quantity} · {line.reason}
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="stock-btn is-primary mt-2"
                          disabled={busy}
                          onClick={() =>
                            void post(
                              { action: "reconcileTodayPrints" },
                              "Bugünkü baskı mutabakatı kaydedildi.",
                            )
                          }
                        >
                          Mutabakatı çalıştır
                        </button>
                      )}
                    </div>
                  ) : null}

                  <div className="stock-table is-simple stock-pack-table">
                    <div className="stock-cols" aria-hidden>
                      <span>Ürün</span>
                      <span>Elde / Hedef</span>
                      <span>Parça</span>
                      <span>İşlem</span>
                    </div>
                    <div className="stock-pack-list">
                      {loading ? (
                        <p className="stock-muted p-4">Ürünler yükleniyor…</p>
                      ) : products.length === 0 ? (
                        <p className="stock-muted p-4">Ürün yok</p>
                      ) : (
                        products.map((row) => {
                          const title = row.variantLabel
                            ? `${row.name} · ${row.variantLabel}`
                            : row.name;
                          const target = Math.max(row.demand, row.physical);
                          const fill =
                            target > 0
                              ? Math.min(100, Math.round((row.physical / target) * 100))
                              : row.physical > 0
                                ? 100
                                : 0;
                          const complete = row.demand > 0 && row.physical >= row.demand;
                          return (
                            <article
                              key={row.variantKey}
                              className={cn(
                                "stock-pack-row",
                                detail?.variantKey === row.variantKey && "is-selected",
                                complete && "is-complete",
                              )}
                            >
                              <div className="stock-product">
                                <SafeThumb src={row.imageUrl} className="stock-thumb" />
                                <div className="stock-copy">
                                  <button
                                    type="button"
                                    className="text-left"
                                    onClick={() =>
                                      setDetailKey((key) =>
                                        key === row.variantKey ? null : row.variantKey,
                                      )
                                    }
                                  >
                                    <strong>{title}</strong>
                                  </button>
                                  {row.productionNeeded ? <em>{row.shortage} eksik</em> : null}
                                </div>
                              </div>

                              <div className="stock-meter-block">
                                <strong>
                                  {row.physical}
                                  {row.demand > 0 ? ` / ${row.demand}` : ""}
                                </strong>
                                <div className="stock-pack-bar" aria-hidden>
                                  <span style={{ width: `${fill}%` }} />
                                </div>
                              </div>

                              <div className="stock-part-stack">
                                {row.isDual && row.parts.length >= 2 ? (
                                  row.parts.map((part) => (
                                    <div key={part.id} className="stock-part-row">
                                      <span>{part.colorHint || part.label}</span>
                                      <strong>{part.stock}</strong>
                                      <button
                                        type="button"
                                        className="stock-step"
                                        disabled={busy || part.stock <= 0}
                                        aria-label={`${part.label} azalt`}
                                        onClick={() =>
                                          void post(
                                            {
                                              action: "partStock",
                                              variantKey: row.variantKey,
                                              componentId: part.id,
                                              delta: -1,
                                            },
                                            "Parça güncellendi.",
                                          )
                                        }
                                      >
                                        <Minus className="size-3.5" strokeWidth={2.6} />
                                      </button>
                                      <button
                                        type="button"
                                        className="stock-step"
                                        disabled={busy}
                                        aria-label={`${part.label} artır`}
                                        onClick={() =>
                                          void post(
                                            {
                                              action: "partStock",
                                              variantKey: row.variantKey,
                                              componentId: part.id,
                                              delta: 1,
                                            },
                                            "Parça güncellendi.",
                                          )
                                        }
                                      >
                                        <Plus className="size-3.5" strokeWidth={2.6} />
                                      </button>
                                    </div>
                                  ))
                                ) : (
                                  <span className="stock-muted">—</span>
                                )}
                              </div>

                              <div className="stock-ops">
                                {!row.isDual ? (
                                  <>
                                    <button
                                      type="button"
                                      className="stock-step"
                                      disabled={busy || row.physical <= 0}
                                      aria-label={`${row.name} stok azalt`}
                                      onClick={() =>
                                        void post(
                                          {
                                            action: "finished",
                                            variantKey: row.variantKey,
                                            mode: "delta",
                                            quantity: -1,
                                          },
                                          "Stok güncellendi.",
                                        )
                                      }
                                    >
                                      <Minus className="size-4" strokeWidth={2.6} />
                                    </button>
                                    <button
                                      type="button"
                                      className="stock-step"
                                      disabled={busy}
                                      aria-label={`${row.name} stok artır`}
                                      onClick={() =>
                                        void post(
                                          {
                                            action: "finished",
                                            variantKey: row.variantKey,
                                            mode: "delta",
                                            quantity: 1,
                                          },
                                          "Stok güncellendi.",
                                        )
                                      }
                                    >
                                      <Plus className="size-4" strokeWidth={2.6} />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className="stock-step"
                                      disabled={busy || row.physical <= 0}
                                      aria-label={`${row.name} bitmiş stok azalt`}
                                      onClick={() =>
                                        void post(
                                          {
                                            action: "finished",
                                            variantKey: row.variantKey,
                                            mode: "delta",
                                            quantity: -1,
                                          },
                                          "Stok güncellendi.",
                                        )
                                      }
                                    >
                                      <Minus className="size-4" strokeWidth={2.6} />
                                    </button>
                                    <span className="stock-muted">bitmiş</span>
                                  </>
                                )}
                              </div>

                              {detail?.variantKey === row.variantKey ? (
                                <ProductDetail
                                  row={row}
                                  stock={stock}
                                  busy={busy}
                                  onSave={(payload, message) => void post(payload, message)}
                                />
                              ) : null}
                            </article>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              ) : null}

              {tab === "filament" ? (
                <FilamentPanel
                  stock={stock}
                  forecasts={data?.forecasts ?? []}
                  busy={busy}
                  onSave={(payload, message) => void post(payload, message)}
                />
              ) : null}

              {tab === "packaging" ? (
                <PackagingPanel
                  stock={stock}
                  packages={data?.packages ?? []}
                  products={data?.products ?? []}
                  busy={busy}
                  onSave={(payload, message) => void post(payload, message)}
                />
              ) : null}
            </section>

            <aside className="stock-rail" aria-label="Malzeme özeti">
              <section className="stock-rail-card">
                <h2>Filament</h2>
                {(stock?.filaments ?? []).length === 0 ? (
                  <p className="stock-muted">Filament kaydı yok.</p>
                ) : (
                  (stock?.filaments ?? []).map((item) => {
                    const available = filamentAvailableGrams(item);
                    const capacity = filamentCapacityGrams(item);
                    const percent = filamentFillPercent(item);
                    const forecast = data?.forecasts.find((row) => row.filamentId === item.id);
                    const fill = spoolColor(item.colorHex, item.colorName);
                    return (
                      <div key={item.id} className="stock-filament-row">
                        {item.imagePath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            className="stock-spool is-photo"
                            src={item.imagePath}
                            alt=""
                            aria-hidden
                          />
                        ) : (
                          <span
                            className="stock-spool"
                            style={{
                              background: fill,
                              boxShadow:
                                fill === "#1a1a1a" || fill === "#111111"
                                  ? "inset 0 0 0 2px rgb(255 255 255 / 0.35)"
                                  : undefined,
                            }}
                            aria-hidden
                          />
                        )}
                        <div className="stock-filament-meta">
                          <strong>
                            {filamentDisplayName(item)}
                            {percent != null ? ` · %${percent}` : ""}
                          </strong>
                          <span>
                            {formatGramsTr(available)}
                            {capacity != null ? ` / ${formatGramsTr(capacity)} g` : " g"}
                          </span>
                          <div className="stock-meter" aria-hidden>
                            <span
                              style={{
                                width: `${percent ?? 0}%`,
                                background: fill,
                              }}
                            />
                          </div>
                          <span>
                            {forecast?.daysLeft != null
                              ? `Tahmini ${forecast.daysLeft} gün`
                              : "Tahmini süre için satış/reçete gerekir"}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>

              <section className="stock-rail-card">
                <h2>Uyarılar</h2>
                {(data?.railAlerts ?? []).length === 0 ? (
                  <p className="stock-muted">Aktif uyarı yok.</p>
                ) : (
                  (data?.railAlerts ?? []).map((alert) => (
                    <p
                      key={alert.id}
                      className={cn("stock-alert", alert.tone === "coral" && "is-coral")}
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>{alert.text}</span>
                    </p>
                  ))
                )}
              </section>

              <section className="stock-rail-card">
                <h2>Ambalaj</h2>
                {(stock?.supplies ?? []).length === 0 ? (
                  <p className="stock-muted">Ambalaj kaydı yok.</p>
                ) : (
                  (stock?.supplies ?? []).map((item) => (
                    <div key={item.id} className="stock-supply-row">
                      <span>{item.name}</span>
                      <strong className="tabular-nums">{item.units}</strong>
                    </div>
                  ))
                )}
              </section>
            </aside>
          </section>
        </div>
      </div>
    </div>
  );
}

function ProductDetail({
  row,
  stock,
  busy,
  onSave,
}: {
  row: CatalogVariantRow;
  stock?: WorkshopStockState;
  busy: boolean;
  onSave: (payload: Record<string, unknown>, message?: string) => void;
}) {
  const recipe = stock?.recipes.find((item) => item.variantKey === row.variantKey);
  const costConfig = stock?.costConfig;
  const [label, setLabel] = useState(recipe?.label || row.name);
  const [minutesPerUnit, setMinutesPerUnit] = useState(
    recipe?.minutesPerUnit != null ? String(recipe.minutesPerUnit) : "",
  );
  const [lineA, setLineA] = useState(recipe?.lines[0]?.filamentId ?? stock?.filaments[0]?.id ?? "");
  const [gramsA, setGramsA] = useState(
    recipe?.lines[0]?.gramsPerUnit != null ? String(recipe.lines[0].gramsPerUnit) : "",
  );
  const [lineB, setLineB] = useState(recipe?.lines[1]?.filamentId ?? "");
  const [gramsB, setGramsB] = useState(
    recipe?.lines[1]?.gramsPerUnit != null ? String(recipe.lines[1].gramsPerUnit) : "",
  );
  const [qty, setQty] = useState("1");
  const [componentMap, setComponentMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const part of recipe?.components ?? []) {
      if (part.filamentId) initial[part.id] = part.filamentId;
    }
    return initial;
  });
  const [salePrice, setSalePrice] = useState(
    recipe?.historicalSellingPriceTl != null ? String(recipe.historicalSellingPriceTl) : "199",
  );
  const [filamentOverride, setFilamentOverride] = useState("");
  const [packagingTl, setPackagingTl] = useState(String(costConfig?.packagingPerSaleTl ?? 5));
  const [shippingTl, setShippingTl] = useState("");
  const [fixedTl, setFixedTl] = useState(String(costConfig?.fixedDeductionsTl ?? 13));
  const [commissionRate, setCommissionRate] = useState(
    String((costConfig?.commissionRate ?? 0.04) * 100),
  );

  const refFilament = recipeReferenceFilamentCost(recipe, costConfig, stock?.filaments ?? []);
  const sample = november26SampleBreakdown();
  const sampleTurnover = projectedRemainingFromTurnover(120_000, sample);
  const price = Number(salePrice) || 0;
  const shippingResolved = costConfig
    ? resolveShippingTl(costConfig, price)
    : { shippingTl: Number(shippingTl) || 0, estimated: true, tierId: null };
  const effectiveShipping = shippingTl !== "" ? Number(shippingTl) || 0 : shippingResolved.shippingTl;
  const calc = calculateRemainingAmount({
    postDiscountPriceTl: price,
    filamentCostTl:
      filamentOverride !== "" ? Number(filamentOverride) || 0 : refFilament.totalTry ?? 50,
    packagingTl: Number(packagingTl) || 0,
    shippingTl: effectiveShipping,
    commissionRate: (Number(commissionRate) || 0) / 100,
    fixedDeductionsTl: Number(fixedTl) || 0,
    shippingEstimated: shippingTl !== "" ? true : shippingResolved.estimated,
  });

  return (
    <div className="stock-detail" style={{ gridColumn: "1 / -1" }}>
      <p className="stock-muted mb-2">
        Reçete · {recipeStatusLabel(recipe?.status) || (recipeComplete(recipe) ? "hazır" : "Reçete eksik")}
        {" · "}
        {row.barcode || row.sku || row.variantKey}
        {recipe?.mappingVerified ? " · eşleşme doğrulandı" : " · otomatik düşüm kapalı"}
      </p>

      {(recipe?.historicalNotes ?? []).length > 0 ? (
        <ul className="mb-3 space-y-1">
          {recipe?.historicalNotes?.map((note) => (
            <li key={note} className="stock-muted">
              {note}
            </li>
          ))}
        </ul>
      ) : null}

      {(recipe?.conflicts ?? []).length > 0 ? (
        <div className="mb-3 rounded-xl border border-[rgb(255_188_88_/_0.35)] p-3">
          <p className="mb-1 font-semibold text-[#ffd9a0]">Çakışma — mevcut değer korundu</p>
          {recipe?.conflicts?.map((conflict) => (
            <p key={conflict.field} className="stock-muted">
              {conflict.field}: mevcut {conflict.existing} · gelen {conflict.incoming}. {conflict.note}
            </p>
          ))}
        </div>
      ) : null}

      {(recipe?.components ?? []).length > 0 ? (
        <div className="mb-3 space-y-2">
          <p className="font-semibold">Bileşenler</p>
          {recipe?.components?.map((part) => (
            <div key={part.id} className="stock-form" style={{ marginBottom: "0.35rem" }}>
              <span>
                {part.label}
                {part.colorHint ? ` · ${part.colorHint}` : ""}
              </span>
              <span className="tabular-nums">
                {part.grams == null ? "gram yok" : `${part.grams} g`}
              </span>
              <span className="tabular-nums">
                {part.minutes == null ? "süre yok" : `${part.minutes} dk`}
              </span>
              <select
                className="stock-input"
                value={componentMap[part.id] ?? part.filamentId ?? ""}
                onChange={(event) =>
                  setComponentMap((current) => ({ ...current, [part.id]: event.target.value }))
                }
              >
                <option value="">Filament seç</option>
                {(stock?.filaments ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.material} {item.colorName}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button
            type="button"
            className="stock-btn is-primary"
            disabled={busy}
            onClick={() =>
              onSave(
                {
                  action: "verifyMapping",
                  variantKey: row.variantKey,
                  componentFilamentIds: componentMap,
                },
                "Renk eşleşmesi doğrulandı.",
              )
            }
          >
            Eşleşmeyi doğrula ve otomatik düşümü aç
          </button>
        </div>
      ) : null}

      <form
        className="stock-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            {
              action: "recipe",
              variantKey: row.variantKey,
              label,
              lines: [
                { filamentId: lineA, gramsPerUnit: Number(gramsA) },
                lineB ? { filamentId: lineB, gramsPerUnit: Number(gramsB) } : null,
              ].filter(Boolean),
              minutesPerUnit: minutesPerUnit ? Number(minutesPerUnit) : null,
              unitsPerPlate: null,
              minutesPerPlate: null,
            },
            "Reçete kaydedildi.",
          );
        }}
      >
        <input className="stock-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Reçete adı" />
        <select className="stock-input" value={lineA} onChange={(e) => setLineA(e.target.value)}>
          <option value="">Filament 1</option>
          {(stock?.filaments ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.material} {item.colorName}
            </option>
          ))}
        </select>
        <input className="stock-input" value={gramsA} onChange={(e) => setGramsA(e.target.value)} placeholder="g / adet" />
        <select className="stock-input" value={lineB} onChange={(e) => setLineB(e.target.value)}>
          <option value="">Filament 2</option>
          {(stock?.filaments ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.material} {item.colorName}
            </option>
          ))}
        </select>
        <input className="stock-input" value={gramsB} onChange={(e) => setGramsB(e.target.value)} placeholder="g / adet" />
        <input
          className="stock-input"
          value={minutesPerUnit}
          onChange={(e) => setMinutesPerUnit(e.target.value)}
          placeholder="dk / adet"
        />
        <div className="stock-form-actions">
          <button className="stock-btn is-primary" disabled={busy} type="submit">
            Reçeteyi kaydet
          </button>
        </div>
      </form>

      <form
        className="stock-form-actions mt-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            {
              action: "production",
              runId: crypto.randomUUID(),
              variantKey: row.variantKey,
              quantity: Number(qty),
            },
            "Üretim onaylandı.",
          );
        }}
      >
        <input
          className="stock-input w-24"
          type="number"
          min="1"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          aria-label="Üretim adedi"
        />
        <button
          className="stock-btn is-primary"
          disabled={busy || !recipeAllowsAutoDeduct(recipe)}
          type="submit"
        >
          Üretimi onayla
        </button>
        {!recipeAllowsAutoDeduct(recipe) ? (
          <span className="stock-muted">Önce renk eşleşmesini doğrulayın</span>
        ) : null}
      </form>

      <section className="mt-4 space-y-2" aria-label="Baskı ve Maliyet">
        <h3 className="font-heading text-base font-extrabold">Baskı ve Maliyet</h3>
        <p className="stock-muted">
          Filament maliyeti:{" "}
          {refFilament.totalTry == null
            ? "hesaplanamadı"
            : `${refFilament.totalTry.toFixed(2).replace(".", ",")} TL`}
          {refFilament.estimated ? " · tahmini oran kullanıldı" : " · satın alma maliyeti"}
          {recipe?.minutesPerUnit != null ? ` · baskı ${recipe.minutesPerUnit} dk (tahmini)` : ""}
        </p>
        {refFilament.lines.map((line) => (
          <p key={`cost-line-${line.label}`} className="stock-muted">
            {line.label}: {line.grams} g × {line.rateTry.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")} TL/g ={" "}
            {roundMoney(line.costTry).toFixed(2).replace(".", ",")} TL
            {line.estimated ? " (tahmini)" : ""}
          </p>
        ))}
        {(recipe?.components ?? []).map((part) => (
          <p key={`cost-${part.id}`} className="stock-muted">
            {part.label}
            {part.colorHint ? ` · ${part.colorHint}` : ""}:{" "}
            {part.grams == null ? "gram yok" : `${part.grams} g`}
            {part.minutes != null ? ` · ${part.minutes} dk` : ""}
          </p>
        ))}

        <div className="stock-form">
          <input
            className="stock-input"
            value={salePrice}
            onChange={(e) => setSalePrice(e.target.value)}
            placeholder="İndirim sonrası satış TL"
            aria-label="İndirim sonrası satış fiyatı"
          />
          <input
            className="stock-input"
            value={filamentOverride}
            onChange={(e) => setFilamentOverride(e.target.value)}
            placeholder={
              refFilament.totalTry != null ? `Filament ${refFilament.totalTry}` : "Filament TL"
            }
            aria-label="Filament maliyeti"
          />
          <input
            className="stock-input"
            value={packagingTl}
            onChange={(e) => setPackagingTl(e.target.value)}
            placeholder="Kutu/poşet TL"
          />
          <input
            className="stock-input"
            value={shippingTl}
            onChange={(e) => setShippingTl(e.target.value)}
            placeholder={`Kargo TL${shippingResolved.estimated ? " (tahmini)" : ""}`}
          />
          <input
            className="stock-input"
            value={commissionRate}
            onChange={(e) => setCommissionRate(e.target.value)}
            placeholder="Komisyon %"
          />
          <input
            className="stock-input"
            value={fixedTl}
            onChange={(e) => setFixedTl(e.target.value)}
            placeholder="Sabit kesinti TL"
          />
        </div>

        <ul className="space-y-1">
          {calc.lines.map((line) => (
            <li key={line.label} className="flex justify-between gap-3 text-sm">
              <span>{line.label}</span>
              <strong className="tabular-nums">{roundMoney(line.amountTl).toFixed(2)} TL</strong>
            </li>
          ))}
        </ul>
        {calc.shippingEstimated ? <p className="stock-muted">Kargo: Tahmini</p> : null}

        <div className="rounded-xl border border-[rgb(93_239_255_/_0.16)] p-3">
          <p className="font-semibold">26 Kasım örnek (tarihsel varsayımlar)</p>
          <p className="stock-muted tabular-nums">
            199,00 − 50,00 − 5,00 − 43,00 − 7,96 (%4) − 13,00 = {sample.remainingTl.toFixed(2)} TL / satış
          </p>
          <p className="stock-muted">
            120.000 TL ciro → Tahmini kalan tutar ≈ {sampleTurnover.toLocaleString("tr-TR")} TL
            (elektrik, fire, iade, vergi vb. düşülmemiştir).
          </p>
        </div>
      </section>
    </div>
  );
}

function FilamentPanel({
  stock,
  forecasts,
  busy,
  onSave,
}: {
  stock?: WorkshopStockState;
  forecasts: FilamentForecast[];
  busy: boolean;
  onSave: (payload: Record<string, unknown>, message?: string) => void;
}) {
  const [material, setMaterial] = useState("PLA");
  const [colorName, setColorName] = useState("");
  const [colorHex, setColorHex] = useState("#1a1a1a");
  const [spoolSku, setSpoolSku] = useState("");
  const [sealedSpools, setSealedSpools] = useState("0");
  const [openGrams, setOpenGrams] = useState("0");
  const [gramsPerSealedSpool, setGramsPerSealedSpool] = useState("1000");
  const [mode, setMode] = useState<"add" | "count">("add");
  const [editId, setEditId] = useState("");

  return (
    <div className="stock-panel">
      <div className="stock-form-actions mb-2">
        <button
          type="button"
          className="stock-btn is-primary"
          disabled={busy}
          onClick={() => onSave({ action: "openingFilament" }, "Açılış filament sayımı uygulandı.")}
        >
          Açılış filament sayımını uygula
        </button>
        {(stock?.appliedOpeningImports ?? []).length > 0 ? (
          <span className="stock-muted">
            Uygulandı: {(stock?.appliedOpeningImports ?? []).join(", ")}
          </span>
        ) : null}
      </div>
      {(stock?.filamentReviewIds ?? []).length > 0 ? (
        <p className="stock-muted mb-2">
          İnceleme bekleyen filament: {(stock?.filamentReviewIds ?? []).length} kayıt
        </p>
      ) : null}
      <form
        className="stock-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            {
              action: "filament",
              id: editId || undefined,
              material,
              colorName,
              colorHex,
              spoolSku,
              sealedSpools: Number(sealedSpools),
              openGrams: Number(openGrams),
              gramsPerSealedSpool: Number(gramsPerSealedSpool),
              openCapacityGrams: Number(openGrams) > 0 ? Number(gramsPerSealedSpool) : null,
              mode,
            },
            "Filament kaydedildi.",
          );
        }}
      >
        <input className="stock-input" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="PLA" />
        <input className="stock-input" value={colorName} onChange={(e) => setColorName(e.target.value)} placeholder="Renk adı" required />
        <input className="stock-input" type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} aria-label="Renk swatch" />
        <input className="stock-input" value={spoolSku} onChange={(e) => setSpoolSku(e.target.value)} placeholder="Makara SKU" />
        <input className="stock-input" type="number" min="0" value={sealedSpools} onChange={(e) => setSealedSpools(e.target.value)} placeholder="Kapalı makara" />
        <input className="stock-input" type="number" min="0" value={openGrams} onChange={(e) => setOpenGrams(e.target.value)} placeholder="Açık g" />
        <input className="stock-input" type="number" min="1" value={gramsPerSealedSpool} onChange={(e) => setGramsPerSealedSpool(e.target.value)} placeholder="g / makara" />
        <select className="stock-input" value={mode} onChange={(e) => setMode(e.target.value as "add" | "count")}>
          <option value="add">Ekle</option>
          <option value="count">Sayım</option>
        </select>
        <div className="stock-form-actions">
          <button className="stock-btn is-primary" disabled={busy} type="submit">
            Kaydet
          </button>
        </div>
      </form>

      {(stock?.filaments ?? []).map((item) => {
        const forecast = forecasts.find((row) => row.filamentId === item.id);
        return (
          <article key={item.id} className="stock-rail-card">
            <strong>{filamentDisplayName(item)}</strong>
            <p className="stock-muted">
              Kapalı {item.sealedSpools} · Açık {formatGramsTr(item.openGrams)} g · Toplam{" "}
              {formatGramsTr(filamentAvailableGrams(item))} g
            </p>
            <p className="stock-muted">
              {forecast?.daysLeft != null
                ? `Tahmini ${forecast.daysLeft} gün`
                : "Tahmini süre için satış/reçete gerekir"}
            </p>
            <button
              type="button"
              className="stock-btn mt-2"
              onClick={() => {
                setEditId(item.id);
                setMaterial(item.material);
                setColorName(item.colorName);
                setColorHex(item.colorHex || "#5defff");
                setSpoolSku(item.spoolSku);
                setSealedSpools(String(item.sealedSpools));
                setOpenGrams(String(item.openGrams));
                setGramsPerSealedSpool(String(item.gramsPerSealedSpool || 1000));
                setMode("count");
              }}
            >
              Düzenle
            </button>
          </article>
        );
      })}

      <MovementList rows={(stock?.movements ?? []).filter((row) => row.kind === "filament").slice(0, 12)} />
    </div>
  );
}

function PackagingPanel({
  stock,
  packages,
  products,
  busy,
  onSave,
}: {
  stock?: WorkshopStockState;
  packages: PrepCard[];
  products: CatalogVariantRow[];
  busy: boolean;
  onSave: (payload: Record<string, unknown>, message?: string) => void;
}) {
  const [name, setName] = useState("");
  const [units, setUnits] = useState("0");
  const [mode, setMode] = useState<"add" | "count">("add");
  const [editId, setEditId] = useState<string | undefined>();
  const [variantKey, setVariantKey] = useState(products[0]?.variantKey ?? "");
  const [label, setLabel] = useState("");
  const [apply, setApply] = useState<"item" | "package">("item");
  const [supplyA, setSupplyA] = useState("");
  const [qtyA, setQtyA] = useState("1");
  const [supplyB, setSupplyB] = useState("");
  const [qtyB, setQtyB] = useState("1");
  const [packageId, setPackageId] = useState("");
  const [lines, setLines] = useState<Array<{ supplyId: string; quantity: number }>>([]);
  const pkg = packages.find((item) => item.packageId === packageId);
  const packedIds = new Set((stock?.packedPackages ?? []).map((row) => row.packageId));

  useEffect(() => {
    if (!pkg || !stock) {
      setLines([]);
      return;
    }
    setLines(suggestedPackLines(stock.packagingRecipes, pkg));
  }, [pkg, stock]);

  return (
    <div className="stock-panel">
      <form
        className="stock-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            { action: "supply", id: editId, name, units: Number(units), mode },
            "Ambalaj kaydedildi.",
          );
          setEditId(undefined);
        }}
      >
        <input className="stock-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Orta boy kutu" required />
        <input className="stock-input" type="number" min="0" value={units} onChange={(e) => setUnits(e.target.value)} />
        <select className="stock-input" value={mode} onChange={(e) => setMode(e.target.value as "add" | "count")}>
          <option value="add">Ekle</option>
          <option value="count">Sayım</option>
        </select>
        <button className="stock-btn is-primary" disabled={busy} type="submit">
          Kaydet
        </button>
      </form>

      {(stock?.supplies ?? []).map((item) => (
        <div key={item.id} className="stock-supply-row">
          <span>{item.name}</span>
          <div className="stock-ops">
            <strong className="tabular-nums">{item.units}</strong>
            <button
              type="button"
              className="stock-step"
              disabled={busy || item.units <= 0}
              aria-label={`${item.name} azalt`}
              onClick={() =>
                onSave(
                  { action: "supply", id: item.id, name: item.name, units: item.units - 1, mode: "count" },
                  "Ambalaj güncellendi.",
                )
              }
            >
              <Minus className="size-4" />
            </button>
            <button
              type="button"
              className="stock-step"
              disabled={busy}
              aria-label={`${item.name} artır`}
              onClick={() =>
                onSave(
                  { action: "supply", id: item.id, name: item.name, units: item.units + 1, mode: "count" },
                  "Ambalaj güncellendi.",
                )
              }
            >
              <Plus className="size-4" />
            </button>
            <button
              type="button"
              className="stock-btn"
              onClick={() => {
                setEditId(item.id);
                setName(item.name);
                setUnits(String(item.units));
                setMode("count");
              }}
            >
              Sayımı düzelt
            </button>
          </div>
        </div>
      ))}

      <form
        className="stock-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            {
              action: "packRecipe",
              variantKey,
              label,
              apply,
              lines: [
                { supplyId: supplyA, quantity: Number(qtyA) },
                supplyB ? { supplyId: supplyB, quantity: Number(qtyB) } : null,
              ].filter(Boolean),
            },
            "Ambalaj reçetesi kaydedildi.",
          );
        }}
      >
        <p className="stock-muted" style={{ gridColumn: "1 / -1" }}>
          Ambalaj reçetesi
        </p>
        <select className="stock-input" value={variantKey} onChange={(e) => setVariantKey(e.target.value)} required>
          <option value="">Varyant</option>
          {products.map((item) => (
            <option key={item.variantKey} value={item.variantKey}>
              {item.name}
              {item.variantLabel ? ` · ${item.variantLabel}` : ""}
            </option>
          ))}
        </select>
        <input className="stock-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Etiket" />
        <select className="stock-input" value={apply} onChange={(e) => setApply(e.target.value as "item" | "package")}>
          <option value="item">Ürün adedi başına</option>
          <option value="package">Paket başına bir kez</option>
        </select>
        <select className="stock-input" value={supplyA} onChange={(e) => setSupplyA(e.target.value)} required>
          <option value="">Ambalaj 1</option>
          {(stock?.supplies ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <input className="stock-input" type="number" min="1" value={qtyA} onChange={(e) => setQtyA(e.target.value)} />
        <select className="stock-input" value={supplyB} onChange={(e) => setSupplyB(e.target.value)}>
          <option value="">Ambalaj 2</option>
          {(stock?.supplies ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <input className="stock-input" type="number" min="1" value={qtyB} onChange={(e) => setQtyB(e.target.value)} />
        <button className="stock-btn is-primary" disabled={busy} type="submit">
          Reçeteyi kaydet
        </button>
      </form>

      <form
        className="stock-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(
            { action: "pack", runId: crypto.randomUUID(), packageId, lines },
            "Paket onaylandı.",
          );
        }}
      >
        <p className="stock-muted" style={{ gridColumn: "1 / -1" }}>
          Fiziksel paket onayı (bitmiş stok + ambalaj birlikte düşer)
        </p>
        <select className="stock-input" value={packageId} onChange={(e) => setPackageId(e.target.value)} required>
          <option value="">Paket seçin</option>
          {packages.map((item) => (
            <option key={item.packageId} value={item.packageId}>
              {item.orderNumber} · {item.packageId}
              {packedIds.has(item.packageId) ? " · onaylandı" : ""}
            </option>
          ))}
        </select>
        {lines.map((line, index) => {
          const supply = stock?.supplies.find((item) => item.id === line.supplyId);
          return (
            <label key={line.supplyId} className="stock-muted">
              {supply?.name ?? line.supplyId}
              <input
                className="stock-input mt-1"
                type="number"
                min="0"
                value={line.quantity}
                onChange={(event) => {
                  const quantity = Number(event.target.value);
                  setLines((current) =>
                    current.map((row, rowIndex) => (rowIndex === index ? { ...row, quantity } : row)),
                  );
                }}
              />
            </label>
          );
        })}
        <button className="stock-btn is-primary" disabled={busy || !packageId} type="submit">
          Paketi onayla ve düş
        </button>
      </form>

      <MovementList rows={(stock?.movements ?? []).filter((row) => row.kind === "packaging").slice(0, 12)} />
    </div>
  );
}

function MovementList({ rows }: { rows: WorkshopStockState["movements"] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-1">
      {rows.map((row) => (
        <li key={row.id} className="stock-muted">
          {new Date(row.at).toLocaleString("tr-TR")} · {row.note} · {row.delta > 0 ? "+" : ""}
          {row.delta}
        </li>
      ))}
    </ul>
  );
}
