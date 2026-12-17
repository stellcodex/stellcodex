import * as React from "react";

export type CadSampleFailure = "graphics" | "load" | "timeout";
type Mode = "part" | "assembly";
const explanation: Record<CadSampleFailure, string> = {
  graphics: "Bu tarayıcı oturumunda 3B grafik desteği başlatılamadı.",
  load: "3B örnek açılırken bir hata oluştu.",
  timeout: "3B örnek zamanında açılamadı.",
};

export function CadSampleFallback({ reason, mode }: { reason: CadSampleFailure; mode: Mode }) {
  return (
    <>
      {explanation[reason]}{" "}
      {mode === "assembly"
        ? "Gösterilen hazır görsel tek parçaya aittir; montaj görüntüsü değildir."
        : "Örnek parçanın hazır görseli gösteriliyor."}
      {reason !== "graphics" ? (
        <button className="ml-2 min-h-11 underline" onClick={() => window.location.reload()} type="button">
          Sayfayı yenile ve tekrar dene
        </button>
      ) : null}
    </>
  );
}
