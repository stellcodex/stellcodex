"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { AUTH_EXPIRED_EVENT } from "@/lib/api/fetch";
import type { SessionUser } from "@/lib/contracts/ui";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/lib/stores/uiStore";

import { AppHeader } from "./AppHeader";
import { AppSidebar, MobileWorkspaceNav, getWorkspaceNavItems, isWorkspaceNavActive } from "./AppSidebar";
import { AdminDashboardOps } from "@/components/admin/AdminDashboardOps";

export const appShellRootClassName = "min-h-dvh bg-white text-[var(--foreground-default)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]";

export interface AppShellProps {
  children: React.ReactNode;
  session: SessionUser;
}

function ExplorerMobileNavigation({ pathname, role }: { pathname: string; role: SessionUser["role"] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="border-b border-slate-200 bg-slate-50 md:hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-sm font-semibold">STELLCODEX</span>
        <button aria-controls="explorer-mobile-nav" aria-expanded={open} className="min-h-10 rounded border border-slate-300 bg-white px-3 text-sm" onClick={() => setOpen((value) => !value)} type="button">{open ? "Menüyü kapat" : "Menüyü aç"}</button>
      </div>
      <nav aria-label="Ana menü" className={open ? "grid grid-cols-2 gap-1 px-3 pb-2" : "hidden"} id="explorer-mobile-nav">
        {getWorkspaceNavItems(role).map((item) => (
          <Link aria-current={isWorkspaceNavActive(pathname, item.href) ? "page" : undefined} className="rounded px-2 py-2 text-sm aria-[current=page]:bg-blue-100" href={item.href} key={item.href} onClick={() => setOpen(false)}>{item.href === "/projects" ? "Çelik Gezgini" : item.label}</Link>
        ))}
      </nav>
    </div>
  );
}

export function AppShell({ children, session }: AppShellProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const toggleSidebarCollapsed = useUiStore((state) => state.toggleSidebarCollapsed);
  const authRedirectingRef = React.useRef(false);
  const viewerRoute = (pathname === "/viewer" && Boolean(searchParams.get("id")?.trim())) || (pathname.startsWith("/files/") && pathname.endsWith("/viewer"));

  const explorerRoute = pathname === "/projects" || pathname.startsWith("/projects/");

  React.useEffect(() => {
    function handleAuthExpired() {
      if (authRedirectingRef.current) return;
      authRedirectingRef.current = true;
      const query = searchParams.toString();
      const nextPath = pathname ? `${pathname}${query ? `?${query}` : ""}` : "/dashboard";
      window.location.assign(`/sign-in?next=${encodeURIComponent(nextPath)}`);
    }

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    };
  }, [pathname, searchParams]);

  return (
    <div className={appShellRootClassName} data-sidebar-state={collapsed ? "collapsed" : "expanded"}>
      <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] md:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar collapsed={collapsed} onToggle={toggleSidebarCollapsed} role={session.role} />
        <div className="min-w-0 bg-slate-50/70">
          {explorerRoute ? <ExplorerMobileNavigation key={pathname} pathname={pathname} role={session.role} /> : null}
          <AppHeader userLabel={session.label} />
          <main className={cn("min-w-0 mb-[calc(60px+env(safe-area-inset-bottom))] md:mb-0", viewerRoute ? "workspace-viewer-main min-h-[60svh] px-2 py-2 md:h-[calc(100dvh-57px)] md:overflow-hidden md:px-4 md:py-4" : "px-4 pb-6 pt-4 sm:px-6 lg:px-8 lg:pt-7")}>
            <div className={cn("w-full", viewerRoute ? "min-h-[60svh] md:h-full" : explorerRoute ? "" : "mx-auto max-w-[1100px]")}>{children}{pathname === "/dashboard" && session.role === "admin" ? <AdminDashboardOps /> : null}</div>
          </main>
        </div>
      </div>
      {!explorerRoute ? <MobileWorkspaceNav role={session.role} /> : null}
    </div>
  );
}
