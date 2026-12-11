import { NextResponse } from "next/server";

import { runAutoInvoicePass } from "@/lib/invoices/auto-pipeline";
import { serverEnv } from "@/lib/env.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = serverEnv.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization");
  return header === `Bearer ${secret}`;
}

/**
 * Catch-up worker when order sync is idle.
 * First processing prefers shipping-labels refresh → runAutoInvoicePass("shipping-sync").
 * Default: no-op unless INVOICE_AUTO_ENABLED=1.
 * Live GIB + Trendyol upload also require INVOICE_AUTO_LIVE=1 + e-belge credentials.
 */
export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pass = await runAutoInvoicePass({ trigger: "cron", limit: 5 });
  return NextResponse.json({
    ok: true,
    ...pass,
  });
}
