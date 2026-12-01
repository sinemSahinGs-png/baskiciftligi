"use client";

import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";

export function LobbyWorkspaceFrame({
  children,
  theme = "lobby",
}: {
  children: React.ReactNode;
  theme?: "lobby" | "barkod";
}) {
  if (theme === "barkod") {
    return (
      <TrendyolOceanShell theme="barkod" label="Barkod istasyonu" hideBrand>
        {children}
      </TrendyolOceanShell>
    );
  }

  return (
    <TrendyolOceanShell theme="siparisler" label="Paketleme lobisi">
      {children}
    </TrendyolOceanShell>
  );
}
