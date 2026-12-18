"use client";

import { useCallback, useEffect, useState } from "react";
import { Bluetooth, Cable, Printer } from "lucide-react";

import { b1Printer } from "@/components/admin/shipping-labels/b1-printer";
import { cn } from "@/lib/utils";

import "@/styles/barkod-quick-mobile.css";

type LinkKind = "usb" | "bluetooth" | null;

export function BarkodQuickMobile() {
  const [text, setText] = useState("");
  const [connected, setConnected] = useState(false);
  const [printerName, setPrinterName] = useState("");
  const [linkKind, setLinkKind] = useState<LinkKind>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("B1 bağla, metni yaz, Yazdır.");
  const [error, setError] = useState<string | null>(null);
  const [secureOk, setSecureOk] = useState(true);

  const syncPrinter = useCallback((name?: string) => {
    const on = b1Printer.isConnected();
    setConnected(on);
    setPrinterName(on ? name || b1Printer.deviceName() || "B1" : "");
    setLinkKind(b1Printer.linkKind());
  }, []);

  useEffect(() => {
    setSecureOk(
      typeof window !== "undefined" &&
        (window.isSecureContext ||
          window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1"),
    );
    const off = b1Printer.subscribe((on, name) => {
      setConnected(on);
      setPrinterName(on ? name || "B1" : "");
      setLinkKind(b1Printer.linkKind());
    });
    void b1Printer.tryResume().then(() => syncPrinter());
    return () => {
      off();
    };
  }, [syncPrinter]);

  async function connectBt() {
    setError(null);
    setStatus("Bluetooth isteniyor…");
    try {
      await b1Printer.connectFromClick();
      syncPrinter();
      setStatus(b1Printer.isConnected() ? "B1 bağlı." : "Bağlantı kurulamadı.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bluetooth bağlanamadı.");
      setStatus("Bağlantı yok.");
    }
  }

  async function connectUsb() {
    setError(null);
    setStatus("USB isteniyor…");
    try {
      await b1Printer.connectUsbFromClick();
      syncPrinter();
      setStatus(b1Printer.isConnected() ? "B1 kablo bağlı." : "USB bağlanamadı.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "USB bağlanamadı.");
      setStatus("Bağlantı yok.");
    }
  }

  async function printNow() {
    const tracking = text.trim();
    if (!tracking) {
      setError("Barkod metni yaz.");
      return;
    }
    if (!b1Printer.isConnected()) {
      try {
        await b1Printer.connectUsbSilent();
      } catch {
        /* ignore */
      }
    }
    if (!b1Printer.isConnected()) {
      setError("Önce B1 bağla (Bluetooth veya Kablo).");
      return;
    }

    setBusy(true);
    setError(null);
    setStatus(`Basılıyor · ${tracking}`);
    try {
      const result = await b1Printer.printTracking(tracking, "", "", "");
      if (!result.ok || !result.confirmed) {
        setError(result.error || "Baskı doğrulanamadı.");
        setStatus(result.waitPrinter ? "B1 bekleniyor." : "Kontrol et.");
        return;
      }
      setStatus(`Basıldı · ${tracking}`);
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Baskı başarısız.");
      setStatus("Hata.");
    } finally {
      setBusy(false);
      syncPrinter();
    }
  }

  return (
    <main className="bq-shell">
      <header className="bq-head">
        <p className="bq-kicker">OCTO STUDIO</p>
        <h1>Barkod</h1>
        <p className="bq-lead">Metni yaz → B1 formatında bas. Sipariş çekilmez.</p>
      </header>

      <div className={cn("bq-pill", connected ? "is-on" : "is-off")}>
        <Printer size={16} aria-hidden />
        {connected
          ? `B1 · ${printerName || (linkKind === "usb" ? "Kablo" : "Bluetooth")}`
          : "B1 · Bağlı değil"}
      </div>

      {!secureOk ? (
        <p className="bq-warn">HTTPS veya localhost gerekli (Bluetooth/USB).</p>
      ) : null}

      <div className="bq-connect">
        <button type="button" className="bq-btn is-ghost" disabled={busy} onClick={() => void connectBt()}>
          <Bluetooth size={18} aria-hidden />
          Bluetooth
        </button>
        <button type="button" className="bq-btn is-ghost" disabled={busy} onClick={() => void connectUsb()}>
          <Cable size={18} aria-hidden />
          Kablo
        </button>
      </div>

      <label className="bq-field">
        <span>Barkod / takip no</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void printNow();
            }
          }}
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Örn. 7280… veya SKU"
          disabled={busy}
        />
      </label>

      <button
        type="button"
        className="bq-btn is-print"
        disabled={busy || !text.trim()}
        onClick={() => void printNow()}
      >
        <Printer size={20} aria-hidden />
        {busy ? "Basılıyor…" : "Yazdır"}
      </button>

      <p className={cn("bq-status", error && "is-err")}>{error || status}</p>
    </main>
  );
}
