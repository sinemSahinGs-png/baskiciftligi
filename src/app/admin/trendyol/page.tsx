import { redirect } from "next/navigation";

import { requireCatalogWriter } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Siparişler lobisi kaldırıldı — Trendyol giriş noktası paketleme. */
export default async function AdminTrendyolPage() {
  await requireCatalogWriter();
  redirect("/admin/trendyol/paketleme");
}
