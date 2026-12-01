"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MessageSquareText, RefreshCw, Send, Star } from "lucide-react";

import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";
import { hardAdminError } from "@/lib/admin/hard-admin-error";
import { cn } from "@/lib/utils";
import type { TrendyolProductStarReview } from "@/domain/trendyol/product-review-types";
import type { TrendyolQuestion } from "@/domain/trendyol/qna-types";

import "@/styles/yorumlar-ocean-glass.css";

type Mode = "questions" | "stars";

type StatusFilter =
  | "ALL"
  | "WAITING_FOR_ANSWER"
  | "ANSWERED"
  | "WAITING_FOR_APPROVE"
  | "REPORTED"
  | "REJECTED"
  | "UNANSWERED";

type QuestionsSnapshot = {
  content: TrendyolQuestion[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  fetchedAt?: string;
  note?: string;
  error?: string;
};

type StarsSnapshot = {
  content: TrendyolProductStarReview[];
  productCount: number;
  scannedProducts: number;
  ratingSummaryCount?: number;
  reviewCount?: number;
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

function formatDay(isoDate: string) {
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return isoDate || "—";
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(ms));
}

function StarsRow({ rating }: { rating: number }) {
  return (
    <span className="yorumlar-stars" aria-label={`${rating} yıldız`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          aria-hidden
          className={cn(index < rating && "is-on")}
          fill={index < rating ? "currentColor" : "none"}
        />
      ))}
    </span>
  );
}

