import type { Metadata } from "next";

import { MuhasebeOceanGlass } from "@/components/admin/trendyol-muhasebe/muhasebe-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Muhasebe",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolMuhasebePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  await requireCatalogWriter();
  const query = await searchParams;
  const tabRaw = Array.isArray(query.tab) ? query.tab[0] : query.tab;
  const initialTab = tabRaw === "faturalar" ? "faturalar" : "satislar";
  return <MuhasebeOceanGlass initialTab={initialTab} />;
}
