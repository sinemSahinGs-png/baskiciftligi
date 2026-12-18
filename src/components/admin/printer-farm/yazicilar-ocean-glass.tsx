"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer, RefreshCw, Send } from "lucide-react";

import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";
import { formatRemaining, isConnectionWeak } from "@/domain/printer-farm/logic";
import type { FarmPrinter, PrinterFarmSnapshot } from "@/domain/printer-farm/types";
import { hardAdminError } from "@/lib/admin/hard-admin-error";
import { cn } from "@/lib/utils";

import "@/styles/yazicilar-ocean-glass.css";

function statusLabel(printer: FarmPrinter) {
  if (isConnectionWeak(printer)) return "Zayıf bağlantı";
  switch (printer.status) {
    case "printing":
      return "Üretimde";
    case "finished":
      return "Bitti";
    case "idle":
      return "Boşta";
    case "offline":
      return "Çevrimdışı";
    case "paused":
      return "Duraklatıldı";
    case "error":
      return "Hata";
    default:
      return printer.status;
  }
}

function thumbEmptyLabel(printer: FarmPrinter) {
  if (isConnectionWeak(printer)) return "Zayıf bağlantı";
  if (printer.status === "offline") return "Bağlantı yok";
  if (printer.job) return "Trendyol klasöründe eşleşme yok";
  return "Boş";
}

const MODEL_CYCLE = ["A1 mini", "A1", "A1 Combo"] as const;

function PrinterCard({
  printer,
  busy,
  selected,
  onSelect,
  onAck,
  onRename,
  onCycleModel,
}: {
  printer: FarmPrinter;
  busy: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
  onAck: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onCycleModel: (id: string, current: string) => void;
}) {
  const [name, setName] = useState(printer.name);
  useEffect(() => setName(printer.name), [printer.name]);

  const job = printer.job;
  const pct = job ? Math.min(100, Math.max(0, job.progressPct)) : 0;
  const weak = isConnectionWeak(printer);

  return (
    <article
      className={cn(
        "yazicilar-card",
        `is-${printer.status}`,
        weak && "is-weak",
        selected && "is-selected",
      )}
      onClick={() => onSelect(printer.id)}
      title={printer.lastError || undefined}
    >
      <div className="yazicilar-card-top">
        <input
          className="yazicilar-card-name-input"
          value={name}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() && name.trim() !== printer.name) onRename(printer.id, name.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          aria-label="Yazıcı adı (Studio ismi)"
        />
        <span
          className={cn(
            "yazicilar-badge",
            weak ? "is-weak" : `is-${printer.status}`,
          )}
        >
          {statusLabel(printer)}
        </span>
      </div>

      <button
        type="button"
        className="yazicilar-model-btn"
        disabled={busy}
        title="Modele tıkla: A1 mini → A1 → A1 Combo"
        onClick={(e) => {
          e.stopPropagation();
          onCycleModel(printer.id, printer.modelLabel || "A1");
        }}
      >
        {printer.modelLabel || "Model seç"} · {printer.host}
      </button>

      <div className="yazicilar-thumb">
        {job?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={job.imageUrl} alt="" />
        ) : (
          <span className="yazicilar-thumb-empty">{thumbEmptyLabel(printer)}</span>
        )}
      </div>

      <p className="yazicilar-title">
        {job?.title ||
          (printer.status === "idle"
            ? "Hazır"
            : printer.status === "offline"
              ? printer.lastError || "Bağlantı yok"
              : "—")}
      </p>

      {job ? (
        <>
          <div className="yazicilar-progress" aria-hidden>
            <span style={{ width: `${printer.status === "finished" ? 100 : pct}%` }} />
          </div>
          <div className="yazicilar-foot">
            <span>{printer.status === "finished" ? "100%" : `${pct}%`}</span>
            <span>
              {printer.status === "finished" ? "Tamam" : formatRemaining(job.remainingSec)}
            </span>
          </div>
        </>
      ) : null}

      {printer.status === "finished" ? (
        <button
          type="button"
          className="yazicilar-ack"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            onAck(printer.id);
          }}
        >
          Bitti · Stoğa al
        </button>
      ) : null}
    </article>
  );
}

