"use client";

import Link from "next/link";
import * as React from "react";
import { ShareDialog } from "@/components/shares/ShareDialog";
import { useProjectDetail } from "@/lib/hooks/useProjectDetail";
import { useProjects } from "@/lib/hooks/useProjects";
import { createShare } from "@/lib/api/shares";
import { ViewerUpload } from "../viewer/ViewerUpload";
import { ExplorerFilePane } from "./ExplorerFilePane";

export interface ProjectDetailScreenProps {
  projectId: string;
}

export function ProjectDetailScreen({ projectId }: ProjectDetailScreenProps) {
  return <ProjectFolder key={projectId} projectId={projectId} />;
}

function ProjectFolder({ projectId }: ProjectDetailScreenProps) {
  const { project, workflowSummary, loading, error, refresh } = useProjectDetail(projectId);
  const { allProjects: projects, loading: foldersLoading, error: foldersError } = useProjects();
  const [shareFileId, setShareFileId] = React.useState<string | null>(null);
  const [shareNotice, setShareNotice] = React.useState<{ url: string; copy: "idle" | "ok" | "manual" } | null>(null);
  const [foldersOpen, setFoldersOpen] = React.useState(false);
  const [showUpload, setShowUpload] = React.useState(false);

  return (
    <section className="grid min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-200 bg-slate-50 px-3 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">Çelik Gezgini</h1>
          <button aria-controls="explorer-folders" aria-expanded={foldersOpen} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm" onClick={() => setFoldersOpen((open) => !open)} type="button">{foldersOpen ? "Klasör panelini kapat" : "Klasör panelini aç"}</button>
        </div>
        <nav aria-label="Klasör yolu" className="mt-2 flex min-w-0 flex-wrap gap-2 text-sm">
          <Link className="underline" href="/projects">Projelerim</Link>
          <span aria-hidden="true">›</span><span className="min-w-0 break-words" aria-current="page">{project?.name ?? "Proje klasörü"}</span>
        </nav>
      </header>
      <div className={foldersOpen ? "grid min-w-0 md:grid-cols-[13rem_minmax(0,1fr)]" : "grid min-w-0"}>
        <nav aria-label="Proje klasörleri" className={foldersOpen ? "max-h-[45dvh] min-w-0 overflow-auto border-b border-slate-200 bg-slate-50 p-3 md:max-h-none md:border-b-0 md:border-r" : "hidden"} id="explorer-folders">
          <h2 className="mb-2 text-sm font-medium">Klasörler</h2>
          {foldersLoading ? <p className="text-xs text-slate-600">Klasörler getiriliyor…</p> : foldersError ? <Link className="text-sm underline" href="/projects">Klasörleri yeniden aç</Link> : null}
          <ul className="grid gap-1">
            {projects.map((folder) => <li key={folder.projectId}><Link aria-current={folder.projectId === projectId ? "page" : undefined} className="block break-words rounded px-2 py-2 text-sm hover:bg-slate-200 aria-[current=page]:bg-blue-100" href={`/projects/${encodeURIComponent(folder.projectId)}`}>{folder.name}</Link></li>)}
          </ul>
        </nav>
        <div className="grid min-w-0 content-start gap-3 p-3">
          {loading && !project ? <p className="text-sm" role="status">Klasör getiriliyor…</p> : null}
          {error || (!project && !loading) ? <div className="text-sm" role="alert">{project ? "Klasör güncellenemedi." : "Klasör açılamadı."} <button className="underline" onClick={() => void refresh()} type="button">Tekrar dene</button></div> : null}
          {project ? (
            <>
              <div aria-label="Klasör işlemleri" className="flex flex-wrap gap-2">
                <button aria-controls="project-upload-panel" aria-expanded={showUpload} className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white" onClick={() => setShowUpload((value) => !value)} type="button">{showUpload ? "Yüklemeyi gizle" : "Dosya yükle"}</button>
                <button className="rounded border border-slate-300 px-3 py-2 text-sm" disabled={loading} onClick={() => void refresh()} type="button">Yenile</button>
              </div>
              {workflowSummary ? <p className="text-xs text-slate-600" aria-label="İş akışı özeti">
                Hazır: {workflowSummary.readyCount} · İşleniyor: {workflowSummary.processingCount} · Başarısız: {workflowSummary.failedCount}
              </p> : null}
              <div hidden={!showUpload} id="project-upload-panel">
                <ViewerUpload fixedProject={{ id: project.projectId, name: project.name }} onAccepted={() => { void refresh(); }} />
              </div>
              {shareNotice ? <div className="flex flex-wrap items-center gap-2 rounded border border-slate-200 p-2 text-sm" role="status">
                <span>{shareNotice.copy === "ok" ? "Bağlantı kopyalandı." : shareNotice.copy === "manual" ? "Otomatik kopyalanamadı. Adresi seçip kopyalayabilirsin." : "Paylaşım bağlantısı hazır."}</span>
                <a className="underline" href={shareNotice.url} rel="noopener noreferrer" target="_blank">Bağlantıyı aç</a>
                <button className="underline" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareNotice.url);
                    setShareNotice({ ...shareNotice, copy: "ok" });
                  } catch {
                    setShareNotice({ ...shareNotice, copy: "manual" });
                  }
                }} type="button">Kopyala</button>
                {shareNotice.copy === "manual" ? <input aria-label="Paylaşım adresi" className="min-w-0 flex-1 rounded border border-slate-300 p-1" onFocus={(event) => event.target.select()} readOnly value={shareNotice.url} /> : null}
              </div> : null}
              <ExplorerFilePane files={project.files} projectId={project.projectId} onShare={setShareFileId} />
            </>
          ) : null}
        </div>
      </div>
      <ShareDialog
        onClose={() => setShareFileId(null)}
        onCreate={async (permission, expires) => {
          if (!shareFileId || !project?.files.some((file) => file.fileId === shareFileId)) throw new Error("Önce klasörden bir dosya seç.");
          const data = await createShare(shareFileId, permission, expires);
          if (typeof data.token !== "string" || !/^[a-f0-9]{16,128}$/i.test(data.token)) throw new Error("Paylaşım bağlantısı doğrulanamadı.");
          setShareNotice({ url: new URL(`/s/${data.token}`, window.location.origin).href, copy: "idle" });
        }}
        open={shareFileId !== null}
      />
    </section>
  );
}
