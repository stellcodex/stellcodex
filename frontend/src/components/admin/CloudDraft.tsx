import { useState, useRef, useEffect } from "react";
import type { Doc } from "./studioGit";
type Draft = {
  name: string;
  docs: Record<string, Doc>;
  tree: string[];
  sha: string;
};
export function CloudDraft({
  draft,
  restore,
  disabled,
}: {
  draft: Draft;
  restore: (d: Draft) => void;
  disabled: boolean;
}) {
  const [version, update] = useState<string | null>(null);
  const [synced, mark] = useState<Draft>();
  const current = useRef(draft);
  useEffect(() => {
    current.current = draft;
  }, [draft]);
  const changed =
    synced &&
    (synced.docs !== draft.docs ||
      synced.sha !== draft.sha ||
      synced.name !== draft.name);

  const [busy, wait] = useState(false);
  const [status, report] = useState("");
  async function sync(action: "load" | "save") {
    if (
      action === "load" &&
      Object.keys(draft.docs).length &&
      !confirm(
        "Sunucudaki sürüm yerel çalışma alanının yerini alacak. Devam edilsin mi?",
      )
    )
      return;
    wait(true);
    try {
      const body = JSON.stringify({
        action,
        version,
        data: action === "save" ? draft : undefined,
      });
      if (new Blob([body]).size > 4000000)
        throw Error("Kayıt 4 MB sınırını aşıyor. Bazı dosyaları kapatın.");
      const res = await fetch("/studio-workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (res.status === 409)
        throw Error(
          "Sunucuda başka bir sürüm var. Önce yerel ZIP indirin, sonra sunucudan açın.",
        );
      if (!res.ok) throw Error("Sunucu işlemi başarısız · " + res.status);
      const result = await res.json();
      if (action === "load" && !result.data) {
        report("Sunucuda henüz kayıt yok.");
        return;
      }
      if (action === "load" && current.current.docs !== draft.docs)
        throw Error("Yerel dosyalar değişti. Açma iptal edildi.");
      if (action === "load") restore(result.data);
      mark(result.data ?? draft);
      update(result.version);
      report(action === "load" ? "Sunucudan açıldı" : "Sunucuya kaydedildi");
    } catch (e) {
      report(e instanceof Error ? e.message : "Kayıt hatası");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-700 p-3">
      <button
        className="rounded bg-blue-700 px-3 py-2"
        disabled={busy || disabled}
        onClick={() => sync("save")}
      >
        Sunucuya kaydet
      </button>
      <button disabled={busy || disabled} onClick={() => sync("load")}>
        Sunucudan aç
      </button>
      <span role="status">
        {busy
          ? "Aktarılıyor…"
          : changed &&
              ["Sunucudan açıldı", "Sunucuya kaydedildi"].includes(status)
            ? "Sunucuya kaydedilmemiş değişiklikler"
            : status}
      </span>
    </div>
  );
}
