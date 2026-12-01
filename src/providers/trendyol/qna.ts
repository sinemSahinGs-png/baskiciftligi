import "server-only";

import type {
  TrendyolQuestionStatus,
  TrendyolQuestionsPage,
} from "@/domain/trendyol/qna-types";
import { serverEnv } from "@/lib/env.server";
import { isTrendyolConfigured } from "@/providers/trendyol/client";

export type {
  TrendyolQuestion,
  TrendyolQuestionStatus,
  TrendyolQuestionsPage,
} from "@/domain/trendyol/qna-types";

const APIGW = "https://apigw.trendyol.com";

function authHeaders(): HeadersInit {
  const sellerId = serverEnv.TRENDYOL_SELLER_ID ?? "";
  const integrator = (process.env.TRENDYOL_INTEGRATOR_NAME ?? "SelfIntegration").trim();
  const token = Buffer.from(
    `${serverEnv.TRENDYOL_API_KEY}:${serverEnv.TRENDYOL_API_SECRET}`,
    "utf8",
  ).toString("base64");
  return {
    Authorization: `Basic ${token}`,
    "User-Agent": `${sellerId} - ${integrator || "SelfIntegration"}`,
    storeFrontCode: serverEnv.TRENDYOL_STOREFRONT ?? "TR",
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

function sellerId() {
  return serverEnv.TRENDYOL_SELLER_ID ?? "";
}

/** Son 14 gün (Trendyol üst sınır). */
export function defaultQnaWindowMs(nowMs = Date.now()) {
  const endDate = nowMs;
  const startDate = endDate - 14 * 24 * 60 * 60 * 1000;
  return { startDate, endDate };
}

export async function fetchTrendyolQuestions(options?: {
  page?: number;
  size?: number;
  status?: TrendyolQuestionStatus | "ALL";
  barcode?: string;
}): Promise<TrendyolQuestionsPage> {
  if (!isTrendyolConfigured()) {
    throw new Error("Trendyol API bilgileri tanımlı değil.");
  }

  const page = Math.max(0, options?.page ?? 0);
  const size = Math.min(50, Math.max(1, options?.size ?? 50));
  const { startDate, endDate } = defaultQnaWindowMs();
  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
    startDate: String(startDate),
    endDate: String(endDate),
    orderByField: "CreatedDate",
    orderByDirection: "DESC",
  });
  if (options?.status && options.status !== "ALL") {
    params.set("status", options.status);
  }
  if (options?.barcode?.trim()) {
    params.set("barcode", options.barcode.trim());
  }

  const url = `${APIGW}/integration/qna/sellers/${sellerId()}/questions/filter?${params}`;
  const response = await fetch(url, { headers: authHeaders(), cache: "no-store" });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Trendyol soru API ${response.status}: ${text.slice(0, 180)}`);
  }
  const json = JSON.parse(text || "{}") as Partial<TrendyolQuestionsPage>;
  return {
    content: Array.isArray(json.content) ? json.content : [],
    page: Number(json.page ?? page) || page,
    size: Number(json.size ?? size) || size,
    totalElements: Number(json.totalElements ?? 0) || 0,
    totalPages: Number(json.totalPages ?? 0) || 0,
  };
}

export async function answerTrendyolQuestion(input: {
  questionId: number;
  text: string;
}): Promise<{ answerId: number }> {
  if (!isTrendyolConfigured()) {
    throw new Error("Trendyol API bilgileri tanımlı değil.");
  }
  const text = input.text.trim();
  if (text.length < 10) throw new Error("Cevap en az 10 karakter olmalı.");
  if (text.length > 2000) throw new Error("Cevap en fazla 2000 karakter olabilir.");

  const url = `${APIGW}/integration/qna/sellers/${sellerId()}/questions/${input.questionId}/answers`;
  const response = await fetch(url, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ text }),
    cache: "no-store",
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Cevap gönderilemedi (${response.status}): ${body.slice(0, 220)}`);
  }
  const json = JSON.parse(body || "{}") as { answerId?: number };
  return { answerId: Number(json.answerId ?? 0) || 0 };
}
