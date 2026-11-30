import { NextResponse } from "next/server";

import { loadPrepBoard } from "@/domain/shipping-labels/prep-service";
import { getAdminSessionViewer } from "@/lib/auth/session";
import {
  canManageCatalog,
  isLilDiscOnlyStaff,
} from "@/lib/catalog/authorization";
import { setCargoReady } from "@/lib/shipping-labels/local-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requirePrepAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

export async function GET() {
  const viewer = await requirePrepAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }
  try {
    const board = await loadPrepBoard();
    return NextResponse.json(board);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Hazırlık listesi alınamadı." },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  const viewer = await requirePrepAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }
  let body: { action?: string; packageId?: string; ready?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }
  if (body.action !== "cargoReady" || !body.packageId) {
    return NextResponse.json({ error: "Geçersiz işlem." }, { status: 422 });
  }
  await setCargoReady(body.packageId, Boolean(body.ready));
  return NextResponse.json({
    ok: true,
    packageId: body.packageId,
    ready: Boolean(body.ready),
  });
}
