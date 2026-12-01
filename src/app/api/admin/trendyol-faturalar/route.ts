import { NextResponse } from "next/server";

import type { InvoiceQueueFilter } from "@/domain/invoices/types";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  confirmInvoiceIssue,
  loadFaturalarSnapshot,
  openFaturalarRobomSession,
  previewFaturalarDraft,
  retryFaturalarUpload,
} from "@/lib/invoices/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

function parseFilter(raw: string | null): InvoiceQueueFilter {
  if (raw === "all" || raw === "yukleme_bekliyor" || raw === "tamamlanan") return raw;
  return "kesilmemis";
}

export async function GET(request: Request) {
  const viewer = await requireAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  const filter = parseFilter(new URL(request.url).searchParams.get("filter"));
  try {
    const snapshot = await loadFaturalarSnapshot(filter);
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Faturalar alınamadı." },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  const viewer = await requireAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  let body: {
    action?: string;
    orderNumber?: string;
    packageId?: string;
    packageIds?: string[];
    buyerName?: string;
    orderDate?: string;
    amountTry?: number | null;
    trendyolInvoiceStatus?: string | null;
    confirm?: boolean;
    viaUiBridge?: boolean;
    simulate?: "success" | "timeout" | "already_issued" | "upload_fail" | "double_click";
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  if (body.action === "openRobomSession") {
    try {
      const status = await openFaturalarRobomSession();
      return NextResponse.json(status);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Oturum açılamadı." },
        { status: 502 },
      );
    }
  }

  if (body.action === "preview") {
    if (!body.orderNumber) {
      return NextResponse.json({ error: "Sipariş numarası gerekli." }, { status: 422 });
    }
    const result = await previewFaturalarDraft({
      orderNumber: body.orderNumber,
      buyerName: body.buyerName ?? "",
      amountTry: body.amountTry ?? null,
    });
    return NextResponse.json(result, {
      status: result.ok || result.code === "ALREADY_ISSUED" ? 200 : 409,
    });
  }

  if (body.action === "retryUpload") {
    if (!body.orderNumber || !body.packageId) {
      return NextResponse.json({ error: "Sipariş ve paket gerekli." }, { status: 422 });
    }
    const result = await retryFaturalarUpload({
      orderNumber: body.orderNumber,
      packageId: body.packageId,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  }

  if (body.action === "issue") {
    if (!body.orderNumber || !body.confirm) {
      return NextResponse.json({ error: "Onay ve sipariş numarası gerekli." }, { status: 422 });
    }
    const sandbox = process.env.INVOICE_SANDBOX === "1";
    const simulate = sandbox ? body.simulate : undefined;
    const result = await confirmInvoiceIssue({
      orderNumber: body.orderNumber,
      packageIds: body.packageIds ?? (body.packageId ? [body.packageId] : []),
      packageId: body.packageId,
      buyerName: body.buyerName ?? "Alıcı yok",
      orderDate: body.orderDate ?? "",
      amountTry: body.amountTry ?? null,
      trendyolInvoiceStatus: body.trendyolInvoiceStatus ?? null,
      confirm: true,
      viaUiBridge: body.viaUiBridge !== false,
      simulate,
    });
    return NextResponse.json(result, {
      status: result.ok ? 200 : result.liveBlocked ? 501 : 409,
    });
  }

  return NextResponse.json({ error: "Geçersiz işlem." }, { status: 422 });
}
