"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import {
  Boxes,
  Calculator,
  CircleDot,
  ChartNoAxesCombined,
  ChevronRight,
  GalleryVerticalEnd,
  MessageSquareText,
  Package,
  Printer,
  ShoppingBag,
  Store,
  Tags,
  Trophy,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { OctoMark } from "@/components/brand/octo-mark";
import { cn } from "@/lib/utils";

type NavChild = { href: string; label: string; icon: LucideIcon; exact?: boolean };
type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  children?: readonly NavChild[];
};

const navigationGroups: { label: string; items: readonly NavItem[] }[] = [
  {
    label: "Mağaza",
    items: [
      {
        href: "/admin",
        label: "Dashboard",
        icon: ChartNoAxesCombined,
        exact: true,
      },
      { href: "/admin/gorevler", label: "Görevler", icon: Trophy },
      { href: "/admin/siparisler", label: "Siparişler", icon: Package, exact: true },
      { href: "/admin/urunler", label: "Ürünler", icon: ShoppingBag },
      {
        href: "/admin/trendyol",
        label: "Trendyol",
        icon: Store,
        children: [
          { href: "/admin/trendyol", label: "Siparişler", icon: Package, exact: true },
          { href: "/admin/trendyol/paketleme", label: "Paketleme", icon: Boxes },
          { href: "/admin/siparisler-etiket", label: "Barkod", icon: Printer },
          { href: "/admin/trendyol/stok", label: "Stok", icon: Warehouse },
          { href: "/admin/trendyol/yorumlar", label: "Yorumlar", icon: MessageSquareText },
          { href: "/admin/trendyol/raporlar", label: "Raporlar", icon: ChartNoAxesCombined },
          { href: "/admin/trendyol/muhasebe", label: "Muhasebe", icon: Calculator },
        ],
      },
      { href: "/admin/kategoriler", label: "Kategoriler", icon: Tags },
      { href: "/admin/lil-disc", label: "LIL’ DISC", icon: CircleDot },
      { href: "/admin/icerik", label: "İçerik", icon: GalleryVerticalEnd },
    ],
  },
];

const lilDiscNav: { label: string; items: readonly NavItem[] }[] = [
  {
    label: "LIL’ DISC",
    items: [
      {
        href: "/admin",
        label: "Günlük siparişler",
        icon: ChartNoAxesCombined,
        exact: true,
      },
      { href: "/admin/lil-disc", label: "Albümler", icon: ShoppingBag },
      { href: "/admin/siparisler", label: "Siparişler", icon: Package },
    ],
  },
];

function itemActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href;
  if (item.children?.some((child) => pathname.startsWith(child.href))) return true;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AdminNav({ scope = "full" }: { scope?: "full" | "lil_disc" }) {
  const pathname = usePathname();
  const groups = scope === "lil_disc" ? lilDiscNav : navigationGroups;

  return (
    <nav aria-label="Yönetim menüsü" className="space-y-7">
      {groups.map((group) => (
        <section key={group.label}>
          <h2 className="mb-2 px-3 text-[0.65rem] font-bold tracking-[0.16em] text-muted-foreground uppercase">
            {group.label}
          </h2>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const { href, label, icon: Icon, children } = item;
              const active = itemActive(pathname, item);
              const childOpen =
                Boolean(children?.length) &&
                (pathname === href ||
                  pathname.startsWith(`${href}/`) ||
                  Boolean(children?.some((child) => pathname.startsWith(child.href))));

              return (
                <li key={href}>
                  <Link
                    href={href as Route}
                    aria-current={pathname === href ? "page" : undefined}
                    aria-expanded={children ? childOpen : undefined}
                    className={cn(
                      "admin-nav-link group flex min-h-9 items-center gap-3 rounded-md px-3 text-sm font-semibold",
                      active && "active",
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span className="flex-1">{label}</span>
                    <ChevronRight
                      className={cn(
                        "size-3.5 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100",
                        active && "opacity-70",
                        childOpen && "rotate-90 opacity-70",
                      )}
                      aria-hidden="true"
                    />
                  </Link>
                  {children ? (
                    <div
                      className={cn("admin-nav-sub", childOpen && "open")}
                    >
                      <ul>
                        {children.map((child) => {
                          const childActive = child.exact
                            ? pathname === child.href
                            : pathname.startsWith(child.href);
                          const ChildIcon = child.icon;
                          return (
                            <li key={child.href}>
                              <Link
                                href={child.href as Route}
                                aria-current={childActive ? "page" : undefined}
                                className={cn(
                                  "admin-nav-child flex min-h-9 items-center gap-2 rounded-md py-1 pr-3 pl-10 text-sm font-semibold",
                                  childActive && "active",
                                )}
                              >
                                <ChildIcon className="size-3.5" aria-hidden="true" />
                                {child.label}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}

export function AdminMark() {
  return (
    <span className="admin-mark grid size-9 place-items-center">
      <OctoMark className="size-5" />
    </span>
  );
}
