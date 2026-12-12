"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const primaryNavItems = [
  { href: "/dashboard", label: "Dashboard", shortLabel: "DA", compact: "Home" },
  { href: "/projects", label: "Projects", shortLabel: "PR", compact: "Projects" },
  { href: "/files", label: "Files", shortLabel: "FI", compact: "Files" },
  { href: "/viewer", label: "Viewer", shortLabel: "3D", compact: "3D" },
  { href: "/shares", label: "Shares", shortLabel: "SH", compact: "Shares", secondary: true },
  { href: "/admin", label: "Admin", shortLabel: "AD", compact: "Admin", adminOnly: true, secondary: true },
  { href: "/settings", label: "Settings", shortLabel: "SE", compact: "Settings", secondary: true },
];

export const sidebarActiveItemClassName = "font-semibold text-[var(--foreground-strong)]";
export const sidebarInactiveItemClassName =
  "text-[var(--foreground-default)] hover:bg-[var(--background-muted)] hover:text-[var(--foreground-strong)]";

export function getSidebarWidthClass(collapsed: boolean) {
  return collapsed ? "w-[56px] md:w-[80px]" : "w-[92px] md:w-[208px]";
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
  const primaryItems = getWorkspaceNavItems(role);

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-dvh flex-col overflow-y-auto border-r border-slate-200 bg-slate-50 px-2 py-3 transition-[width] md:px-4 md:py-4 duration-[var(--motion-base)] ease-[var(--ease-standard)]",
        getSidebarWidthClass(collapsed),
      )}
    >
      <div className="mb-4 flex min-w-0 items-center justify-between gap-1 px-1 md:gap-3">
        <div className={cn("min-w-0", collapsed && "w-full text-center")}>
          {collapsed ? (
            <div className="text-sm font-semibold text-[var(--foreground-strong)]">SC</div>
          ) : (
            <>
              <div className="truncate text-xs font-semibold tracking-[0.12em] text-slate-900 md:text-sm"><span className="md:hidden">SC</span><span className="hidden md:inline">STELLCODEX</span></div>
            </>
          )}
        </div>
        <button
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-8 w-6 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm md:w-8 text-[var(--foreground-default)] transition-colors hover:bg-[var(--background-subtle)]"
          onClick={onToggle}
          type="button"
        >
          {collapsed ? ">" : "<"}
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="space-y-1">
        {primaryItems.map((item) => {
          const active = isWorkspaceNavActive(pathname, item.href);
          const firstSecondary = item.secondary && primaryItems.find((entry) => entry.secondary)?.href === item.href;
          return (
            <Link
              aria-current={active ? "page" : undefined}
              aria-label={item.label}
              className={cn(
                "flex min-h-11 min-w-0 items-center rounded-lg px-1.5 text-xs transition-colors md:px-3 md:text-sm",
                firstSecondary && "mt-4",
                collapsed ? "justify-center" : "justify-start",
                active ? "bg-blue-50 font-semibold text-blue-800" : sidebarInactiveItemClassName,
              )}
              href={item.href}
              key={item.href}
              title={collapsed ? item.label : undefined}
            >
              <span className="min-w-0 truncate">{collapsed ? item.shortLabel : <><span className="md:hidden">{item.compact}</span><span className="hidden md:inline">{item.label}</span></>}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
