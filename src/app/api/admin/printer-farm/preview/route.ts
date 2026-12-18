import { NextResponse } from "next/server";

import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import { getOrCreatePreviewPng } from "@/lib/printer-farm/trendyol-library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const url = new URL(request.url);
  const file = url.searchParams.get("file") || "";
  const plate = Number(url.searchParams.get("plate") || "1");
  try {
    const preview = await getOrCreatePreviewPng(file, plate);
    if (!preview) {
      return NextResponse.json({ error: "Önizleme yok" }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(preview.buffer), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Önizleme alınamadı" },
      { status: 500 },
    );
  }
}
