import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-page";
import { ShippingLabelsPanel } from "@/components/admin/shipping-labels/shipping-labels-panel";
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
    <>
      <AdminPageHeader eyebrow="Trendyol" title="Barkod" />
      <ShippingLabelsPanel />
    </>
  );
}
