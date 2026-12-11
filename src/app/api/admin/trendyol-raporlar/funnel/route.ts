import { NextResponse } from "next/server";

import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  importFunnelCsvText,
  readFunnelCache,
} from "@/lib/trendyol/funnel-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }
  const funnel = await readFunnelCache();
  return NextResponse.json(funnel);
}

export async function POST(request: Request) {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let text = "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (file && typeof file === "object" && "text" in file) {
        text = await (file as File).text();
      } else {
        text = String(form.get("text") ?? "");
      }
    } else if (contentType.includes("application/json")) {
      const json = (await request.json()) as { text?: string };
      text = json.text ?? "";
    } else {
      text = await request.text();
    }

    if (!text.trim()) {
      return NextResponse.json({ error: "Dosya veya metin boş." }, { status: 400 });
    }

    // .xlsx binary gelirse reddet — CSV/TSV iste
    if (text.includes("PK\u0003\u0004") || text.startsWith("PK")) {
      return NextResponse.json(
        {
          error:
            "Excel (.xlsx) ham yüklenemez. Panelde Excel indir → Google Sheets/Excel’de CSV olarak kaydet veya tabloyu kopyalayıp yapıştır.",
        },
        { status: 400 },
      );
    }

    const funnel = await importFunnelCsvText(text);
    return NextResponse.json(funnel);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "İçe aktarım başarısız." },
      { status: 400 },
    );
  }
}
