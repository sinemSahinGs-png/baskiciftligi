import type { Metadata } from "next";

import { YorumlarOceanGlass } from "@/components/admin/trendyol-yorumlar/yorumlar-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Yorumlar",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolYorumlarPage() {
  await requireCatalogWriter();
  return <YorumlarOceanGlass />;
}
