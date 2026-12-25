import { pageMetadata } from "@/lib/pageMetadata";
import Link from "next/link";
import MoldPreview from "@/components/MoldPreview";
import { PublicHeader } from "@/components/PublicHeader";
import { SIGN_IN_ROUTE } from "@/lib/auth/session";

export default function Home() {
  return (
    <>
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-16">
        <section className="grid items-center gap-10 md:grid-cols-2">
          <div>
            <p className="font-bold tracking-widest text-teal-800">
              3B CAD GÖRÜNTÜLEYİCİ
            </p>
            <h1 className="my-5 text-4xl font-bold tracking-tight sm:text-6xl">
              Parçadan montaja, her açıyı inceleyin.
            </h1>
            <p className="mb-7 max-w-md text-lg text-slate-600">
              Örnek modeli tarayıcınızda döndürün, kesit alın ve görünümü
              kaydedin. Ücretsiz denemek için hesap gerekmez.
            </p>
            <Link className="action mr-3" href="/araclar">Dosyanı yüklemeden aç</Link>
            <Link className="action" href="/ornek-cad">
              Ücretsiz keşfet →
            </Link>
          </div>
          <MoldPreview />
        </section>
        <section className="mt-12 grid gap-7 border-t border-slate-200 pt-8 sm:grid-cols-3">
          {["Montajı keşfedin", "Kesiti ayarlayın", "Görünümü indirin"].map(
            (title, i) => (
              <div key={title}>
                <h2 className="mb-2 text-lg font-bold">{title}</h2>
                <p className="text-base text-slate-600">
                  {
                    [
                      "İki plaka arasında seçim yaparak parçaların konumunu karşılaştırın.",
                      "Kesit düzlemini kaydırarak deliğin iç yüzeyini görün.",
                      "Seçtiğiniz açıyı PNG olarak bilgisayarınıza aktarın.",
                    ][i]
                  }
                </p>
              </div>
            ),
          )}
        </section>
        <Link
          className="mt-6 font-semibold text-teal-800"
          href={SIGN_IN_ROUTE + "?next=/viewer"}
        >
          Kendi dosyanızı yüklemek için giriş yapın →
        </Link>
      </main>
    </>
  );
}

export const metadata = pageMetadata(
  "CAD görüntüleme",
  "3B parçaları ve montajları tarayıcıda ücretsiz inceleyin.",
  true,
);
