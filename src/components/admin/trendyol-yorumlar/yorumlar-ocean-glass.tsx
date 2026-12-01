"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MessageSquareText, RefreshCw, Send } from "lucide-react";

import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";
import { hardAdminError } from "@/lib/admin/hard-admin-error";
import { cn } from "@/lib/utils";
import type { TrendyolQuestion } from "@/domain/trendyol/qna-types";

import "@/styles/yorumlar-ocean-glass.css";

type StatusFilter =
  | "ALL"
  | "WAITING_FOR_ANSWER"
  | "ANSWERED"
  | "WAITING_FOR_APPROVE"
  | "REPORTED"
  | "REJECTED"
  | "UNANSWERED";

type Snapshot = {
  content: TrendyolQuestion[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  fetchedAt?: string;
  note?: string;
  error?: string;
};

const FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: "WAITING_FOR_ANSWER", label: "Cevap bekleyen" },
  { id: "ALL", label: "Tümü" },
  { id: "ANSWERED", label: "Cevaplanan" },
  { id: "WAITING_FOR_APPROVE", label: "Onay bekleyen" },
];

function statusLabel(status: string) {
  switch (status) {
    case "WAITING_FOR_ANSWER":
      return "Cevap bekliyor";
    case "WAITING_FOR_APPROVE":
      return "Onay bekliyor";
    case "ANSWERED":
      return "Cevaplandı";
    case "REPORTED":
      return "Raporlandı";
    case "REJECTED":
      return "Reddedildi";
    case "UNANSWERED":
      return "Süresi doldu";
    default:
      return status;
  }
}

function formatWhen(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function YorumlarOceanGlass() {
  const [filter, setFilter] = useState<StatusFilter>("WAITING_FOR_ANSWER");
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [okNote, setOkNote] = useState<string | null>(null);

  const load = useCallback(async (status: StatusFilter) => {
    setLoading(true);
    setError(null);
    setOkNote(null);
    try {
      const response = await fetch(
        `/api/admin/trendyol-yorumlar?status=${encodeURIComponent(status)}&size=50`,
        { cache: "no-store" },
      );
      const json = (await response.json()) as Snapshot;
      if (!response.ok) throw new Error(json.error ?? "Sorular alınamadı.");
      setData(json);
    } catch (err) {
      setData(null);
      setError(hardAdminError(err instanceof Error ? err.message : "Yüklenemedi."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const waitingCount = useMemo(
    () =>
      filter === "WAITING_FOR_ANSWER"
        ? data?.totalElements ?? 0
        : (data?.content ?? []).filter((row) => row.status === "WAITING_FOR_ANSWER").length,
    [data, filter],
  );

  async function sendAnswer(question: TrendyolQuestion) {
    const text = (drafts[question.id] ?? "").trim();
    setBusyId(question.id);
    setError(null);
    setOkNote(null);
    try {
      const response = await fetch("/api/admin/trendyol-yorumlar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "answer", questionId: question.id, text }),
      });
      const json = (await response.json()) as { error?: string; answerId?: number };
      if (!response.ok) throw new Error(json.error ?? "Cevap gönderilemedi.");
      setOkNote(`Cevap gönderildi (#${json.answerId || question.id}).`);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[question.id];
        return next;
      });
      await load(filter);
    } catch (err) {
      setError(hardAdminError(err instanceof Error ? err.message : "Cevap gönderilemedi."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <TrendyolOceanShell theme="siparisler" label="Yorumlar" className="is-yorumlar">
      <div className="yorumlar-panel">
        <header className="yorumlar-head">
          <div>
            <p className="yorumlar-kicker">
              <MessageSquareText aria-hidden className="yorumlar-kicker-icon" />
              Trendyol · anlık API
            </p>
            <h1>Yorumlar / Sorular</h1>
            <p className="yorumlar-lead">
              Müşteri soruları satıcı panelinden önce burada görünür. Yıldızlı ürün
              değerlendirmeleri için Trendyol satıcı API’si yok; o gecikme panel tarafında.
            </p>
          </div>
          <button
            type="button"
            className="yorumlar-refresh"
            disabled={loading}
            onClick={() => void load(filter)}
          >
            <RefreshCw aria-hidden className={cn(loading && "is-spin")} />
            Yenile
          </button>
        </header>

        <div className="yorumlar-tabs" role="tablist" aria-label="Soru filtresi">
          {FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={cn("yorumlar-tab", filter === tab.id && "is-active")}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
              {tab.id === "WAITING_FOR_ANSWER" && waitingCount > 0 ? (
                <span className="yorumlar-badge">{waitingCount}</span>
              ) : null}
            </button>
          ))}
        </div>

        {error ? <p className="yorumlar-error">{error}</p> : null}
        {okNote ? <p className="yorumlar-ok">{okNote}</p> : null}
        {data?.note ? <p className="yorumlar-note">{data.note}</p> : null}

        {loading && !data ? <p className="yorumlar-muted">Yükleniyor…</p> : null}

        {!loading && data && data.content.length === 0 ? (
          <p className="yorumlar-muted">Bu filtrede soru yok.</p>
        ) : null}

        <ul className="yorumlar-list">
          {(data?.content ?? []).map((row) => {
            const canAnswer = row.status === "WAITING_FOR_ANSWER";
            const draft = drafts[row.id] ?? "";
            return (
              <li key={row.id} className={cn("yorumlar-card", canAnswer && "is-waiting")}>
                <div className="yorumlar-card-media">
                  {row.imageUrl ? (
                    <Image
                      src={row.imageUrl}
                      alt=""
                      width={72}
                      height={72}
                      unoptimized
                    />
                  ) : (
                    <span className="yorumlar-media-fallback" aria-hidden />
                  )}
                </div>
                <div className="yorumlar-card-body">
                  <div className="yorumlar-card-meta">
                    <span className={cn("yorumlar-status", `is-${row.status.toLowerCase()}`)}>
                      {statusLabel(row.status)}
                    </span>
                    <time dateTime={new Date(row.creationDate).toISOString()}>
                      {formatWhen(row.creationDate)}
                    </time>
                  </div>
                  <p className="yorumlar-product">{row.productName || row.productMainId || "Ürün"}</p>
                  <p className="yorumlar-text">{row.text}</p>
                  {row.answer?.text ? (
                    <div className="yorumlar-answer">
                      <strong>Cevabın</strong>
                      <p>{row.answer.text}</p>
                      {row.answeredDateMessage ? (
                        <span className="yorumlar-muted">{row.answeredDateMessage}</span>
                      ) : null}
                    </div>
                  ) : null}
                  {canAnswer ? (
                    <div className="yorumlar-reply">
                      <textarea
                        value={draft}
                        rows={3}
                        placeholder="Cevabını yaz (en az 10 karakter)…"
                        onChange={(event) =>
                          setDrafts((prev) => ({ ...prev, [row.id]: event.target.value }))
                        }
                      />
                      <button
                        type="button"
                        disabled={busyId === row.id || draft.trim().length < 10}
                        onClick={() => void sendAnswer(row)}
                      >
                        <Send aria-hidden />
                        Cevapla
                      </button>
                    </div>
                  ) : null}
                  {row.webUrl ? (
                    <a
                      className="yorumlar-link"
                      href={row.webUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ürünü aç
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        {data ? (
          <p className="yorumlar-foot">
            {data.totalElements} kayıt · çekildi{" "}
            {data.fetchedAt ? formatWhen(Date.parse(data.fetchedAt)) : "—"}
          </p>
        ) : null}
      </div>
    </TrendyolOceanShell>
  );
}
