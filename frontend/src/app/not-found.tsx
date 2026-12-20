import { pageMetadata } from "@/lib/pageMetadata";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-5 px-5 py-24">
      <h1 className="text-3xl font-bold">404 · Sayfa bulunamadı</h1>
      <p>
        Bağlantı değişmiş olabilir. Adresi kontrol edin veya ana sayfaya dönün.
      </p>
      <Link href="/" className="action">
        Ana sayfaya dön
      </Link>
    </main>
  );
}

export const metadata = pageMetadata(
  "Sayfa bulunamadı",
  "Aradığınız sayfaya ulaşılamadı.",
);
