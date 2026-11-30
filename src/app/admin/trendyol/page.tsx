import type { Metadata } from "next";

import { AdminPageHeader } from "@/components/admin/admin-page";
import { TrendyolPrepBoard } from "@/components/admin/trendyol-prep/trendyol-prep-board";
import { requireCatalogWriter } from "@/lib/auth/session";
import {
  isTrendyolConfigured,
  trendyolConfigFlags,
} from "@/providers/trendyol/client";

export const metadata: Metadata = {
  title: "Trendyol · İşleme Alınanlar",
};

export const dynamic = "force-dynamic";

export default async function AdminTrendyolPage() {
  await requireCatalogWriter();

  return (
    <>
      <AdminPageHeader eyebrow="Trendyol" title="İşleme Alınanlar" />
      <TrendyolPrepBoard
        configured={isTrendyolConfigured()}
        flags={trendyolConfigFlags()}
      />
    </>
  );
}
