"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { AUTH_EXPIRED_EVENT } from "@/lib/api/fetch";
import type { SessionUser } from "@/lib/contracts/ui";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/lib/stores/uiStore";

import { AppHeader } from "./AppHeader";
import { AppSidebar, primaryNavItems } from "./AppSidebar";

export const DashboardOpsContext = React.createContext(false);

export const appShellRootClassName = "min-h-screen bg-white text-[var(--foreground-default)]";

export interface AppShellProps {
  children: React.ReactNode;
  session: SessionUser;
}

function ExplorerMobileNavigation({ pathname, showAdmin }: { pathname: string; showAdmin: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="border-b border-slate-200 bg-slate-50 md:hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-sm font-semibold">STELLCODEX</span>
        <button aria-controls="explorer-mobile-nav" aria-expanded={open} className="min-h-10 rounded border border-slate-300 bg-white px-3 text-sm" onClick={() => setOpen((value) => !value)} type="button">{open ? "Menüyü kapat" : "Menüyü aç"}</button>
      </div>
      <nav aria-label="Ana menü" className={open ? "grid grid-cols-2 gap-1 px-3 pb-2" : "hidden"} id="explorer-mobile-nav">
        {primaryNavItems.filter((item) => showAdmin || item.href !== "/admin").map((item) => (
          <Link aria-current={pathname === item.href || pathname.startsWith(`${item.href}/`) ? "page" : undefined} className="rounded px-2 py-2 text-sm aria-[current=page]:bg-blue-100" href={item.href} key={item.href} onClick={() => setOpen(false)}>{item.href === "/projects" ? "Çelik Gezgini" : item.label}</Link>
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
  const viewerRoute = pathname === "/viewer" || (pathname.startsWith("/files/") && pathname.endsWith("/viewer"));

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
      <div className={cn("grid min-h-screen", explorerRoute ? "grid-cols-[minmax(0,1fr)] md:grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[auto_minmax(0,1fr)]")}>
        <div className={explorerRoute ? "hidden md:contents" : "contents"}>
          <AppSidebar showAdmin={session.role === "admin"} collapsed={collapsed} onToggle={toggleSidebarCollapsed} />
        </div>
        <div className="min-w-0 bg-white">
          {explorerRoute ? <ExplorerMobileNavigation key={pathname} pathname={pathname} showAdmin={session.role === "admin"} /> : null}
          <AppHeader userLabel={session.label} />
          <main className={cn("min-w-0", viewerRoute ? "h-[calc(100vh-73px)] overflow-hidden px-4 py-4" : "px-4 py-6 lg:px-6")}>
            <div className={cn("w-full", viewerRoute ? "h-full" : explorerRoute ? "" : "mx-auto max-w-[900px]")}><DashboardOpsContext.Provider value={session.role === "admin"}>{children}</DashboardOpsContext.Provider></div>
          </main>
        </div>
      </div>
    </div>
  );
}
