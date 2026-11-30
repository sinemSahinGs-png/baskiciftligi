import Link from "next/link";
import { headers } from "next/headers";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import {
  ExternalLink,
  FlaskConical,
  LogOut,
  Menu,
  ShieldCheck,
} from "lucide-react";

import { adminLogoutAction } from "@/app/admin/giris/actions";
import { AdminMark, AdminNav } from "@/components/admin/admin-nav";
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
import { AdminPrintRuntime } from "@/components/admin/admin-print-runtime";
import { ArcadeTheme } from "@/components/admin/arcade-theme";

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

  return (
    <div className={`admin-shell min-h-screen ${arcadeDisplay.variable} ${arcadeSans.variable}`}>
      <ArcadeTheme />
      <AdminPrintRuntime />
      <header className="admin-header-bar sticky top-0 z-40 border-b border-[rgb(16_24_40_/_0.12)]">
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
              className="hidden min-h-9 items-center gap-2 rounded-md border border-[rgb(16_24_40_/_0.16)] bg-white px-3 text-xs font-semibold text-[var(--admin-ink)] transition-colors hover:border-[rgb(29_78_216_/_0.45)] sm:inline-flex"
            >
              Mağazayı aç
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
            <div className="hidden border-l border-[rgb(11_31_58_/_0.12)] pl-3 text-right md:block">
              <p className="text-xs font-semibold">{viewer.displayName}</p>
              <p className="flex items-center justify-end gap-1 text-[0.65rem] text-muted-foreground">
                <ShieldCheck className="size-3" aria-hidden="true" />
                {staffRoleLabel(viewer.role)}
              </p>
            </div>
            <form action={logout}>
              <button
                type="submit"
                className="grid size-9 place-items-center rounded-md border border-[rgb(16_24_40_/_0.16)] bg-white text-[var(--admin-ink)]"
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

      <div className="mx-auto grid max-w-[110rem] lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <aside className="hidden min-h-[calc(100vh-3.5rem)] border-r border-[rgb(16_24_40_/_0.12)] bg-white p-3 lg:block">
          <div className="sticky top-16 max-h-[calc(100vh-5rem)] overflow-y-auto pr-1">
            <AdminNav scope={isLilDiscOnlyStaff(viewer.role) ? "lil_disc" : "full"} />
          </div>
        </aside>

        <div className="min-w-0">
          <details className="border-b border-[rgb(11_31_58_/_0.12)] bg-white px-4 py-3 lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold">
              <Menu className="size-4" aria-hidden="true" />
              Yönetim menüsü
            </summary>
            <div className="mt-4 max-h-[65vh] overflow-y-auto rounded-2xl border border-[rgb(11_31_58_/_0.12)] bg-white p-3">
              <AdminNav scope={isLilDiscOnlyStaff(viewer.role) ? "lil_disc" : "full"} />
            </div>
          </details>
          <main id="ana-icerik" className="p-3 sm:p-4 xl:p-5">
            <AdminMotion>{children}</AdminMotion>
          </main>
        </div>
      </div>
    </div>
  );
}
