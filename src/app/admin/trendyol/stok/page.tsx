import type { Metadata } from "next";

import { StockOceanGlass } from "@/components/admin/workshop-stock/stock-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Stok",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolStockPage() {
  await requireCatalogWriter();
  return <StockOceanGlass />;
}
