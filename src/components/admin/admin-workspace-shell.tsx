"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";

import { AdminNav } from "@/components/admin/admin-nav";
import { TrendyolWorkspaceNav } from "@/components/admin/trendyol-workspace-nav";
import { cn } from "@/lib/utils";

function isSceneWorkspace(pathname: string) {
  return (
    pathname.startsWith("/admin/trendyol") ||
    pathname.startsWith("/admin/siparisler-etiket")
  );
}

function isLobbyBleed(pathname: string) {
  return (
    pathname.startsWith("/admin/trendyol") ||
    pathname.startsWith("/admin/siparisler-etiket")
  );
}

export function AdminWorkspaceShell({
  children,
  lilDiscOnly,
}: {
  children: React.ReactNode;
  lilDiscOnly: boolean;
}) {
  const pathname = usePathname();
  const scene = isSceneWorkspace(pathname);
  const lobbyBleed = isLobbyBleed(pathname);

  return (
    <div
      className={cn(
        "admin-body-grid mx-auto grid",
        lobbyBleed
          ? "max-w-none"
          : scene
            ? "max-w-[110rem] lg:grid-cols-[13.25rem_minmax(0,1fr)]"
            : "max-w-[110rem] lg:grid-cols-[15.5rem_minmax(0,1fr)]",
      )}
    >
      {lobbyBleed ? null : (
        <aside
          className={cn(
            "hidden min-h-[calc(100vh-3.5rem)] lg:block",
            scene ? "ty-workspace-aside p-2" : "admin-sidebar p-3",
          )}
        >
          <div className="sticky top-16 max-h-[calc(100vh-5rem)] overflow-y-auto pr-1">
            {scene ? (
              <TrendyolWorkspaceNav variant="layout" />
            ) : (
              <AdminNav scope={lilDiscOnly ? "lil_disc" : "full"} />
            )}
          </div>
        </aside>
      )}

      <div className="min-w-0">
        <details className="admin-mobile-nav px-4 py-3 lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold">
            <Menu className="size-4" aria-hidden="true" />
            Yönetim menüsü
          </summary>
          <div className="admin-mobile-nav-panel mt-4 max-h-[65vh] overflow-y-auto p-3">
            {scene || lobbyBleed ? (
              <TrendyolWorkspaceNav variant="page" />
            ) : (
              <AdminNav scope={lilDiscOnly ? "lil_disc" : "full"} />
            )}
          </div>
        </details>
        <main
          id="ana-icerik"
          className={
            lobbyBleed
              ? "p-0 overflow-x-clip [&_.lobby-page]:max-lg:h-auto [&_.station-shell]:max-lg:h-auto"
              : scene
                ? "p-2 sm:p-3"
                : "p-3 sm:p-4 xl:p-5"
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
