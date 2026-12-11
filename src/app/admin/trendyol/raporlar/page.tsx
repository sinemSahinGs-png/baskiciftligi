import type { Metadata } from "next";

import { RaporlarOceanGlass } from "@/components/admin/trendyol-raporlar/raporlar-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Raporlar",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolRaporlarPage() {
  await requireCatalogWriter();
  return <RaporlarOceanGlass />;
}
