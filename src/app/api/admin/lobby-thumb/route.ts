import { NextResponse } from "next/server";

import { isAllowedLobbyImageHost } from "@/lib/shipping-labels/lobby-image-src";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;

export async function GET(request: Request) {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return new NextResponse("Yetkisiz.", { status: 401 });
  }

  const src = new URL(request.url).searchParams.get("src") ?? "";
  let parsed: URL;
  try {
    parsed = new URL(src);
  } catch {
    return new NextResponse("Geçersiz görsel.", { status: 400 });
  }
  if (parsed.protocol !== "https:" || !isAllowedLobbyImageHost(parsed.hostname)) {
    return new NextResponse("Geçersiz görsel.", { status: 400 });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      redirect: "manual",
      headers: { Accept: "image/*" },
      cache: "force-cache",
    });
    if (!upstream.ok) {
      return new NextResponse("Görsel yok.", { status: 404 });
    }
    const contentType = upstream.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) {
      return new NextResponse("Görsel yok.", { status: 404 });
    }
    const length = Number(upstream.headers.get("content-length") ?? "0");
    if (length > MAX_BYTES) {
      return new NextResponse("Görsel yok.", { status: 404 });
    }
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=86400",
      },
    });
  } catch {
    return new NextResponse("Görsel yok.", { status: 502 });
  }
}
