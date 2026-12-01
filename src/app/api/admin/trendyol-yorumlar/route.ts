import { NextResponse } from "next/server";

import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  answerTrendyolQuestion,
  fetchTrendyolQuestions,
  type TrendyolQuestionStatus,
} from "@/providers/trendyol/qna";
import { fetchMerchantStarReviews } from "@/providers/trendyol/product-reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function requireAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

const STATUSES = new Set<TrendyolQuestionStatus | "ALL">([
  "ALL",
  "WAITING_FOR_ANSWER",
  "WAITING_FOR_APPROVE",
  "ANSWERED",
  "REPORTED",
  "REJECTED",
  "UNANSWERED",
]);

export async function GET(request: Request) {
  const viewer = await requireAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  const url = new URL(request.url);
  const view = (url.searchParams.get("view") || "questions").toLowerCase();

  if (view === "stars" || view === "reviews") {
    try {
      const snapshot = await fetchMerchantStarReviews({
        productLimit: Number(url.searchParams.get("productLimit") ?? 28),
      });
      return NextResponse.json(snapshot);
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : "Yıldızlı yorumlar alınamadı.",
        },
        { status: 502 },
      );
    }
  }

  const statusRaw = (url.searchParams.get("status") || "ALL").toUpperCase();
  const status = STATUSES.has(statusRaw as TrendyolQuestionStatus | "ALL")
    ? (statusRaw as TrendyolQuestionStatus | "ALL")
    : "ALL";
  const page = Number(url.searchParams.get("page") ?? 0);
  const size = Number(url.searchParams.get("size") ?? 50);

  try {
    const snapshot = await fetchTrendyolQuestions({
      page: Number.isFinite(page) ? page : 0,
      size: Number.isFinite(size) ? size : 50,
      status,
    });
    return NextResponse.json({
      ...snapshot,
      fetchedAt: new Date().toISOString(),
      note:
        "Müşteri soruları Trendyol QnA API’den anlık çekilir. Yıldızlı değerlendirmeler için üstteki “Yıldız yorumlar” sekmesine bak.",
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sorular alınamadı." },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  const viewer = await requireAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  let body: { action?: string; questionId?: number; text?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  if (body.action !== "answer") {
    return NextResponse.json({ error: "Bilinmeyen işlem." }, { status: 400 });
  }

  try {
    const result = await answerTrendyolQuestion({
      questionId: Number(body.questionId),
      text: String(body.text ?? ""),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Cevap gönderilemedi." },
      { status: 400 },
    );
  }
}