export function YazicilarOceanGlass() {
  const [snapshot, setSnapshot] = useState<PrinterFarmSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>("");
  const [selectedFile, setSelectedFile] = useState<string>("");

  const apply = useCallback((data: PrinterFarmSnapshot) => {
    setSnapshot(data);
    setError(null);
    setSelectedPrinterId((prev) =>
      prev && data.state.printers.some((p) => p.id === prev)
        ? prev
        : data.state.printers[0]?.id || "",
    );
  }, []);

  const load = useCallback(
    async (refresh: boolean) => {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/admin/printer-farm${refresh ? "?refresh=1" : ""}`,
          { cache: "no-store" },
        );
        const data = (await response.json()) as PrinterFarmSnapshot & { error?: string };
        if (!response.ok) {
          setError(hardAdminError(data.error) || "Yazıcılar yüklenemedi");
          return;
        }
        apply(data);
      } catch (err) {
        setError(
          hardAdminError(err instanceof Error ? err.message : "Yazıcılar yüklenemedi"),
        );
      } finally {
        setLoading(false);
      }
    },
    [apply],
  );

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => {
      void load(true);
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/printer-farm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as PrinterFarmSnapshot & { error?: string };
      if (!response.ok) {
        setError(hardAdminError(data.error) || "İşlem başarısız");
        return;
      }
      apply(data);
    } catch (err) {
      setError(hardAdminError(err instanceof Error ? err.message : "İşlem başarısız"));
    } finally {
      setBusy(false);
    }
  }

  const totals = snapshot?.totals;
  const files = snapshot?.trendyolFiles || [];
  const selectedPrinter = useMemo(
    () => snapshot?.state.printers.find((p) => p.id === selectedPrinterId) || null,
    [snapshot, selectedPrinterId],
  );

  return (
    <TrendyolOceanShell theme="yazicilar" label="Yazıcılar">
      <div className="yazicilar-panel">
        <header className="yazicilar-head">
          <div>
            <p className="yazicilar-kicker">
              <Printer size={14} aria-hidden style={{ display: "inline", verticalAlign: "-2px" }} />{" "}
              3D Printer Farm
            </p>
            <h1>Yazıcılar</h1>
            <p className="yazicilar-lead">
              Model satırına tıkla (A1 mini / A1 / A1 Combo). Ada tıkla → isim yaz. Trendyol
              klasöründen dosya gönder. “Bağları yenile” yalnızca IP / access code günceller.
            </p>
          </div>
          <div className="yazicilar-actions">
            <button
              type="button"
              className="yazicilar-refresh"
              disabled={loading || busy}
              title="Studio conf + LAN taraması — isim/model dokunulmaz"
              onClick={() => void post({ action: "healCredentials" })}
            >
              Studio’dan bağları yenile
            </button>
            <button
              type="button"
              className="yazicilar-refresh"
              disabled={loading || busy}
              onClick={() => void post({ action: "importBambu" })}
            >
              Studio’dan bağla
            </button>
            <button
              type="button"
              className="yazicilar-refresh"
              disabled={loading || busy}
              onClick={() => void load(true)}
            >
              <RefreshCw size={16} aria-hidden className={loading ? "animate-spin" : undefined} />
              Yenile
            </button>
          </div>
        </header>

        {error ? <p className="yazicilar-error">{error}</p> : null}

        <div className="yazicilar-stats" aria-label="Özet">
          <div className="yazicilar-stat">
            <strong>{totals?.total ?? "—"}</strong>
            <span>Toplam</span>
          </div>
          <div className="yazicilar-stat is-printing">
            <strong>{totals?.printing ?? "—"}</strong>
            <span>Üretimde</span>
          </div>
          <div className="yazicilar-stat is-finished">
            <strong>{totals?.finished ?? "—"}</strong>
            <span>Tamamlandı</span>
          </div>
          <div className="yazicilar-stat is-idle">
            <strong>{totals?.idle ?? "—"}</strong>
            <span>Boşta</span>
          </div>
          <div className="yazicilar-stat is-offline">
            <strong>{totals?.offline ?? "—"}</strong>
            <span>Çevrimdışı</span>
          </div>
        </div>

        <section className="yazicilar-send" aria-label="Dosya gönder">
          <h3>
            <Send size={14} aria-hidden /> Trendyol klasöründen gönder
          </h3>
          <div className="yazicilar-send-row">
            <select
              value={selectedFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              disabled={busy}
            >
              <option value="">Dosya seç…</option>
              {files.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
            <select
              value={selectedPrinterId}
              onChange={(e) => setSelectedPrinterId(e.target.value)}
              disabled={busy}
            >
              <option value="">Yazıcı seç…</option>
              {(snapshot?.state.printers || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.modelLabel || p.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="yazicilar-refresh"
              disabled={busy || !selectedFile || !selectedPrinterId}
              onClick={() =>
                void post({
                  action: "send",
                  printerId: selectedPrinterId,
                  fileName: selectedFile,
                  startPrint: true,
                })
              }
            >
              Gönder & başlat
            </button>
          </div>
          <p className="yazicilar-meta">
            Kaynak: Masaüstü/trendyol
            {selectedPrinter ? ` · Hedef: ${selectedPrinter.name}` : ""}
            {files.length ? ` · ${files.length} dosya` : ""}
          </p>
        </section>

        {(snapshot?.groups || []).map((group) => (
          <section key={group.id} className="yazicilar-group">
            <div className="yazicilar-group-head">
              <h2>{group.label}</h2>
              <span>{group.printers.length} yazıcı</span>
            </div>
            <div className="yazicilar-grid">
              {group.printers.map((printer) => (
                <PrinterCard
                  key={printer.id}
                  printer={printer}
                  busy={busy}
                  selected={printer.id === selectedPrinterId}
                  onSelect={setSelectedPrinterId}
                  onAck={(id) => void post({ action: "ack", printerId: id })}
                  onRename={(id, name) => void post({ action: "rename", printerId: id, name })}
                  onCycleModel={(id, current) => {
                    const idx = MODEL_CYCLE.indexOf(
                      current as (typeof MODEL_CYCLE)[number],
                    );
                    const next = MODEL_CYCLE[(idx + 1) % MODEL_CYCLE.length];
                    void post({ action: "setModel", printerId: id, modelLabel: next });
                  }}
                />
              ))}
            </div>
          </section>
        ))}

        <section className="yazicilar-events" aria-label="Stok olayları">
          <h3>Otomatik stok</h3>
          {(snapshot?.state.stockEvents || []).length === 0 ? (
            <p className="yazicilar-empty">
              Baskı bitince ve dosya adında barkod/SKU varsa burada stok kaydı görünür.
            </p>
          ) : (
            <ul>
              {snapshot!.state.stockEvents.slice(0, 12).map((evt) => (
                <li key={evt.id} className={evt.ok ? "is-ok" : "is-fail"}>
                  <strong>{evt.printerId}</strong>
                  <span>{evt.detail}</span>
                  <span>{evt.variantKey}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </TrendyolOceanShell>
  );
}
