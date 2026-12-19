"use client";

import Link from "next/link";
import * as React from "react";
import { UploadProcessingError, retryUploadProcessing, uploadFile } from "@/lib/api/files";
import { listProjects } from "@/lib/api/projects";
import type { RawProject } from "@/lib/contracts/projects";

export function ViewerUpload({ fixedProject, onAccepted }: { fixedProject?: { id: string; name: string }; onAccepted?: () => void }) {
  const [projects, setProjects] = React.useState<RawProject[] | null>(null);
  const [projectError, setProjectError] = React.useState(false);
  const [check, setCheck] = React.useState(0);
  const [projectId, setProjectId] = React.useState("");
  const targetProjectId = fixedProject?.id ?? projectId;
  const [file, setFile] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [transferred, setTransferred] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [receipt, setReceipt] = React.useState<{ id: string; project: string } | null>(null);
  const [retryId, setRetryId] = React.useState<string | null>(null);
  const uploadLock = React.useRef(false);
  const fileInput = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (fixedProject) return;
    let active = true;
    void listProjects().then((rows) => {
      if (!active) return;
      if (!rows.length) {
        setProjects([]);
        setProjectId("default");
        return;
      }
      setProjects(rows);
      setProjectId(rows.length === 1 ? rows[0].id : "");
    }).catch(() => { if (active) setProjectError(true); });
    return () => { active = false; };
  }, [check, fixedProject]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validTarget = fixedProject || (projects?.length === 0
      ? targetProjectId === "default"
      : projects?.some((project) => project.id === targetProjectId));
    if (uploadLock.current || !file || !targetProjectId || !validTarget) return;
    uploadLock.current = true;
    setBusy(true);
    setError("");
    setReceipt(null);
    setRetryId(null);
    setProgress(0);
    setTransferred(false);
    try {
      const result = await uploadFile(file, { projectId: targetProjectId, onProgress: ({ progress: percent, transferred: sent }) => {
        setProgress((old) => Math.max(old, percent));
        if (sent) setTransferred(true);
      } });
      setReceipt({ id: result.file_id, project: targetProjectId });
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      onAccepted?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dosya yüklenemedi.");
      if (cause instanceof UploadProcessingError) {
        // The server already saved the original. Retry processing, not upload.
        setRetryId(cause.fileId);
        setReceipt({ id: cause.fileId, project: targetProjectId });
        setFile(null);
        if (fileInput.current) fileInput.current.value = "";
        onAccepted?.();
      }
    } finally {
      uploadLock.current = false;
      setBusy(false);
    }
  }

  async function retry() {
    if (uploadLock.current || !retryId) return;
    uploadLock.current = true;
    setBusy(true);
    setError("");
    try {
      await retryUploadProcessing(retryId);
      setProgress(100);
      setRetryId(null);
      onAccepted?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "İşlem yeniden başlatılamadı.");
    } finally {
      uploadLock.current = false;
      setBusy(false);
    }
  }

  const enabled = Boolean(fixedProject || (projects && !projectError));
  return (
    <section aria-labelledby="viewer-upload-heading" className="rounded-lg border border-slate-200 p-4" id="dosya-yukle">
      <h2 className="text-base font-semibold" id="viewer-upload-heading">Dosya yükle</h2>
      <p className="mt-1 break-words text-sm text-slate-600">{fixedProject ? `Hedef klasör: ${fixedProject.name}` : "Modeli hangi proje klasörüne yüklemek istediğini seç."}</p>
      {!fixedProject && (projectError ? <div className="mt-3 text-sm" role="alert">Projeler alınamadı. <button className="underline" type="button" onClick={() => { setProjectError(false); setCheck((old) => old + 1); }}>Tekrar dene</button></div>
        : projects === null ? <p className="mt-3 text-sm" role="status">Projeler getiriliyor…</p>
        : !projects.length ? <p className="mt-3 text-sm">Dosya varsayılan klasöre yüklenecek. <Link className="underline" href="/projects">Proje oluştur</Link></p> : null)}
      {enabled ? (
        <form className="mt-3 grid min-w-0 gap-3" onSubmit={(event) => void submit(event)}>
          {!fixedProject && projects?.length ? <label className="grid min-w-0 gap-1 text-sm">Proje klasörü
            <select className="min-h-11 min-w-0 max-w-full rounded border border-slate-300 px-2" disabled={busy} onChange={(event) => setProjectId(event.target.value)} required value={projectId}>
              <option value="">Proje seç</option>
              {projects?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label> : null}
          <label className="grid min-w-0 gap-1 text-sm">CAD dosyası
            <input className="max-w-full min-w-0 text-sm" disabled={busy} ref={fileInput} onChange={(event) => setFile(event.target.files?.[0] ?? null)} required type="file" />
          </label>
          <button className="min-h-11 w-fit rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || !file || !targetProjectId} type="submit">Yüklemeyi başlat</button>
        </form>
      ) : null}
      {busy ? <p className="mt-3 text-sm" role="status">{retryId ? "İşlem yeniden başlatılıyor…" : transferred ? "Dosya gönderildi. Sunucu yanıtı bekleniyor." : `Dosya gönderiliyor: %${progress}`}</p> : null}
      {error ? <p className="mt-3 break-words text-sm text-red-800" role="alert">{error}</p> : null}
      {retryId ? <button className="mt-3 min-h-11 rounded-lg border border-slate-300 px-3 text-sm" disabled={busy} onClick={() => void retry()} type="button">Dosyayı yeniden yüklemeden işlemi tekrar dene</button> : null}
      {receipt ? <p className="mt-3 text-sm" role="status">Dosya alındı. Model henüz hazır olmayabilir. <Link className="font-semibold underline" href={`/files/${encodeURIComponent(receipt.id)}`}>Dosyanın durumunu aç</Link>{" "}
        {!retryId && <Link className="font-semibold underline" href={`/files/${encodeURIComponent(receipt.id)}/viewer?project=${encodeURIComponent(receipt.project)}`}>Önizlemeyi aç</Link>}
      </p> : null}
    </section>
  );
}
