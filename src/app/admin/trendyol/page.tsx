import type { Metadata } from "next";

import { TrendyolLobby } from "@/components/admin/trendyol-lobby/trendyol-lobby";
import { requireCatalogWriter } from "@/lib/auth/session";
import {
  isTrendyolConfigured,
  trendyolConfigFlags,
} from "@/providers/trendyol/client";

export const metadata: Metadata = {
  title: "Trendyol · Siparişler",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolPage() {
  await requireCatalogWriter();

  return (
    <TrendyolLobby
      view="siparisler"
      configured={isTrendyolConfigured()}
      flags={trendyolConfigFlags()}
    />
  );
}
