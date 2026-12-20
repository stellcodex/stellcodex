"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";

export function PublicHeader() {
  const path = usePathname();
  return (
    <header className="border-b border-slate-200">
      <nav
        aria-label="Ana menü"
        className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 px-3 py-3 sm:gap-x-8"
      >
        <Link className="mr-auto font-black tracking-tight" href="/">
          STELLCODEX
        </Link>
        <Link aria-current={path === "/ornek-cad" ? "page" : undefined} href="/ornek-cad">Keşfet</Link>
        <Link aria-current={path === "/docs" ? "page" : undefined} href="/docs">Rehber</Link>
        {path !== "/sign-in" && (
          <Link
            className="rounded-xl border border-slate-400 px-2 font-semibold"
            href="/sign-in"
          >
            Giriş Yap
          </Link>
        )}
      </nav>
    </header>
  );
}
