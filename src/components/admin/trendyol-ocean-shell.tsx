"use client";

import { TrendyolWorkspaceNav } from "@/components/admin/trendyol-workspace-nav";
import { cn } from "@/lib/utils";

const BACKGROUNDS = {
  packing: "/images/admin/packing-ocean-glass-background.png",
  stock: "/images/admin/packing-ocean-glass-background.png",
  muhasebe: "/images/admin/packing-ocean-glass-background.png",
  siparisler: "/images/admin/trendyol-packaging-lobby-poster.jpg",
  barkod: "/images/admin/barcode-station-bg.jpg?v=station2",
} as const;

export type TrendyolOceanTheme = keyof typeof BACKGROUNDS;

/**
 * Shared Trendyol desktop shell: fixed 13.2rem cyan HUD outside the work scroller.
 * Only `.ty-ocean-work` scrolls on desktop.
 */
export function TrendyolOceanShell({
  theme,
  label,
  hideBrand = false,
  rail = false,
  children,
  railSlot,
  className,
}: {
  theme: TrendyolOceanTheme;
  label: string;
  hideBrand?: boolean;
  /** Three-column console (nav | work | rail). */
  rail?: boolean;
  children: React.ReactNode;
  railSlot?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ocean-glass ty-ocean-shell", `is-${theme}`, className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ocean-glass-bg" src={BACKGROUNDS[theme]} alt="" aria-hidden />
      <div className="ocean-glass-stage">
        <div className="ocean-glass-frame">
          <div className="ocean-glass-halo" aria-hidden />
          <div className="ocean-glass-bevel" aria-hidden />
          <div className="ocean-glass-static" aria-hidden />
          {theme === "packing" || theme === "stock" || theme === "muhasebe" ? (
            <div className="ocean-glass-travel" aria-hidden>
              <span className="is-top" />
              <span className="is-bottom" />
            </div>
          ) : null}
          <section
            className={cn("ocean-glass-console", rail && "has-rail")}
            aria-label={label}
          >
            <aside className="ocean-glass-nav" data-ty-fixed-nav>
              <TrendyolWorkspaceNav
                variant="hud"
                tone="cyan"
                compact
                hideBrand={hideBrand}
              />
            </aside>
            <section className="ocean-glass-main ty-ocean-work">{children}</section>
            {rail ? <aside className="ocean-glass-rail ty-ocean-rail">{railSlot}</aside> : null}
          </section>
        </div>
      </div>
    </div>
  );
}
