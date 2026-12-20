import { pageMetadata } from "@/lib/pageMetadata";
import Link from "next/link";

export default function Guide() {
  return (
    <main className="mx-auto max-w-2xl space-y-7 px-5 py-12 text-base">
      <h1 className="text-3xl font-bold">CAD görüntüleyici rehberi</h1>
      <ol className="list-decimal space-y-5 pl-5">
        <li>
          Örnek sayfasında <strong>3B örneği aç</strong> düğmesine basın. Model
          yüklenene kadar önizleme görünür.
        </li>
        <li>
          <strong>Montaj</strong> görünümüne geçin ve incelemek istediğiniz
          plakayı seçin.
        </li>
        <li>
          <strong>Döndür</strong> ile bakış açısını değiştirin. İç yüzeyi
          incelemek için <strong>Kesit önizleme</strong> seçeneğini açıp
          kaydırıcıyı hareket ettirin.
        </li>
        <li>
          <strong>PNG indir</strong> ile görüntüyü saklayın. Başlangıç açısına
          dönmek için <strong>Görünümü sıfırla</strong> seçeneğini kullanın.
        </li>
      </ol>
      <p>
        Kendi dosyalarınızı yüklemek ve projelerinizi yönetmek için hesabınıza
        giriş yapın.
      </p>
      <Link className="action" href="/ornek-cad">
        Örneğe git →
      </Link>
    </main>
  );
}

export const metadata = pageMetadata(
  "CAD rehberi",
  "Montaj, kesit ve PNG indirme adımlarını öğrenin.",
  true,
);