export function YorumlarOceanGlass() {
  const [mode, setMode] = useState<Mode>("stars");
  const [filter, setFilter] = useState<StatusFilter>("WAITING_FOR_ANSWER");
  const [questions, setQuestions] = useState<QuestionsSnapshot | null>(null);
  const [stars, setStars] = useState<StarsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [okNote, setOkNote] = useState<string | null>(null);

  const loadQuestions = useCallback(async (status: StatusFilter) => {
    setLoading(true);
    setError(null);
    setOkNote(null);
    try {
      const response = await fetch(
        `/api/admin/trendyol-yorumlar?status=${encodeURIComponent(status)}&size=50`,
        { cache: "no-store" },
      );
      const json = (await response.json()) as QuestionsSnapshot;
      if (!response.ok) throw new Error(json.error ?? "Sorular alınamadı.");
      setQuestions(json);
    } catch (err) {
      setQuestions(null);
      setError(hardAdminError(err instanceof Error ? err.message : "Yüklenemedi."));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadStars = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOkNote(null);
    try {
      const response = await fetch(`/api/admin/trendyol-yorumlar?view=stars`, {
        cache: "no-store",
      });
      const json = (await response.json()) as StarsSnapshot;
      if (!response.ok) throw new Error(json.error ?? "Yorumlar alınamadı.");
      setStars(json);
    } catch (err) {
      setStars(null);
      setError(hardAdminError(err instanceof Error ? err.message : "Yüklenemedi."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "stars") void loadStars();
    else void loadQuestions(filter);
  }, [mode, filter, loadStars, loadQuestions]);

  const waitingCount = useMemo(
    () =>
      filter === "WAITING_FOR_ANSWER"
        ? questions?.totalElements ?? 0
        : (questions?.content ?? []).filter((row) => row.status === "WAITING_FOR_ANSWER")
            .length,
    [questions, filter],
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
      await loadQuestions(filter);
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
              Trendyol · müşteri sayfası + QnA
            </p>
            <h1>Yorumlar / Sorular</h1>
            <p className="yorumlar-lead">
              Ürün puanları ve metinli yorumlar müşteri ürün sayfasından çekilir.
              Sorular resmi QnA API’den gelir.
            </p>
          </div>
          <button
            type="button"
            className="yorumlar-refresh"
            disabled={loading}
            onClick={() => {
              if (mode === "stars") void loadStars();
              else void loadQuestions(filter);
            }}
          >
            <RefreshCw aria-hidden className={cn(loading && "is-spin")} />
            Yenile
          </button>
        </header>

        <div className="yorumlar-tabs" role="tablist" aria-label="Görünüm">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "stars"}
            className={cn("yorumlar-tab", mode === "stars" && "is-active")}
            onClick={() => setMode("stars")}
          >
            Puan / yorum
            {stars && (stars.reviewCount ?? stars.content.length) > 0 ? (
              <span className="yorumlar-badge">
                {stars.reviewCount ?? stars.content.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "questions"}
            className={cn("yorumlar-tab", mode === "questions" && "is-active")}
            onClick={() => setMode("questions")}
          >
            Sorular
            {waitingCount > 0 ? <span className="yorumlar-badge">{waitingCount}</span> : null}
          </button>
        </div>

        {mode === "questions" ? (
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
        ) : null}

        {error ? <p className="yorumlar-error">{error}</p> : null}
        {okNote ? <p className="yorumlar-ok">{okNote}</p> : null}
        {mode === "stars" && stars?.note ? <p className="yorumlar-note">{stars.note}</p> : null}
        {mode === "questions" && questions?.note ? (
          <p className="yorumlar-note">{questions.note}</p>
        ) : null}

        {loading && !(mode === "stars" ? stars : questions) ? (
          <p className="yorumlar-muted">
            {mode === "stars" ? "Ürün sayfalarından yorumlar okunuyor…" : "Yükleniyor…"}
          </p>
        ) : null}

        {mode === "stars" ? (
          <>
            {!loading && stars && stars.content.length === 0 ? (
              <p className="yorumlar-muted">
                Taranan {stars.scannedProducts} üründe puan/yorum bulunamadı.
              </p>
            ) : null}
            <ul className="yorumlar-list">
              {(stars?.content ?? []).map((row) => {
                const isSummary = row.kind === "summary";
                const silent =
                  (row.aggregateRatingCount ?? 0) - (row.aggregateCommentCount ?? 0);
                return (
                  <li
                    key={row.id}
                    className={cn("yorumlar-card", isSummary && "is-rating-summary")}
                  >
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
                        {isSummary ? (
                          <span className="yorumlar-status is-rating">Ürün puanı</span>
                        ) : (
                          <StarsRow rating={row.rating} />
                        )}
                        {isSummary ? (
                          <span className="yorumlar-muted">
                            {(row.aggregateRating ?? row.rating).toFixed(1)} / 5
                          </span>
                        ) : (
                          <time dateTime={row.datePublished}>
                            {formatDay(row.datePublished)}
                          </time>
                        )}
                      </div>
                      <p className="yorumlar-product">{row.productName}</p>
                      {isSummary ? (
                        <p className="yorumlar-text">
                          <StarsRow
                            rating={Math.round(row.aggregateRating ?? row.rating)}
                          />{" "}
                          <strong>
                            {(row.aggregateRating ?? row.rating).toFixed(1)}
                          </strong>
                          {" · "}
                          {row.aggregateRatingCount ?? 0} değerlendirme
                          {" · "}
                          {row.aggregateCommentCount ?? 0} yorum
                          {silent > 0 ? ` · ${silent} yorumsuz puan` : ""}
                        </p>
                      ) : (
                        <>
                          <p className="yorumlar-author">{row.authorName}</p>
                          <p className="yorumlar-text">
                            {row.body.trim()
                              ? row.body
                              : "Sadece puan (yorum yazılmamış)."}
                          </p>
                        </>
                      )}
                      {row.productUrl ? (
                        <a
                          className="yorumlar-link"
                          href={row.productUrl}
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
            {stars ? (
              <p className="yorumlar-foot">
                {stars.ratingSummaryCount ?? 0} ürün puanı · {stars.reviewCount ?? 0}{" "}
                yorum · {stars.productCount} ürün · tarandı {stars.scannedProducts} ·
                çekildi{" "}
                {stars.fetchedAt ? formatWhen(Date.parse(stars.fetchedAt)) : "—"}
              </p>
            ) : null}
          </>
        ) : (
          <>
            {!loading && questions && questions.content.length === 0 ? (
              <p className="yorumlar-muted">Bu filtrede soru yok.</p>
            ) : null}
            <ul className="yorumlar-list">
              {(questions?.content ?? []).map((row) => {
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
                      <p className="yorumlar-product">
                        {row.productName || row.productMainId || "Ürün"}
                      </p>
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
                              setDrafts((prev) => ({
                                ...prev,
                                [row.id]: event.target.value,
                              }))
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
            {questions ? (
              <p className="yorumlar-foot">
                {questions.totalElements} kayıt · çekildi{" "}
                {questions.fetchedAt ? formatWhen(Date.parse(questions.fetchedAt)) : "—"}
              </p>
            ) : null}
          </>
        )}
      </div>
    </TrendyolOceanShell>
  );
}
