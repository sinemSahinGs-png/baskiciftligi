"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import {
  Boxes,
  Calculator,
  ChartNoAxesCombined,
  CircleDot,
  GalleryVerticalEnd,
  MessageSquareText,
  Package,
  Printer,
  ShoppingBag,
  Tags,
  Trophy,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

type NavRow = {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  primary?: boolean;
};

const primaryRows: readonly NavRow[] = [
  { href: "/admin/trendyol", label: "Siparişler", icon: Package, exact: true, primary: true },
  { href: "/admin/trendyol/paketleme", label: "Paketleme", icon: Boxes, primary: true },
  { href: "/admin/siparisler-etiket", label: "Barkod", icon: Printer, primary: true },
  { href: "/admin/trendyol/stok", label: "Stok", icon: Warehouse, primary: true },
  { href: "/admin/trendyol/yorumlar", label: "Yorumlar", icon: MessageSquareText, primary: true },
  { href: "/admin/trendyol/raporlar", label: "Raporlar", icon: ChartNoAxesCombined, primary: true },
  { href: "/admin/trendyol/muhasebe", label: "Muhasebe", icon: Calculator, primary: true },
];

const restRows: readonly NavRow[] = [
  { href: "/admin", label: "Dashboard", icon: ChartNoAxesCombined, exact: true },
  { href: "/admin/gorevler", label: "Görevler", icon: Trophy },
  { href: "/admin/siparisler", label: "Mağaza sipariş", icon: Package, exact: true },
  { href: "/admin/urunler", label: "Ürünler", icon: ShoppingBag },
  { href: "/admin/kategoriler", label: "Kategoriler", icon: Tags },
  { href: "/admin/lil-disc", label: "LIL’ DISC", icon: CircleDot },
  { href: "/admin/icerik", label: "İçerik", icon: GalleryVerticalEnd },
];

function rowActive(pathname: string, row: NavRow) {
  if (row.exact) return pathname === row.href;
  return pathname === row.href || pathname.startsWith(`${row.href}/`);
}

function NavLink({ row, pathname }: { row: NavRow; pathname: string }) {
  const Icon = row.icon;
  const active = rowActive(pathname, row);
  return (
    <Link
      href={row.href as Route}
      aria-current={active ? "page" : undefined}
      className={cn("ty-nav-row", row.primary && "is-primary", active && "is-active")}
    >
      <Icon className="ty-nav-icon" aria-hidden="true" strokeWidth={1.75} />
      <span>{row.label}</span>
    </Link>
  );
}

export type TrendyolNavTone = "amber" | "cyan" | "yellow" | "green" | "orange";

export function TrendyolWorkspaceNav({
  variant = "layout",
  tone = "amber",
  compact = false,
  hideBrand = false,
}: {
  variant?: "layout" | "page" | "hud";
  tone?: TrendyolNavTone;
  compact?: boolean;
  /** Stok konsolu: üst marka / kicker satırını gizle. */
  hideBrand?: boolean;
}) {
  const pathname = usePathname();
  const hideRest = compact && variant === "hud";

  return (
    <nav
      aria-label="Trendyol çalışma alanı"
      className={cn(
        "ty-scene-nav",
        `is-${variant}`,
        `is-${tone}`,
        hideBrand && "is-brandless",
      )}
    >
      {hideBrand ? null : (
        <p className="ty-nav-kicker">
          {variant === "hud" ? "OCTO STUDIO" : "Konsol"}
        </p>
      )}
      <ul className="ty-nav-list">
        {primaryRows.map((row) => (
          <li key={row.href}>
            <NavLink row={row} pathname={pathname} />
          </li>
        ))}
      </ul>
      {hideRest ? null : variant === "hud" ? (
        <details className="ty-nav-more">
          <summary>Diğer</summary>
          <ul className="ty-nav-list ty-nav-list-rest">
            {restRows.map((row) => (
              <li key={row.href}>
                <NavLink row={row} pathname={pathname} />
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <>
          <div className="ty-nav-rule" aria-hidden="true" />
          <ul className="ty-nav-list ty-nav-list-rest">
            {restRows.map((row) => (
              <li key={row.href}>
                <NavLink row={row} pathname={pathname} />
              </li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}
