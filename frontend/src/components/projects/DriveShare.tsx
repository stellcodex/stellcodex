import { QRCodeCanvas } from "qrcode.react";
import * as React from "react";
import { useShares } from "@/lib/hooks/useShares";
export function DriveShare({
  id,
  model,
  name,
  close,
}: {
  id: string;
  model?: boolean;
  name: string;
  close: () => void;
}) {
  const { shares, create, revoke, error, loading } = useShares(id);
  const [permission, mode] = React.useState("download");
  const [hours, choose] = React.useState(24),
    [message, set] = React.useState(""),
    [busy, lock] = React.useState(false);
  async function action(fn: () => Promise<unknown>) {
    lock(true);
    set("");
    try {
      await fn();
    } catch {
      set("İşlem yapılamadı. Bağlantıyı elle kopyalayabilirsiniz.");
    } finally {
      lock(false);
    }
  }
  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/40"
      role="dialog"
      aria-label="Paylaş"
    >
      <div className="grid max-h-[80vh] w-[min(520px,94vw)] gap-4 overflow-auto rounded-xl bg-white p-6 text-sm shadow-xl">
        <div className="flex justify-between gap-4">
          <strong className="truncate">{name}</strong>
          <button onClick={close}>Kapat</button>
        </div>
        <select
          aria-label="Paylaşım izni"
          value={permission}
          disabled={busy}
          onChange={(e) => mode(e.target.value)}
        >
          <option value="download">Önizleme ve indirme</option>
          <option value="once">Tek indirme</option>
          {model && <option value="view">Yalnızca 3D önizleme</option>}
        </select>
        <p>
          {permission === "once"
            ? "İlk indirme başlatıldığında bağlantı kapanır. Kesilen indirme için yeni bağlantı gerekir."
            : permission === "view"
              ? "Özgün dosya indirilemez. Görüntülenen 3D verisi kopyalanabilir."
              : "Bağlantıya sahip herkes süre dolana kadar dosyayı indirebilir."}
        </p>
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Geçerlilik"
            value={hours}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {[1, 3, 5, 12, 24, 72, 168, 720].map((n) => (
              <option key={n} value={n}>
                {n < 24 ? n + " saat" : n / 24 + " gün"}
              </option>
            ))}
          </select>
          <button
            className="rounded-lg bg-blue-700 p-3 text-white"
            disabled={loading || busy}
            onClick={() => action(() => create(id, permission, hours * 3600))}
          >
            Bağlantı oluştur
          </button>
        </div>
        {shares
          .filter((s) => s.status === "active")
          .map((s) => {
            const link =
              s.permission === "download"
                ? location.origin + "/api/v1/share/" + s.token + "/content"
                : s.publicUrl;
            return (
              <div key={s.shareId} className="grid min-w-0 gap-2 border-t pt-3">
                <span>
                  {s.permission === "once"
                    ? "Tek indirme"
                    : s.permission === "download"
                      ? "İndirme"
                      : "Önizleme"}{" "}
                  · {new Date(s.expiresAt).toLocaleString("tr")} tarihine kadar
                </span>
                {
                  <details className="rounded-lg border bg-slate-50 p-3">
                    <summary className="cursor-pointer">
                      QR kod ile paylaş
                    </summary>
                    <div className="mt-3 grid justify-items-center gap-2">
                      <QRCodeCanvas
                        value={s.publicUrl}
                        size={220}
                        level="M"
                        marginSize={4}
                        title="Süreli önizleme bağlantısı"
                      />
                      <span>
                        QR kod aynı süre ve erişim izinlerini kullanır.
                      </span>
                      <button
                        className="text-blue-700"
                        onClick={(e) => {
                          const canvas =
                            e.currentTarget.parentElement?.querySelector(
                              "canvas",
                            );
                          if (!canvas) return;
                          const a = document.createElement("a");
                          a.href = canvas.toDataURL();
                          a.download = "StellCodex-QR.png";
                          a.click();
                        }}
                      >
                        QR kodu indir
                      </button>
                    </div>
                  </details>
                }
                {s.permission === "download" && (
                  <div className="flex flex-wrap justify-between gap-2 text-blue-700">
                    <a target="_blank" rel="noreferrer" href={s.publicUrl}>
                      StellCodex’te önizle ↗
                    </a>
                    <button
                      onClick={() =>
                        action(async () => {
                          await navigator.clipboard.writeText(s.publicUrl);
                          set("Önizleme bağlantısı kopyalandı.");
                        })
                      }
                    >
                      Önizleme linkini kopyala
                    </button>
                    {typeof navigator !== "undefined" && !!navigator.share && (
                      <button
                        onClick={() =>
                          action(() =>
                            navigator.share({ title: name, url: s.publicUrl }),
                          )
                        }
                      >
                        Telefonda paylaş
                      </button>
                    )}
                  </div>
                )}
                <input
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                  className="min-w-0 rounded border p-2"
                />
                <div className="flex justify-between">
                  <button
                    onClick={() =>
                      action(async () => {
                        await navigator.clipboard.writeText(link);
                        set("Kopyalandı.");
                      })
                    }
                  >
                    {s.permission === "download"
                      ? "İndirme linkini kopyala"
                      : "Bağlantıyı kopyala"}
                  </button>
                  <button
                    disabled={busy}
                    className="text-red-700"
                    onClick={() => action(() => revoke(s.shareId))}
                  >
                    Erişimi kaldır
                  </button>
                </div>
              </div>
            );
          })}
        {message || error}
      </div>
    </div>
  );
}
