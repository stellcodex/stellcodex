"use client";

import * as React from "react";

import { Button } from "@/components/primitives/Button";
import { Card } from "@/components/primitives/Card";
import { Input } from "@/components/primitives/Input";
import { Select } from "@/components/primitives/Select";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { createProject } from "@/lib/api/projects";
import { useProjects } from "@/lib/hooks/useProjects";

import { ProjectTable } from "./ProjectTable";

export function ProjectsScreen() {
  const { filters, projects, loading, error, refresh } = useProjects();
  const [draftName, setDraftName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [createError, setCreateError] = React.useState("");

  async function handleCreateProject() {
    if (!draftName.trim() || busy) return;
    setCreateError("");
    setBusy(true);
    try {
      await createProject(draftName.trim());
      setDraftName("");
      await refresh();
    } catch {
      setCreateError("Proje klasörü oluşturulamadı. Tekrar dene.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <RouteLoadingState title="Proje klasörleri getiriliyor" />;
  if (error) return <RouteErrorState actionLabel="Tekrar dene" description={error} onAction={() => void refresh()} title="Projeler alınamadı" />;

  return (
    <div className="space-y-6">
      <PageHeader subtitle="Proje klasörlerini aç, dosyaları incele ve yükle." title="Çelik Gezgini" />
      <Card title="Yeni proje klasörü">
        <div className="flex flex-col gap-3 md:flex-row">
          <Input onChange={(event) => setDraftName(event.target.value)} aria-label="Proje klasörü adı" placeholder="Örn. Kalıp tasarımı" value={draftName} />
          <Button disabled={busy || !draftName.trim()} onClick={() => void handleCreateProject()} variant="primary">
            {busy ? "Oluşturuluyor…" : "Klasör oluştur"}
          </Button>
        </div>
        {createError ? <p className="mt-2 text-sm" role="alert">{createError}</p> : null}
      </Card>
      <Card title="Projelerim">
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <Input onChange={(event) => filters.setProjectSearch(event.target.value)} aria-label="Proje ara" placeholder="Proje ara" value={filters.projectSearch} />
          <Select aria-label="Duruma göre filtrele" onChange={(event) => filters.setProjectStatus(event.target.value)} value={filters.projectStatus}>
            <option value="all">Tüm durumlar</option>
            <option value="ready">Hazır</option>
            <option value="failed">Başarısız</option>
            <option value="queued">Sırada</option>
            <option value="processing">İşleniyor</option>
          </Select>
          <Select aria-label="Proje sıralaması" onChange={(event) => filters.setSortMode(event.target.value as "updated_desc" | "updated_asc" | "name_asc")} value={filters.sortMode}>
            <option value="updated_desc">Önce en yeni</option>
            <option value="updated_asc">Önce en eski</option>
            <option value="name_asc">Ada göre</option>
          </Select>
        </div>
        <ProjectTable projects={projects} />
      </Card>
    </div>
  );
}
