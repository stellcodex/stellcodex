"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { createProject } from "@/lib/api/projects";
import { useProjects } from "@/lib/hooks/useProjects";
import { ProjectTable } from "./ProjectTable";

export function ProjectsScreen() {
  const router = useRouter();
  const { filters, projects, loading, error, refresh } = useProjects();
  const [draftName, setDraftName] = React.useState("");
  const busyRef = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState("");

  async function handleCreateProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draftName.trim() || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setCreateError("");
    try {
      const created = await createProject(draftName.trim());
      setDraftName("");
      setCreating(false);
      filters.setProjectSearch("");
      filters.setProjectStatus("all");
      router.push(`/projects/${encodeURIComponent(created.id)}`);
    } catch {
      setCreateError("Proje klasörü oluşturulamadı. Tekrar dene.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-200 bg-slate-50 px-3 py-3 sm:px-5">
        <h1 className="text-lg font-semibold">Çelik Gezgini</h1>
        <nav aria-label="Klasör yolu" className="mt-2 text-sm"><span aria-current="page">Projelerim</span></nav>
      </header>
      <div className="grid min-w-0 md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Dosya alanı" className="hidden border-r border-slate-200 bg-slate-50 p-3 md:block">
          <span aria-current="page" className="block rounded bg-blue-100 px-2 py-2 text-sm font-medium">Projelerim</span>
        </nav>
        <div className="grid min-w-0 content-start gap-3 p-3">
          <div aria-label="Proje işlemleri" className="flex min-w-0 flex-wrap items-center gap-2">
            <button aria-expanded={creating} className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white" disabled={busy} onClick={() => setCreating((value) => !value)} type="button">{creating ? "Kapat" : "Yeni proje klasörü"}</button>
            <button className="rounded border border-slate-300 px-3 py-2 text-sm" disabled={loading || busy} onClick={() => void refresh()} type="button">Yenile</button>
            <input aria-label="Proje ara" className="w-full min-w-0 rounded border border-slate-300 px-2 py-2 text-sm sm:w-52" onChange={(event) => filters.setProjectSearch(event.target.value)} placeholder="Projelerde ara" value={filters.projectSearch} />
          </div>
          {creating ? (
            <form className="flex flex-wrap gap-2 rounded border border-slate-200 p-2" onSubmit={(e) => void handleCreateProject(e)}>
              <input aria-label="Proje klasörü adı" className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-2 text-sm" disabled={busy} maxLength={128} onChange={(event) => setDraftName(event.target.value)} placeholder="Klasör adı" required value={draftName} />
              <button className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-50" disabled={busy || !draftName.trim()} type="submit">{busy ? "Oluşturuluyor…" : "Oluştur ve dosya ekle"}</button>
              {createError ? <p className="basis-full text-sm text-red-800" role="alert">{createError}</p> : null}
            </form>
          ) : null}
          <details className="rounded border border-slate-200 p-2 text-sm">
            <summary className="cursor-pointer py-3">Sırala ve filtrele</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <select aria-label="Duruma göre filtrele" className="rounded border border-slate-300 p-2" onChange={(event) => filters.setProjectStatus(event.target.value)} value={filters.projectStatus}>
                <option value="all">Tüm durumlar</option><option value="ready">Hazır</option><option value="failed">Başarısız</option><option value="queued">Sırada</option><option value="processing">İşleniyor</option>
              </select>
              <select aria-label="Proje sıralaması" className="rounded border border-slate-300 p-2" onChange={(event) => filters.setSortMode(event.target.value as "updated_desc" | "updated_asc" | "name_asc")} value={filters.sortMode}>
                <option value="updated_desc">Önce en yeni</option><option value="updated_asc">Önce en eski</option><option value="name_asc">Ada göre</option>
              </select>
            </div>
          </details>
          {error ? <p className="text-sm" role="alert">Proje klasörleri alınamadı. <button className="underline" onClick={() => void refresh()} type="button">Tekrar dene</button></p>
            : loading ? <p className="text-sm" role="status">Proje klasörleri getiriliyor…</p>
            : <ProjectTable projects={projects} />}
        </div>
      </div>
    </section>
  );
}
