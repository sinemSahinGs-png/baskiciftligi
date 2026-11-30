import { NextResponse } from "next/server";

import {
  claimPrintJob,
  holdPrintJob,
  lookupByTracking,
  queueManualPrint,
  queueNextSequential,
  queuePrintReadyBatch,
  recordPrintResult,
  resetSequentialProgress,
  resolveCheckPrint,
  resumePrintQueue,
} from "@/domain/shipping-labels/service";
import { getAdminSessionViewer } from "@/lib/auth/session";
import {
  canManageCatalog,
  isLilDiscOnlyStaff,
} from "@/lib/catalog/authorization";
import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireShippingAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

export async function POST(request: Request) {
  const viewer = await requireShippingAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }
  const body = json as {
    action?: string;
    tabId?: string;
    packageId?: string;
    cargoTrackingNumber?: string;
    outcome?: "printed" | "needs_check" | "release";
    mode?: "auto" | "manual";
    reason?: string;
    holdMs?: number;
    confirmReprint?: boolean;
    limit?: number;
    resolution?: "printed" | "retry";
  };

  if (body.action === "lookup" && typeof body.cargoTrackingNumber === "string") {
    const result = await lookupByTracking(body.cargoTrackingNumber);
    return NextResponse.json(result);
  }

  if (body.action === "manual" && body.packageId) {
    const state = await queueManualPrint(body.packageId, {
      confirmReprint: Boolean(body.confirmReprint),
    });
    return NextResponse.json({ state });
  }

  if (body.action === "batch") {
    const limit = typeof body.limit === "number" ? body.limit : undefined;
    const state = await queuePrintReadyBatch(limit);
    return NextResponse.json({ state });
  }

  if (body.action === "sequential") {
    const result = await queueNextSequential();
    return NextResponse.json(result);
  }

  if (body.action === "resetSequential") {
    const state = await resetSequentialProgress();
    return NextResponse.json({ state });
  }

  if (body.action === "resumeQueue") {
    const result = await resumePrintQueue();
    return NextResponse.json(result);
  }

  if (
    body.action === "resolveCheck" &&
    body.packageId &&
    (body.resolution === "printed" || body.resolution === "retry")
  ) {
    const state = await resolveCheckPrint(body.packageId, body.resolution);
    return NextResponse.json({ state });
  }

  if (
    body.action === "hold" &&
    body.packageId &&
    body.cargoTrackingNumber &&
    body.reason
  ) {
    const state = await holdPrintJob({
      packageId: body.packageId,
      cargoTrackingNumber: body.cargoTrackingNumber,
      reason: body.reason,
      holdMs: typeof body.holdMs === "number" ? body.holdMs : undefined,
    });
    return NextResponse.json({ state });
  }

  if (body.action === "claim" && body.tabId) {
    const result = await claimPrintJob(body.tabId);
    return NextResponse.json(result);
  }

  if (
    body.action === "result" &&
    body.packageId &&
    body.cargoTrackingNumber &&
    body.outcome &&
    body.mode
  ) {
    if (
      body.outcome !== "release" &&
      !isValidCargoTrackingNumber(body.cargoTrackingNumber)
    ) {
      return NextResponse.json({ error: "Takip numarası geçersiz." }, { status: 422 });
    }
    const state = await recordPrintResult({
      packageId: body.packageId,
      cargoTrackingNumber: body.cargoTrackingNumber,
      outcome: body.outcome,
      mode: body.mode,
      reason: typeof body.reason === "string" ? body.reason : undefined,
    });
    return NextResponse.json({ state });
  }

  return NextResponse.json({ error: "Geçersiz işlem." }, { status: 422 });
}
