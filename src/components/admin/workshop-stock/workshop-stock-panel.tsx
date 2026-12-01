"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { recipeComplete, suggestedPackLines } from "@/domain/workshop-stock/logic";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import type { ShortageAlert, WorkshopStockState } from "@/domain/workshop-stock/types";
import { cn } from "@/lib/utils";

type Snapshot = {
  stock: WorkshopStockState;
  packages: PrepCard[];
  alerts: ShortageAlert[];
  error?: string;
};

export function WorkshopStockPanel() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/workshop-stock", { cache: "no-store" });
    const json = (await response.json()) as Snapshot;
    if (!response.ok) throw new Error(json.error ?? "Stok alınamadı.");
    setData(json);
    setError(json.error ?? null);
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Yüklenemedi."));
  }, [load]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/workshop-stock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as Snapshot;
      if (!response.ok) throw new Error(json.error ?? "Kaydedilemedi.");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  const stock = data?.stock;
  const variants = useMemo(() => {
    const map = new Map<string, { key: string; label: string }>();
    for (const pkg of data?.packages ?? []) {
      for (const line of pkg.items) {
        const key = variantIdentity(line);
        if (!map.has(key)) {
          map.set(key, {
            key,
            label: `${line.shortName || line.name}${line.color ? ` · ${line.color}` : ""} · ${line.barcode || line.sku || key}`,
          });
        }
      }
    }
    return [...map.values()];
  }, [data?.packages]);

  return (
    <div className="stock-page space-y-5">
      <header>
        <p className="text-xs font-bold tracking-[0.16em] text-muted-foreground uppercase">Trendyol</p>
        <h1 className="font-heading text-2xl">Stok</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Filament, reçete, üretim önceliği ve ambalaj bu tarayıcıdaki kalıcı atölye kaydında tutulur.
          Günlük Paketleme sayımı ve Trendyol vitrin stoğu ayrıdır.
        </p>
      </header>
      {error ? <p className="admin-status admin-status-err">{error}</p> : null}

      <section className="admin-card space-y-3 p-4">
        <h2 className="font-heading text-lg">Üretim önceliği</h2>
        {(data?.alerts ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Açık siparişlerde eksik ürün yok veya sipariş listesi boş.</p>
        ) : (
          <ul className="space-y-2">
            {(data?.alerts ?? []).map((alert) => (
              <li key={`${alert.packageId}-${alert.variantKey}`} className="rounded-lg border border-[rgb(196_137_74_/_0.28)] p-3">
                <p className="font-semibold">
                  {alert.name} · Paket {alert.packageId}
                </p>
                <p className={cn("text-sm", alert.priority && "text-amber-300")}>{alert.summary}</p>
                {alert.recipeMissing ? <p className="text-xs text-muted-foreground">Reçete eksik</p> : null}
                {!alert.filamentOk
                  ? alert.filamentGaps.map((gap) => (
                      <p key={gap.filamentId} className="text-xs text-red-300">
                        {gap.colorName}: {gap.missingGrams} g eksik
                      </p>
                    ))
                  : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-card space-y-3 p-4">
        <h2 className="font-heading text-lg">Filament</h2>
        <FilamentForm busy={busy} onSave={(payload) => void post({ action: "filament", ...payload })} />
        <ul className="space-y-2">
          {(stock?.filaments ?? []).map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {item.material} · {item.colorName}
                {item.spoolSku ? ` · ${item.spoolSku}` : ""}
              </span>
              <strong className="tabular-nums">{item.grams} g</strong>
            </li>
          ))}
        </ul>
        <MovementList rows={(stock?.movements ?? []).filter((row) => row.kind === "filament").slice(0, 8)} />
      </section>

      <section className="admin-card space-y-3 p-4">
        <h2 className="font-heading text-lg">Ürün reçeteleri</h2>
        <RecipeForm
          busy={busy}
          filaments={stock?.filaments ?? []}
          variants={variants}
          onSave={(payload) => void post({ action: "recipe", ...payload })}
        />
        <ProductionForm
          busy={busy}
          recipes={stock?.recipes ?? []}
          onSave={(payload) => void post({ action: "production", ...payload })}
        />
        <ul className="space-y-2 text-sm">
          {(stock?.recipes ?? []).map((recipe) => (
            <li key={recipe.variantKey}>
              <strong>{recipe.label || recipe.variantKey}</strong>
              <span className="text-muted-foreground">
                {" "}
                {recipeComplete(recipe) ? "· hazır" : "· Reçete eksik"} · bitmiş{" "}
                {stock?.finishedByVariant[recipe.variantKey] ?? 0} adet
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="admin-card space-y-3 p-4">
        <h2 className="font-heading text-lg">Ambalaj</h2>
        <SupplyForm busy={busy} onSave={(payload) => void post({ action: "supply", ...payload })} />
        <ul className="space-y-1 text-sm">
          {(stock?.supplies ?? []).map((item) => (
            <li key={item.id}>
              {item.name}: <strong className="tabular-nums">{item.units}</strong>
            </li>
          ))}
        </ul>
        <PackRecipeForm
          busy={busy}
          supplies={stock?.supplies ?? []}
          variants={variants}
          onSave={(payload) => void post({ action: "packRecipe", ...payload })}
        />
        <PackConfirmForm
          busy={busy}
          packages={data?.packages ?? []}
          stock={stock}
          packedIds={new Set((stock?.packedPackages ?? []).map((row) => row.packageId))}
          onSave={(payload) => void post({ action: "pack", ...payload })}
        />
      </section>
    </div>
  );
}

function MovementList({ rows }: { rows: WorkshopStockState["movements"] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-1 text-xs text-muted-foreground">
      {rows.map((row) => (
        <li key={row.id}>
          {new Date(row.at).toLocaleString("tr-TR")} · {row.note} · {row.delta > 0 ? "+" : ""}
          {row.delta}
          {row.packageId ? ` · paket ${row.packageId}` : ""}
        </li>
      ))}
    </ul>
  );
}

function FilamentForm({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [material, setMaterial] = useState("PLA");
  const [colorName, setColorName] = useState("");
  const [spoolSku, setSpoolSku] = useState("");
  const [grams, setGrams] = useState("0");
  const [mode, setMode] = useState<"add" | "count">("add");
  return (
    <form
      className="grid gap-2 sm:grid-cols-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ material, colorName, spoolSku, grams: Number(grams), mode });
      }}
    >
      <input className="admin-input" placeholder="Malzeme" value={material} onChange={(e) => setMaterial(e.target.value)} />
      <input className="admin-input" placeholder="Renk" value={colorName} onChange={(e) => setColorName(e.target.value)} required />
      <input className="admin-input" placeholder="Makara SKU" value={spoolSku} onChange={(e) => setSpoolSku(e.target.value)} />
      <input className="admin-input" type="number" min="0" value={grams} onChange={(e) => setGrams(e.target.value)} />
      <div className="flex gap-2">
        <select className="admin-input" value={mode} onChange={(e) => setMode(e.target.value as "add" | "count")}>
          <option value="add">Ekle</option>
          <option value="count">Sayım</option>
        </select>
        <button className="admin-btn admin-btn-primary" disabled={busy} type="submit">
          Kaydet
        </button>
      </div>
    </form>
  );
}

function RecipeForm({
  busy,
  filaments,
  variants,
  onSave,
}: {
  busy: boolean;
  filaments: WorkshopStockState["filaments"];
  variants: Array<{ key: string; label: string }>;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [variantKey, setVariantKey] = useState(variants[0]?.key ?? "");
  const [label, setLabel] = useState("");
  const [minutesPerUnit, setMinutesPerUnit] = useState("");
  const [unitsPerPlate, setUnitsPerPlate] = useState("");
  const [minutesPerPlate, setMinutesPerPlate] = useState("");
  const [lineA, setLineA] = useState(filaments[0]?.id ?? "");
  const [gramsA, setGramsA] = useState("");
  const [lineB, setLineB] = useState("");
  const [gramsB, setGramsB] = useState("");
  useEffect(() => {
    if (!variantKey && variants[0]) setVariantKey(variants[0].key);
  }, [variantKey, variants]);
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const lines = [
          { filamentId: lineA, gramsPerUnit: Number(gramsA) },
          lineB ? { filamentId: lineB, gramsPerUnit: Number(gramsB) } : null,
        ].filter(Boolean);
        onSave({
          variantKey,
          label,
          lines,
          minutesPerUnit: minutesPerUnit ? Number(minutesPerUnit) : null,
          unitsPerPlate: unitsPerPlate ? Number(unitsPerPlate) : null,
          minutesPerPlate: minutesPerPlate ? Number(minutesPerPlate) : null,
        });
      }}
    >
      <select className="admin-input" value={variantKey} onChange={(e) => setVariantKey(e.target.value)}>
        <option value="">Varyant seçin (barkod/SKU)</option>
        {variants.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      <input className="admin-input" placeholder="Reçete adı" value={label} onChange={(e) => setLabel(e.target.value)} />
      <div className="grid gap-2 sm:grid-cols-2">
        <select className="admin-input" value={lineA} onChange={(e) => setLineA(e.target.value)}>
          <option value="">Filament 1</option>
          {filaments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.colorName}
            </option>
          ))}
        </select>
        <input className="admin-input" placeholder="g / adet" value={gramsA} onChange={(e) => setGramsA(e.target.value)} />
        <select className="admin-input" value={lineB} onChange={(e) => setLineB(e.target.value)}>
          <option value="">Filament 2 (opsiyonel)</option>
          {filaments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.colorName}
            </option>
          ))}
        </select>
        <input className="admin-input" placeholder="g / adet" value={gramsB} onChange={(e) => setGramsB(e.target.value)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <input className="admin-input" placeholder="dk / adet" value={minutesPerUnit} onChange={(e) => setMinutesPerUnit(e.target.value)} />
        <input className="admin-input" placeholder="adet / tabla" value={unitsPerPlate} onChange={(e) => setUnitsPerPlate(e.target.value)} />
        <input className="admin-input" placeholder="dk / tabla" value={minutesPerPlate} onChange={(e) => setMinutesPerPlate(e.target.value)} />
      </div>
      <button className="admin-btn admin-btn-primary w-fit" disabled={busy} type="submit">
        Reçeteyi kaydet
      </button>
    </form>
  );
}

