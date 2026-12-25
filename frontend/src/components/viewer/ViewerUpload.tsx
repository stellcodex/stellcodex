"use client";

import Link from "next/link";
import * as React from "react";
import { getFileStatus, uploadFile } from "@/lib/api/files";
import { listProjects } from "@/lib/api/projects";
import type { RawProject } from "@/lib/contracts/projects";

export function ViewerUpload({ fixedProject, onAccepted }: { fixedProject?: { id: string; name: string }; onAccepted?: (fileId: string) => void }) {
  const [projects, setProjects] = React.useState<RawProject[] | null>(null);
  const [projectError, setProjectError] = React.useState(false);
  const [check, setCheck] = React.useState(0);
  const [projectId, setProjectId] = React.useState("");
  const targetProjectId = fixedProject?.id ?? projectId;
  const [file, setFile] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const uploadLock = React.useRef(false);
  const [stage,setStage] = React.useState("");
  React.useEffect(() => {
    if (!receipt || stage !== "queued") return;
    let active = true;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      const status = await getFileStatus(receipt).catch(() => null);
      if (active && status && ["succeeded", "failed"].includes(status.state)) setStage(status.state);
    }, 4000);
    return () => { active = false; clearInterval(timer); };
  },[receipt,stage]);
  const fileInput = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (fixedProject) return;
    let active = true;
    void listProjects().then((rows) => {
      if (!active) return;
      setProjects(rows);
      setProjectId(rows.some(row => row.id === "default") ? "default" : rows[0]?.id ?? "");
    }).catch(() => { if (active) setProjectError(true); });
    return () => { active = false; };
  }, [check, fixedProject]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploadLock.current || !file || (!fixedProject && !projects?.some((project) => project.id === targetProjectId))) return;
    uploadLock.current = true;
    setBusy(true);
    setError("");
    setReceipt(null);
    setProgress(0);
    try {
      const result = await uploadFile(file, { projectId: targetProjectId, onProgress: ({ progress: percent }) => setProgress((old) => Math.max(old, percent)) });
      setStage(result.processing ? "queued" : result.viewerReady ? "succeeded" : "");
      setReceipt(result.file_id);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      onAccepted?.(result.file_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dosya yüklenemedi.");
    } finally {
      uploadLock.current = false;
      setBusy(false);
    }
  }

  const enabled = Boolean(fixedProject || projects?.length);
  return (
    <section aria-labelledby="viewer-upload-heading" className="rounded-lg border border-slate-200 p-4" id="dosya-yukle">
      <h2 className="text-base font-semibold" id="viewer-upload-heading">Dosya yükle</h2>
      <p className="mt-1 break-words text-sm text-slate-600">{fixedProject ? `Hedef klasör: ${fixedProject.name}` : "Klasör seçmezsen dosya Diskim içine kaydedilir."}</p>
      {!fixedProject && (projectError ? <div className="mt-3 text-sm" role="alert">Projeler alınamadı. <button className="underline" type="button" onClick={() => { setProjectError(false); setCheck((old) => old + 1); }}>Tekrar dene</button></div>
        : projects === null ? <p className="mt-3 text-sm" role="status">Projeler getiriliyor…</p>
        : !enabled ? <p className="mt-3 text-sm">Henüz proje yok. <Link className="underline" href="/projects">Proje oluştur</Link></p> : null)}
      {enabled ? (
        <form className="mt-3 grid min-w-0 gap-3" onSubmit={(event) => void submit(event)}>
          {!fixedProject ? <label className="grid gap-1 text-sm">Proje klasörü
            <select className="min-h-11 rounded border border-slate-300 px-2" disabled={busy} onChange={(event) => setProjectId(event.target.value)} required value={projectId}>
              <option value="">Proje seç</option>
              {projects?.map((project) => <option key={project.id} value={project.id}>{project.id === "default" ? "Diskim (C:)" : project.name}</option>)}
            </select>
          </label> : null}
          <label className="grid min-w-0 gap-1 text-sm">Dosya
            <span className="text-xs text-slate-600">STEP / STP (128 MiB, sıkıştırıldığında en fazla 20 MiB) ve diğer desteklenen dosyalar (20 MiB).</span>
            <input className="max-w-full min-w-0 text-sm" disabled={busy} ref={fileInput} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setReceipt(null); setError(""); }} required type="file" />
          </label>
          <button className="min-h-11 w-fit rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={!file || !targetProjectId || busy} type="submit">Yüklemeyi başlat</button>
        </form>
      ) : null}
      {busy ? <p className="mt-3 text-sm" role="status">{!progress && file && /\.ste?p$/i.test(file.name) ? "STEP dosyası gönderime hazırlanıyor…" : progress >= 100 ? "Dosya gönderildi. Sunucu yanıtı bekleniyor." : `Dosya gönderiliyor: %${progress}`}</p> : null}
      {error ? <p className="mt-3 break-words text-sm text-red-800" role="alert">{error}</p> : null}
      {receipt ? <p className="mt-3 text-sm" role="status">{stage === "queued" ? "Dosya kaydedildi. Önizleme sunucuda hazırlanıyor." : stage === "failed" ? "Dosya kaydedildi ancak önizleme hazırlanamadı." : "Dosya alındı."} {stage === "succeeded" ? <Link className="font-semibold underline" href={`/files/${encodeURIComponent(receipt)}/viewer`}>3B modeli aç</Link> : <Link className="font-semibold underline" href={`/files/${encodeURIComponent(receipt)}`}>Dosyanın durumunu aç</Link>}</p> : null}
    </section>
  );
}
