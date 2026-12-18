import Link from "next/link";
import { headers } from "next/headers";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import {
  ExternalLink,
  FlaskConical,
  LogOut,
  ShieldCheck,
} from "lucide-react";

import { adminLogoutAction } from "@/app/admin/giris/actions";
import { AdminMark } from "@/components/admin/admin-nav";
import { AdminWorkspaceShell } from "@/components/admin/admin-workspace-shell";
import { OpsAlerts } from "@/components/admin/ops-alerts";
import { getOpsBoard } from "@/domain/admin/ops-board";
import { siteConfig } from "@/config/site";
import { isAdminLoginPath } from "@/lib/auth/admin-password";
import { isLilDiscStaffPathAllowed, requireAdmin } from "@/lib/auth/session";
import { staffRoleLabel } from "@/lib/auth/staff-role";
import { isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import { redirect } from "next/navigation";
import {
  productionFixtureWarning,
  readProductionSafetyFlags,
} from "@/lib/launch/production-flags";
import { AdminMotion } from "@/components/admin/admin-motion";
import { AdminPanorama } from "@/components/admin/admin-panorama";
import { AdminPrintRuntime } from "@/components/admin/admin-print-runtime";
import { ArcadeTheme } from "@/components/admin/arcade-theme";
import "@/styles/trendyol-workspace-nav.css";
import "@/styles/barkod-station.css";
import "@/styles/packing-ocean-glass.css";
import "@/styles/stock-ocean-glass.css";
import "@/styles/muhasebe-ocean-glass.css";
import "@/styles/raporlar-ocean-glass.css";
import "@/styles/yazicilar-ocean-glass.css";
import "@/styles/trendyol-ocean-shell.css";

const arcadeDisplay = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const arcadeSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  if (isAdminLoginPath(pathname)) {
    return (
      <div className="admin-shell min-h-screen">
        {children}
      </div>
    );
  }

  const viewer = await requireAdmin();
  if (isLilDiscOnlyStaff(viewer.role) && !isLilDiscStaffPathAllowed(pathname)) {
    redirect("/admin/lil-disc");
  }
  const ops = isLilDiscOnlyStaff(viewer.role)
    ? null
    : await getOpsBoard().catch(() => null);
  const fixtureWarning = productionFixtureWarning(readProductionSafetyFlags());
  const logout = adminLogoutAction;
  const sceneWorkspace =
    pathname.startsWith("/admin/trendyol") || pathname.startsWith("/admin/siparisler-etiket");

  return (
    <div className={`admin-shell min-h-screen ${arcadeDisplay.variable} ${arcadeSans.variable}`}>
      {sceneWorkspace ? null : <AdminPanorama />}
      <ArcadeTheme />
      <AdminPrintRuntime />
      <header className="admin-header-bar sticky top-0 z-40">
        <div className="flex min-h-14 items-center gap-3 px-3 sm:px-5">
          <Link
            href="/admin"
            className="flex items-center gap-3 lg:w-[16rem]"
            aria-label={`${siteConfig.name} yönetim ana sayfası`}
          >
            <AdminMark />
            <span>
              <span className="block font-heading text-sm font-semibold tracking-[-0.02em]">
                {siteConfig.name}
              </span>
              <span className="block text-[0.65rem] font-bold tracking-[0.14em] text-muted-foreground uppercase">
                Yönetim merkezi
              </span>
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {ops ? <OpsAlerts openCount={ops.openSite + ops.openGrowth} /> : null}
            <Link
              href="/"
              target="_blank"
              className="admin-store-link hidden min-h-9 items-center gap-2 px-3 text-xs font-semibold sm:inline-flex"
            >
              Mağazayı aç
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
            <div className="admin-viewer hidden pl-3 text-right md:block">
              <p className="text-xs font-semibold">{viewer.displayName}</p>
              <p className="flex items-center justify-end gap-1 text-[0.65rem] text-muted-foreground">
                <ShieldCheck className="size-3" aria-hidden="true" />
                {staffRoleLabel(viewer.role)}
              </p>
            </div>
            <form action={logout}>
              <button
                type="submit"
                className="admin-icon-btn grid size-9 place-items-center"
                aria-label="Oturumu kapat"
              >
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      </header>

      {fixtureWarning ? (
        <div className="border-b border-red-500/30 bg-red-500/10 px-4 py-2.5 sm:px-6">
          <p className="mx-auto max-w-[110rem] text-sm text-red-200">
            <strong>{fixtureWarning.title}.</strong> {fixtureWarning.body}
          </p>
        </div>
      ) : null}

      {viewer.isDemo ? (
        <div className="border-b border-warm/25 bg-warm/8 px-4 py-2.5 sm:px-6">
          <div className="mx-auto flex max-w-[110rem] items-start gap-2 text-xs leading-5 text-warm">
            <FlaskConical
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <p>
              <strong>Yerel geliştirme demo modu.</strong> Katalog değişiklikleri
              yalnızca bu makinedeki{" "}
              <span className="font-mono">.octo-data/catalog.json</span> dosyasına
              yazılır; gerçek sipariş, müşteri veya ödeme verisi değildir.
            </p>
          </div>
        </div>
      ) : null}

      <AdminWorkspaceShell lilDiscOnly={isLilDiscOnlyStaff(viewer.role)}>
        <AdminMotion>{children}</AdminMotion>
      </AdminWorkspaceShell>
    </div>
  );
}
