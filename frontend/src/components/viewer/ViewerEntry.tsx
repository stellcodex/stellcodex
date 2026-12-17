"use client";

import Link from "next/link";
import * as React from "react";

import { listFiles } from "@/lib/api/files";
import type { RawFileSummary } from "@/lib/contracts/files";
import { ViewerUpload } from "./ViewerUpload";

function readyModels(rows: RawFileSummary[]) {
  return rows.filter((row) => row.kind === "3d" && row.status === "ready" && Boolean(row.gltf_url));
}

export function ViewerEntry() {
  const [state,setState] = React.useState<"loading"|"ready"|"error">("loading");
  const [items,setItems] = React.useState<RawFileSummary[]>([]);
  const [check,setCheck] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    void listFiles().then((rows) => {
      if (!active) return;
      setItems(readyModels(rows));
      setState("ready");
    }).catch(() => {
      if (active) setState("error");
    });
    return () => { active = false; };
  }, [check]);

  return (
    <section lang="tr" className="mx-auto max-w-3xl h-full overflow-y-auto space-y-5 px-4 py-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">CAD görüntüleyici</h1>
        <p className="text-sm text-slate-600">Hazır bir model seç, yeni bir dosya yükle veya örnekle başla.</p>
      </header>
      <div className="flex flex-wrap gap-3">
        <Link className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white" href="/ornek-cad" style={{ color: "#ffffff", backgroundColor: "#0f172a" }}>3B örneği aç</Link>
        <a className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium" href="#dosya-yukle">Dosya yükle</a>
        <Link className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium" href="/projects">Çelik Gezgini’ne git</Link>
      </div>
      <ViewerUpload />
      <div aria-live="polite" className="rounded-lg border border-slate-200 p-4">
        <h2 className="mb-2 text-sm font-semibold">Açılmaya hazır modeller</h2>
        {state === "loading" ? <p className="text-sm text-slate-600">Dosyalar getiriliyor…</p> : null}
        {state === "error" ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-slate-600">Dosya listesi alınamadı. Örneği yine de açabilirsin.</p>
            <button className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => { setState("loading"); setCheck((n)=>n+1); }} type="button">Tekrar dene</button>
          </div>
        ) : null}
        {state === "ready" && items.length === 0 ? <p className="text-sm text-slate-600">Henüz hazır bir 3B dosya yok.</p> : null}
        {state === "ready" && items.length > 0 ? (
          <ul className="space-y-2">
            {items.map((file) => (
              <li key={file.file_id}>
                <Link className="block break-words rounded-lg border border-slate-200 px-3 py-3 text-sm underline" href={`/files/${encodeURIComponent(file.file_id)}/viewer`}>{file.original_name}</Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
