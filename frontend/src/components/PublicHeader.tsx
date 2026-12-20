import Link from "next/link";

export function PublicHeader() {
  return (
    <header className="border-b border-slate-200">
      <nav
        aria-label="Ana menü"
        className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 px-3 py-3 sm:gap-x-8"
      >
        <Link className="mr-auto font-black tracking-tight" href="/">
          STELLCODEX
        </Link>
        <Link href="/ornek-cad">Keşfet</Link>
        <Link href="/docs">Rehber</Link>
        <Link
          className="rounded-xl border border-slate-400 px-2 font-semibold"
          href="/login"
        >
          Giriş Yap
        </Link>
      </nav>
    </header>
  );
}
