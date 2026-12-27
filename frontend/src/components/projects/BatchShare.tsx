import * as React from "react";
import { createShare, revokeShare } from "@/lib/api/shares";
import { mapShareRecord } from "@/lib/mappers/shareMappers";

type Entry = { id: string; name: string };
type Link = ReturnType<typeof mapShareRecord>;
export function BatchShare({
  files,
  close,
}: {
  files: Entry[];
  close: () => void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [pass, enter] = React.useState("");
  const [once, setOnce] = React.useState(false);
  const [hours, setHours] = React.useState(24),
    [busy, lock] = React.useState(false),
    [notice, setNotice] = React.useState("");
  const [links, update] = React.useState<Record<string, Link>>({});
  React.useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const active = files.filter((f) => links[f.id]?.status === "active");
  async function run(revoke: boolean) {
    lock(true);
    setNotice("");
    let failed = 0;
    try {
      for (const f of revoke ? active : files.filter((f) => !links[f.id])) {
        try {
          const link = revoke
            ? links[f.id]
            : mapShareRecord(
                await createShare(
                  f.id,
                  once ? "once" : "download",
                  hours * 3600,
                  pass || undefined,
                ),
                location.origin,
                f.id,
              );
          if (revoke) await revokeShare(link.shareId);
          update((prev) => ({
            ...prev,
            [f.id]: revoke ? { ...link, status: "revoked" } : link,
          }));
        } catch {
          failed++;
        }
      }
      setNotice(
        failed
          ? failed + " işlem başarısız. Tekrar deneyin."
          : revoke
            ? "Erişim kaldırıldı."
            : "Bağlantılar hazır.",
      );
    } finally {
      lock(false);
    }
  }
  const list = active
    .map((f) => f.name + " — " + links[f.id].publicUrl)
    .join("\n");
  const button = "rounded-lg border px-3 py-2 disabled:opacity-50";
  return (
    <dialog
      ref={dialog}
      aria-label="Toplu paylaşım"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
      className="m-auto w-[min(94vw,560px)] rounded-xl p-5 text-sm shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="grid gap-4">
        <div className="flex justify-between items-center">
          <strong>{files.length} dosyayı paylaş</strong>
          <button disabled={busy} onClick={close}>
            Kapat
          </button>
        </div>
        <p>
          Her dosya için ayrı bağlantı oluşturulur. Bağlantıyı alan herkes süre
          dolana kadar ilgili dosyayı indirebilir.
        </p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            disabled={busy || !!Object.keys(links).length}
            checked={once}
            onChange={(e) => setOnce(e.target.checked)}
          />
          Her bağlantı ilk indirme başladığında kapansın
        </label>
        <input
          type="password"
          disabled={busy || !!Object.keys(links).length}
          aria-label="Ortak parola"
          placeholder="İsteğe bağlı ortak parola · en az 8 karakter"
          autoComplete="new-password"
          className="rounded border px-3"
          value={pass}
          onChange={(e) => enter(e.target.value)}
        />
        <ul className="max-h-48 overflow-auto">
          {files.map((f) => (
            <li className="break-all border-b py-2" key={f.id}>
              {f.name} ·{" "}
              {links[f.id]?.status === "revoked"
                ? "İptal edildi"
                : links[f.id]
                  ? "Hazır"
                  : "Bağlantı yok"}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <select
            className={button}
            disabled={busy || !!Object.keys(links).length}
            aria-label="Geçerlilik"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          >
            {[1, 3, 5, 12, 24, 72, 168, 720].map((h) => (
              <option key={h} value={h}>
                {h < 24 ? h + " saat" : h / 24 + " gün"}
              </option>
            ))}
          </select>
          {files.some((f) => !links[f.id]) && (
            <button
              className={button + " bg-blue-700 text-white"}
              disabled={
                busy ||
                (!!pass &&
                  (!pass.trim() ||
                    [...pass].length < 8 ||
                    new TextEncoder().encode(pass).length > 72))
              }
              onClick={() => run(false)}
            >
              Bağlantıları oluştur
            </button>
          )}
        </div>
        {list && (
          <>
            <textarea
              aria-label="Paylaşım bağlantıları"
              readOnly
              value={list}
              rows={4}
              className="w-full border p-2"
              onFocus={(e) => e.target.select()}
            />
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                disabled={busy}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(list);
                    setNotice("Kopyalandı.");
                  } catch {
                    setNotice("Metni seçip kopyalayın.");
                  }
                }}
              >
                Tümünü kopyala
              </button>
              <button
                className={button}
                disabled={busy}
                onClick={() => run(true)}
              >
                Erişimleri kaldır
              </button>
            </div>
          </>
        )}
        <span role="status">{busy ? "İşleniyor…" : notice}</span>
      </div>
    </dialog>
  );
}
