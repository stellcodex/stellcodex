import * as React from "react";
import { labels, fingerprint, matches } from "./driveTools";
type Row = { id: string; name: string; size?: number };
export type Tags = Record<string, string[]>;
export function DriveDialog({
  rows,
  compare,
  tags,
  note,
  save,
  close,
}: {
  rows: Row[];
  compare: boolean;
  tags: Tags;
  note: string;
  save: (next: Tags, note: string) => Promise<void>;
  close: () => void;
}) {
  const [memo, write] = React.useState(note);
  const ref = React.useRef<HTMLDialogElement>(null);
  const stop = React.useRef(new AbortController());
  const [text, edit] = React.useState(
    rows.length === 1 ? (tags[rows[0].id] || []).join(", ") : "",
  );
  const [msg, show] = React.useState("");
  const [result, set] = React.useState<string[]>();
  const [running, run] = React.useState(false);
  React.useEffect(() => {
    ref.current?.showModal();
    const controller = new AbortController();
    stop.current = controller;
    return () => controller.abort();
  }, []);
  const groups = matches(result || []);
  const failed = result?.filter((x) => !x).length || 0;
  const button = "rounded-lg border px-3 py-2 text-sm";
  async function check() {
    run(true);
    const signal = stop.current.signal;
    const hashes: string[] = [];
    for (const f of rows) {
      if (signal.aborted) return;
      show(hashes.length + 1 + " / " + rows.length + " · " + f.name);
      try {
        const r = await fetch(
          "/api/v1/files/" + encodeURIComponent(f.id) + "/content",
          { signal, cache: "no-store" },
        );
        if (r.status !== 200) throw Error();
        const bytes = await r.arrayBuffer();
        if (f.size != null && bytes.byteLength !== f.size) throw Error();
        hashes.push(await fingerprint(bytes));
      } catch {
        hashes.push("");
      }
    }
    if (!signal.aborted) {
      show("");
      set(hashes);
      run(false);
    }
  }
  async function apply(remove: boolean) {
    const list = labels(text);
    if (rows.length > 1 && !list.length) {
      show("En az bir etiket girin.");
      return;
    }
    const next = { ...tags };
    for (const row of rows) {
      const old = tags[row.id] || [];
      const values =
        rows.length === 1
          ? list
          : remove
            ? old.filter((t) => !list.includes(t))
            : Array.from(new Set([...old, ...list]));
      if (values.length > 12 || values.some((t) => t.length > 32)) {
        show(
          "Öğe başına en fazla 12 etiket ve etiket başına 32 karakter kullanın.",
        );
        return;
      }
      if (values.length) next[row.id] = values;
      else delete next[row.id];
    }
    try {
      await save(next, memo.trim());
      close();
    } catch {
      show("Tarayıcı etiketleri kaydedemedi.");
    }
  }
  const tooLarge = rows.some((f) => (f.size || 0) > 128 * 1024 * 1024);
  return (
    <dialog
      ref={ref}
      className="m-auto max-h-[85dvh] w-[min(94vw,520px)] overflow-auto rounded-xl bg-white p-5 text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <strong>
            {compare ? "İçerik karşılaştırma" : "Etiketler"} · {rows.length} öğe
          </strong>
          <button className={button} onClick={close}>
            {running ? "Durdur" : "Kapat"}
          </button>
        </div>
        {compare ? (
          <>
            <p>
              Dosyalar sırayla bu cihaza okunur ve SHA-256 ile karşılaştırılır.
              Dosyalarınız değişmez. Dosya başına sınır 128 MiB.
            </p>
            {!result &&
              !running &&
              (tooLarge ? (
                <p>128 MiB üzerindeki dosyaları seçimden çıkarın.</p>
              ) : (
                <button
                  className={button + " bg-blue-700 text-white"}
                  onClick={check}
                >
                  Karşılaştırmayı başlat
                </button>
              ))}
            {result && (
              <>
                <strong>
                  {groups.length
                    ? groups.length + " aynı içerik grubu"
                    : failed
                      ? "Okunabilenler arasında eşleşme yok"
                      : "İçerikler farklı"}
                </strong>
                {failed > 0 && <p>{failed} dosya okunamadı. Sonuç eksik.</p>}
              </>
            )}
          </>
        ) : (
          <>
            <p>Virgülle ayırın. Etiketler yalnızca bu tarayıcıda saklanır.</p>
            <input
              className="rounded border px-2"
              aria-label="Etiket adları"
              value={text}
              placeholder="Kalıp, Teklif"
              onChange={(e) => edit(e.target.value)}
            />
            {rows.length === 1 && (
              <label>
                Açıklama · bu tarayıcıda
                <textarea
                  className="block w-full rounded border p-2"
                  maxLength={1000}
                  rows={3}
                  value={memo}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
            )}
            <div className="flex gap-2">
              <button
                className={button + " bg-blue-700 text-white"}
                onClick={() => apply(false)}
              >
                {rows.length === 1 ? "Kaydet" : "Etiket ekle"}
              </button>
              {rows.length > 1 && (
                <button className={button} onClick={() => apply(true)}>
                  Etiket kaldır
                </button>
              )}
            </div>
          </>
        )}
        <p role="status" className="break-all">
          {msg}
        </p>
        <ul>
          {rows.map((f, i) => {
            const g = groups.findIndex((group) => group.includes(i));
            return (
              <li key={f.id} className="break-all border-t py-2">
                {f.name}{" "}
                {result ? (
                  <strong>
                    {" "}
                    ·{" "}
                    {!result[i]
                      ? "Okunamadı"
                      : g >= 0
                        ? "Grup " + (g + 1)
                        : "Eşleşme yok"}
                  </strong>
                ) : (
                  !compare && tags[f.id]?.join(", ")
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
