import type { Metadata } from "next";

import { MuhasebeGptChat } from "@/components/admin/trendyol-muhasebe/muhasebe-gpt-chat";
import { requireCatalogWriter } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Trendyol · Muhasebe",
};

export const dynamic = "force-dynamic";

const STORE_CHAT =
  process.env.NEXT_PUBLIC_CHATGPT_MUHASEBE_URL?.trim() || "https://chatgpt.com/";

export default async function AdminTrendyolMuhasebePage() {
  await requireCatalogWriter();
  return <MuhasebeGptChat chatUrl={STORE_CHAT} />;
}
