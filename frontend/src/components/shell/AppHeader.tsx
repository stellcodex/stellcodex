"use client";

import Link from "next/link";
import { WorkspaceIcon } from "./WorkspaceIcon";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { DropdownMenu } from "@/components/primitives/DropdownMenu";
import { logout } from "@/lib/api/auth";

function getRouteContext(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);

  if (segments.length === 0 || segments[0] === "dashboard") {
    return {
      title: "Dashboard",
    };
  }

  if (segments[0] === "projects" && segments.length === 1) {
    return {
      title: "Projeler",
    };
  }

  if (segments[0] === "projects" && segments[1]) {
    return {
      title: "Proje klasörü",
    };
  }

  if (segments[0] === "viewer") {
    return {
      title: "Viewer",
    };
  }

  if (segments[0] === "shares") {
    return {
      title: "Shares",
    };
  }

  if (segments[0] === "files" && segments[1] && segments[2] === "viewer") {
    return {
      title: "Viewer",
    };
  }

  if (segments[0] === "files" && segments[1] && segments[2] === "versions") {
    return {
      title: "Versions",
    };
  }

  if (segments[0] === "files" && !segments[1]) return { title: "Files" };

  if (segments[0] === "files" && segments[1]) {
    return {
      title: "File",
    };
  }

  if (segments[0] === "settings") {
    return {
      title: "Settings",
    };
  }

  if (segments[0] === "admin") {
    return {
      title: "Admin",
    };
  }

  return {
    title: "Workspace",
  };
}

export interface AppHeaderProps {
  userLabel: string;
}

export function AppHeader({ userLabel }: AppHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const context = React.useMemo(() => getRouteContext(pathname), [pathname]);

  async function handleLogout() {
    await logout().catch(() => undefined);
    window.location.assign("/sign-in");
  }

  return (
    <header className="workspace-header sticky top-0 z-[var(--z-sticky)] border-b border-[#eee] bg-white pt-[env(safe-area-inset-top)]">
      <div className="flex min-h-14 items-center justify-between gap-2 px-3 py-2 sm:px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link href="/dashboard" aria-label="StellCodex home" className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-950 text-sky-300 md:hidden"><WorkspaceIcon name="viewer" className="size-5" /></Link>
          <div className="truncate text-base font-semibold text-[var(--foreground-strong)] sm:text-lg">{context.title}</div>
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu
            items={[
              { id: "settings", label: "Settings", onSelect: () => router.push("/settings") },
              { id: "logout", label: "Logout", onSelect: () => void handleLogout() },
            ]}
            className="max-w-[108px] [&>summary]:truncate sm:max-w-[240px]"
            label={userLabel}
          />
        </div>
      </div>
    </header>
  );
}