function ProductionForm({
  busy,
  recipes,
  onSave,
}: {
  busy: boolean;
  recipes: WorkshopStockState["recipes"];
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [variantKey, setVariantKey] = useState("");
  const [quantity, setQuantity] = useState("1");
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ runId: crypto.randomUUID(), variantKey, quantity: Number(quantity) });
      }}
    >
      <select className="admin-input" value={variantKey} onChange={(e) => setVariantKey(e.target.value)} required>
        <option value="">Üretim varyantı</option>
        {recipes.map((item) => (
          <option key={item.variantKey} value={item.variantKey}>
            {item.label || item.variantKey}
          </option>
        ))}
      </select>
      <input className="admin-input w-24" type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      <button className="admin-btn admin-btn-primary" disabled={busy} type="submit">
        Üretimi onayla
      </button>
    </form>
  );
}

function SupplyForm({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [name, setName] = useState("");
  const [units, setUnits] = useState("0");
  const [mode, setMode] = useState<"add" | "count">("add");
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name, units: Number(units), mode });
      }}
    >
      <input className="admin-input" placeholder="Orta Boy Kutu" value={name} onChange={(e) => setName(e.target.value)} required />
      <input className="admin-input w-24" type="number" min="0" value={units} onChange={(e) => setUnits(e.target.value)} />
      <select className="admin-input w-28" value={mode} onChange={(e) => setMode(e.target.value as "add" | "count")}>
        <option value="add">Ekle</option>
        <option value="count">Sayım</option>
      </select>
      <button className="admin-btn admin-btn-primary" disabled={busy} type="submit">
        Kaydet
      </button>
    </form>
  );
}

