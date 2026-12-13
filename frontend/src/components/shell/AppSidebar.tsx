"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { WorkspaceIcon, type WorkspaceIconName } from "./WorkspaceIcon";

const primaryNavItems = [
  { href: "/dashboard", label: "Dashboard", compact: "Home", icon: "dashboard" },
  { href: "/projects", label: "Projects", compact: "Projects", icon: "projects" },
  { href: "/files", label: "Files", compact: "Files", icon: "files" },
  { href: "/viewer", label: "Viewer", compact: "Viewer", icon: "viewer" },
  { href: "/shares", label: "Shares", compact: "Shares", icon: "shares", secondary: true },
  { href: "/admin", label: "Admin", compact: "Admin", icon: "admin", adminOnly: true, secondary: true },
  { href: "/settings", label: "Settings", compact: "Settings", icon: "settings", secondary: true },
] satisfies { href: string; label: string; compact: string; icon: WorkspaceIconName; secondary?: boolean; adminOnly?: boolean }[];

export const sidebarActiveItemClassName = "font-semibold text-[var(--foreground-strong)]";
export const sidebarInactiveItemClassName = "text-slate-400 hover:bg-white/8 hover:text-white";

export function getSidebarWidthClass(collapsed: boolean) {
  return collapsed ? "w-[76px]" : "w-[216px]";
}

export function getWorkspaceNavItems(role?: string) {
  return primaryNavItems.filter((item) => !item.adminOnly || role === "admin");
}

export function isWorkspaceNavActive(pathname: string, href: string) {
  if (/^\/files\/[^/]+\/viewer\/?$/.test(pathname)) return href === "/viewer";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export interface AppSidebarProps {
  role?: string;
  collapsed?: boolean;
  onToggle?: () => void;
}

export function AppSidebar({ collapsed = false, onToggle, role }: AppSidebarProps) {
  const pathname = usePathname();
  const items = getWorkspaceNavItems(role);
  const renderGroup = (secondary: boolean) => items.filter((item) => Boolean(item.secondary) === secondary).map((item) => {
    const active = isWorkspaceNavActive(pathname, item.href);
    return (
      <Link aria-current={active ? "page" : undefined} aria-label={item.label}
        className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors", collapsed && "justify-center",
          active ? "bg-sky-400/15 font-semibold text-sky-200" : sidebarInactiveItemClassName)}
        href={item.href} key={item.href} title={item.label}>
        <WorkspaceIcon name={item.icon} className="size-5 shrink-0" />
        {collapsed ? null : <span className="workspace-rail-label">{item.label}</span>}
      </Link>
    );
  });
  return (
    <aside className={cn("sticky top-0 hidden workspace-rail h-dvh shrink-0 flex-col overflow-y-auto bg-slate-950 px-3 py-4 text-white transition-[width] motion-reduce:transition-none md:flex", getSidebarWidthClass(collapsed))}>
      <div className="flex min-h-12 items-center justify-between gap-2 px-1">
        {!collapsed && <Link aria-label="StellCodex home" href="/dashboard" className="workspace-brand flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sky-400 text-slate-950"><WorkspaceIcon name="viewer" className="size-5" /></span>
          <span className="text-[11px] font-semibold tracking-[0.13em]">STELLCODEX</span>
        </Link>}
        <button aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}
          className={cn("grid h-10 min-w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white", collapsed && "w-full")}
          onClick={onToggle} type="button">
          <svg aria-hidden="true" className={cn("size-4", collapsed && "rotate-180")} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 6-6 6 6 6" /></svg>
        </button>
      </div>
      <nav aria-label="Workspace navigation" className="mt-8 space-y-1">
        {renderGroup(false)}
        <div className="mx-2 my-4 border-t border-white/10" />
        {renderGroup(true)}
      </nav>
      {!collapsed && <p className="workspace-rail-label mt-auto px-3 pt-6 text-[10px] font-semibold tracking-[0.2em] text-slate-400">ENGINEERING WORKSPACE</p>}
    </aside>
  );
}

export function MobileWorkspaceNav({ role }: { role?: string }) {
  const pathname = usePathname();
  const menu = React.useRef<HTMLDialogElement>(null);
  const items = getWorkspaceNavItems(role);
  const extras = items.filter((item) => item.secondary);
  const moreActive = extras.some((item) => isWorkspaceNavActive(pathname, item.href));

  React.useEffect(() => { menu.current?.close(); }, [pathname]);
  React.useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => { if (desktop.matches) menu.current?.close(); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <div className="md:hidden">
      <nav aria-label="Mobile workspace navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_#0f172a0a]">
        {items.filter((item) => !item.secondary).map((item) => {
          const active = isWorkspaceNavActive(pathname, item.href);
          return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
            className={cn("mx-0.5 my-1 flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium", active ? "bg-sky-50 text-sky-900" : "text-slate-600")}>
            <WorkspaceIcon className="size-5" name={item.icon} />{item.compact}
          </Link>;
        })}
        <button type="button" aria-haspopup="dialog" aria-controls="workspace-more"
          className={cn("mx-0.5 my-1 flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium", moreActive ? "bg-sky-50 text-sky-900" : "text-slate-600")}
          onClick={() => { if (menu.current && !menu.current.open) menu.current.showModal(); }}>
          <WorkspaceIcon className="size-5" name="more" />More
        </button>
      </nav>
      <dialog ref={menu} id="workspace-more" aria-labelledby="workspace-more-title"
        className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[80dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-slate-950 backdrop:bg-slate-950/45"
        onClick={(event) => { if (event.target === event.currentTarget) menu.current?.close(); }}>
        <div className="flex items-center justify-between px-2">
          <h2 id="workspace-more-title" className="text-base font-semibold">Workspace menu</h2>
          <form method="dialog"><button className="min-h-11 rounded-xl px-3 text-sm font-medium text-slate-600" type="submit">Close</button></form>
        </div>
        {extras.map((item) => {
          const active = isWorkspaceNavActive(pathname, item.href);
          return <Link href={item.href} key={item.href} onClick={() => menu.current?.close()} aria-current={active ? "page" : undefined}
            className={cn("flex min-h-12 items-center gap-3 rounded-xl px-3 font-medium", active ? "bg-sky-50 text-sky-900" : "text-slate-700")}>
            <WorkspaceIcon className="size-5" name={item.icon} />{item.label}
          </Link>;
        })}
      </dialog>
    </div>
  );
}
