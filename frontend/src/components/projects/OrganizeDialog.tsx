import * as React from "react";
import { apiJson } from "@/lib/api/fetch";
import { planFiles } from "./organize";
export function OrganizeDialog({
  rows,
  items,
  finish,
}: {
  rows: Parameters<typeof planFiles>[0];
  items: Parameters<typeof planFiles>[1];
  finish: (message?: string) => void;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [prefix, set] = React.useState("Dosya"),
    [start, number] = React.useState("1"),
    [group, mode] = React.useState(false),
    [busy, lock] = React.useState(false);
  const plan = planFiles(rows, items, prefix, group, Number(start));
  const submit = (data: object) =>
    apiJson<{ id: string }>("/drive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  async function apply() {
    lock(true);
    const created = new Map<string, string>();
    let count = 0;
    try {
      for (const { f, folder, target, name } of plan) {
        if (group) {
          const k = f.parent + "/" + folder;
          let parent = target || created.get(k);
          if (!parent) {
            parent = (
              await submit({ kind: "folder", name: folder, parent: f.parent })
            ).id;
            created.set(k, parent);
          }
          await submit({ kind: "file", id: f.id, parent });
        } else await submit({ kind: "file", id: f.id, name });
        count++;
      }
      finish(count + " dosya düzenlendi.");
    } catch {
      finish(
        count +
          " dosya düzenlendi. İşlem durdu. Oluşturulan klasörler ve tamamlanan değişiklikler korundu.",
      );
    }
  }
  return (
    <dialog
      ref={ref}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => (busy ? e.preventDefault() : finish())}
      className="m-auto max-h-[85dvh] w-[min(95vw,530px)] rounded-xl bg-white p-5 text-sm text-slate-900 backdrop:bg-slate-950/40"
    >
      <div className="grid gap-4">
        <strong>{rows.length} dosyayı düzenle</strong>
        <select
          className="rounded border px-2"
          aria-label="Düzenleme türü"
          disabled={busy}
          value={group ? "group" : "rename"}
          onChange={(e) => mode(e.target.value === "group")}
        >
          <option value="rename">Toplu yeniden adlandır</option>
          <option value="group">Uzantıya göre klasörle</option>
        </select>
        {group ? (
          <p>
            Her dosya bulunduğu klasörün içindeki uzantı klasörüne taşınır.
            Eksik klasörler oluşturulur.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <label>
              Ad ön eki
              <input
                className="w-full rounded border px-2"
                disabled={busy}
                value={prefix}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <label>
              Başlangıç numarası
              <input
                className="w-full rounded border px-2"
                type="number"
                min="1"
                disabled={busy}
                value={start}
                onChange={(e) => number(e.target.value)}
              />
            </label>
          </div>
        )}
        <ul className="max-h-[35vh] overflow-auto">
          {plan.map(({ f, name, folder, error }) => (
            <li className="break-all border-t py-2" key={f.id}>
              {f.name} →{" "}
              <strong>
                {group ? folder + "/" : ""}
                {name}
              </strong>
              {error && <span className="block text-red-700">{error}</span>}
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-3">
          <button disabled={busy} onClick={() => finish()}>
            Vazgeç
          </button>
          <button
            className="rounded bg-blue-700 px-4 text-white disabled:opacity-40"
            disabled={busy || plan.some((x) => x.error)}
            onClick={apply}
          >
            {busy ? "İşleniyor…" : "Uygula"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
