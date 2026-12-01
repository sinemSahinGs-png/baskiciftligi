import type { Metadata } from "next";

import { PackingOceanGlass } from "@/components/admin/trendyol-lobby/packing-ocean-glass";
import { requireCatalogWriter } from "@/lib/auth/session";
import {
  isTrendyolConfigured,
  trendyolConfigFlags,
} from "@/providers/trendyol/client";

export const metadata: Metadata = {
  title: "Trendyol · Paketleme",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolPackingPage() {
  await requireCatalogWriter();

  return (
    <PackingOceanGlass
      configured={isTrendyolConfigured()}
      flags={trendyolConfigFlags()}
    />
  );
}
