import type { Metadata } from "next";

import { YazicilarOceanGlass } from "@/components/admin/printer-farm/yazicilar-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Yazıcılar",
};

export const dynamic = "force-dynamic";

export default async function AdminYazicilarPage() {
  await requireCatalogWriter();
  return <YazicilarOceanGlass />;
}