function PackRecipeForm({
  busy,
  supplies,
  variants,
  onSave,
}: {
  busy: boolean;
  supplies: WorkshopStockState["supplies"];
  variants: Array<{ key: string; label: string }>;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [variantKey, setVariantKey] = useState("");
  const [label, setLabel] = useState("");
  const [apply, setApply] = useState<"item" | "package">("item");
  const [supplyA, setSupplyA] = useState("");
  const [qtyA, setQtyA] = useState("1");
  const [supplyB, setSupplyB] = useState("");
  const [qtyB, setQtyB] = useState("1");
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          variantKey,
          label,
          apply,
          lines: [
            { supplyId: supplyA, quantity: Number(qtyA) },
            supplyB ? { supplyId: supplyB, quantity: Number(qtyB) } : null,
          ].filter(Boolean),
        });
      }}
    >
      <p className="text-sm font-semibold">Ambalaj reçetesi</p>
      <select className="admin-input" value={variantKey} onChange={(e) => setVariantKey(e.target.value)} required>
        <option value="">Varyant</option>
        {variants.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      <input className="admin-input" placeholder="Ejderha" value={label} onChange={(e) => setLabel(e.target.value)} />
      <select className="admin-input" value={apply} onChange={(e) => setApply(e.target.value as "item" | "package")}>
        <option value="item">Ürün adedi başına</option>
        <option value="package">Paket başına bir kez</option>
      </select>
      <div className="grid gap-2 sm:grid-cols-2">
        <select className="admin-input" value={supplyA} onChange={(e) => setSupplyA(e.target.value)} required>
          <option value="">Ambalaj 1</option>
          {supplies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <input className="admin-input" type="number" min="1" value={qtyA} onChange={(e) => setQtyA(e.target.value)} />
        <select className="admin-input" value={supplyB} onChange={(e) => setSupplyB(e.target.value)}>
          <option value="">Ambalaj 2</option>
          {supplies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <input className="admin-input" type="number" min="1" value={qtyB} onChange={(e) => setQtyB(e.target.value)} />
      </div>
      <button className="admin-btn admin-btn-primary w-fit" disabled={busy} type="submit">
        Ambalaj reçetesini kaydet
      </button>
    </form>
  );
}

function PackConfirmForm({
  busy,
  packages,
  stock,
  packedIds,
  onSave,
}: {
  busy: boolean;
  packages: PrepCard[];
  stock?: WorkshopStockState | null;
  packedIds: Set<string>;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const [packageId, setPackageId] = useState("");
  const [lines, setLines] = useState<Array<{ supplyId: string; quantity: number }>>([]);
  const pkg = packages.find((item) => item.packageId === packageId);
  useEffect(() => {
    if (!pkg || !stock) {
      setLines([]);
      return;
    }
    setLines(suggestedPackLines(stock.packagingRecipes, pkg));
  }, [pkg, stock]);
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ runId: crypto.randomUUID(), packageId, lines });
      }}
    >
      <p className="text-sm font-semibold">Fiziksel paket onayı</p>
      <select className="admin-input" value={packageId} onChange={(e) => setPackageId(e.target.value)} required>
        <option value="">Paket seçin</option>
        {packages.map((item) => (
          <option key={item.packageId} value={item.packageId}>
            {item.orderNumber} · {item.packageId}
            {packedIds.has(item.packageId) ? " · onaylandı" : ""}
          </option>
        ))}
      </select>
      {lines.length > 0 ? (
        <ul className="space-y-2 text-sm">
          {lines.map((line, index) => {
            const supply = stock?.supplies.find((item) => item.id === line.supplyId);
            return (
              <li key={line.supplyId} className="flex items-center gap-2">
                <span className="flex-1">{supply?.name ?? line.supplyId}</span>
                <input
                  className="admin-input w-20"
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
              </li>
            );
          })}
        </ul>
      ) : pkg ? (
        <p className="text-sm text-muted-foreground">Bu paket için ambalaj reçetesi yok.</p>
      ) : null}
      <button className="admin-btn admin-btn-primary w-fit" disabled={busy || !packageId} type="submit">
        Paketi onayla ve düş
      </button>
    </form>
  );
}
