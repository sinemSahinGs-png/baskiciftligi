import { NextResponse } from "next/server";

import {
  buildMuhasebeSnapshot,
  resolveMuhasebeWindow,
  type MuhasebePeriod,
} from "@/domain/workshop-stock/muhasebe";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import { loadSalesPackagesForWindow } from "@/lib/workshop-stock/sales-window";
import { loadWorkshopStock } from "@/lib/workshop-stock/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parsePeriod(search: URLSearchParams): MuhasebePeriod {
  const kind = search.get("period") ?? "today";
  if (kind === "yesterday") return { kind: "yesterday" };
  if (kind === "this_month") return { kind: "this_month" };
  if (kind === "last_month") return { kind: "last_month" };
  if (kind === "range") {
    return {
      kind: "range",
      fromIso: search.get("from") || new Date().toISOString(),
      toIso: search.get("to") || new Date().toISOString(),
    };
  }
  return { kind: "today" };
}

export async function GET(request: Request) {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  const period = parsePeriod(new URL(request.url).searchParams);
  const nowMs = Date.now();
  const window = resolveMuhasebeWindow(period, nowMs);
  const [{ packages, source, note }, stock] = await Promise.all([
    loadSalesPackagesForWindow(window.fromMs, window.toMs),
    loadWorkshopStock(),
  ]);

  let filamentTry = 0;
  let filamentHits = 0;
  for (const movement of stock.movements) {
    if (movement.kind !== "filament" || movement.reason !== "production") continue;
    const at = Date.parse(movement.at);
    if (!Number.isFinite(at) || at < window.fromMs || at > window.toMs) continue;
    if (movement.costPerGramTry == null) continue;
    filamentTry += Math.abs(movement.delta) * movement.costPerGramTry;
    filamentHits += 1;
  }

  const snapshot = buildMuhasebeSnapshot({
    packages,
    period,
    nowMs,
    filamentCostTry: filamentHits > 0 ? Math.round(filamentTry * 100) / 100 : null,
    packagingCostTry: null,
  });
  snapshot.source = source;
  snapshot.coverageNote = `${snapshot.coverageNote} Canlı kaynak notu: ${note}`;

  return NextResponse.json(snapshot);
}
