import Link from "next/link";
export default function Layout({ children }: { children: React.ReactNode }) {
 return <main className="min-h-screen bg-slate-50 px-5 py-12 text-slate-900">
 <div className="mx-auto max-w-2xl">
 <Link href="/" className="font-bold text-blue-800">StellCodex</Link>
 <article className="my-8 space-y-4 leading-7 [&_h1]:text-3xl [&_h1]:font-bold [&_h2]:pt-3 [&_h2]:text-xl [&_h2]:font-semibold">{children}</article>
 <p>İletişim · <a className="underline" href="mailto:stellcodex@gmail.com">stellcodex@gmail.com</a></p>
 <nav className="mt-6 flex flex-wrap gap-5 border-t pt-5 text-blue-800 underline"><Link href="/privacy">Gizlilik politikası</Link><Link href="/data-deletion">Veri silme talimatları</Link><Link href="/terms">Hizmet koşulları</Link></nav>
 </div></main>
}
