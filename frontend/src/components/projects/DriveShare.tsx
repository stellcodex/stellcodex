import * as React from "react";
import { useShares } from "@/lib/hooks/useShares";
export function DriveShare({
  id,
  name,
  close,
}: {
  id: string;
  name: string;
  close: () => void;
}) {
  const { shares, create, revoke, error, loading } = useShares(id);
  const [days, choose] = React.useState(7),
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
        <p>Bağlantıya sahip herkes süre dolana kadar dosyayı indirebilir.</p>
        <div className="flex gap-3">
          <select
            aria-label="Geçerlilik"
            value={days}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {[1, 7, 30].map((n) => (
              <option key={n} value={n}>
                {n} gün
              </option>
            ))}
          </select>
          <button
            className="rounded-lg bg-blue-700 p-3 text-white"
            disabled={loading || busy}
            onClick={() => action(() => create(id, "download", days * 86400))}
          >
            İndirme bağlantısı oluştur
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
              <div key={s.shareId} className="grid gap-2 border-t pt-3">
                <span>
                  {new Date(s.expiresAt).toLocaleString("tr")} tarihine kadar
                </span>
                <input
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                  className="rounded border p-2"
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
                    Kopyala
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
