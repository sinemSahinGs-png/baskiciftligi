import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ShippingLabelsPanel } from "@/components/admin/shipping-labels/shipping-labels-panel";
import { LobbyWorkspaceFrame } from "@/components/admin/trendyol-lobby/lobby-workspace-frame";
import { requireAdmin } from "@/lib/auth/session";
import { isLilDiscOnlyStaff } from "@/lib/catalog/authorization";

export const metadata: Metadata = {
  title: "Trendyol · Barkod",
};

export const dynamic = "force-dynamic";

export default async function ShippingLabelsPage() {
  const viewer = await requireAdmin();
  if (isLilDiscOnlyStaff(viewer.role)) {
    redirect("/admin/siparisler");
  }

  return (
    <LobbyWorkspaceFrame theme="barkod">
      <div className="station-page">
        <ShippingLabelsPanel />
      </div>
    </LobbyWorkspaceFrame>
  );
}
