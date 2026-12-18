import { NextResponse } from "next/server";

import {
  markOpenPrintedAndArmAuto,
  playDemoScenario,
  refreshShippingLabels,
  updateAutoPrint,
} from "@/domain/shipping-labels/service";
import { getAdminSessionViewer } from "@/lib/auth/session";
import {
  canManageCatalog,
  isLilDiscOnlyStaff,
} from "@/lib/catalog/authorization";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireShippingAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

export async function GET() {
  const viewer = await requireShippingAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }
  try {
    const result = await refreshShippingLabels();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Siparişler alınamadı." },
      { status: 502 },
    );
  }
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
    autoPrintEnabled?: boolean;
    scenario?: string;
  };
  try {
    if (body.action === "autoPrint") {
      await updateAutoPrint(Boolean(body.autoPrintEnabled));
      return NextResponse.json(await refreshShippingLabels());
    }
    if (body.action === "markPrintedArmAuto") {
      return NextResponse.json(await markOpenPrintedAndArmAuto());
    }
    if (body.action === "demoScenario") {
      const scenario = body.scenario;
      if (
        scenario !== "baseline" &&
        scenario !== "new_package" &&
        scenario !== "repeat_package" &&
        scenario !== "tracking_arrives" &&
        scenario !== "cancel" &&
        scenario !== "disconnect"
      ) {
        return NextResponse.json({ error: "Geçersiz senaryo." }, { status: 422 });
      }
      try {
        const result = await playDemoScenario(scenario);
        return NextResponse.json(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Demo senaryosu uygulanamadı.";
        return NextResponse.json(
          { error: message },
          { status: message.includes("Canlı Trendyol") ? 409 : 502 },
        );
      }
    }
    const result = await refreshShippingLabels();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "İşlem başarısız." },
      { status: 502 },
    );
  }
}
