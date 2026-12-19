"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { listFiles } from "@/lib/api/files";
import { useProjects } from "@/lib/hooks/useProjects";
import { useUpload } from "@/lib/hooks/useUpload";
import { mapFileRecord } from "@/lib/mappers/fileMappers";

import { RecentFilesTable } from "./RecentFilesTable";
import { RecentProjectsTable } from "./RecentProjectsTable";
import { UploadDropzone } from "./UploadDropzone";

export function DashboardScreen() {
  const router = useRouter();
  const uploadInFlight = React.useRef(false);
  const [uploadBusy, setUploadBusy] = React.useState(false);
  const [target, setTarget] = React.useState("");
  const { projects, allProjects, loading: projectsLoading, error: projectsError, refresh: refreshProjects } = useProjects();
  const { items, upload, retryProcessing, error: uploadError } = useUpload();
  const [files, setFiles] = React.useState<ReturnType<typeof mapFileRecord>[]>([]);
  const [filesLoading, setFilesLoading] = React.useState(true);
  const [filesError, setFilesError] = React.useState<string | null>(null);

  const refreshFiles = React.useCallback(async () => {
    setFilesLoading(true);
    setFilesError(null);
    try {
      const rows = await listFiles();
      setFiles(rows.map(mapFileRecord));
    } catch (caughtError) {
      setFilesError(caughtError instanceof Error ? caughtError.message : "Recent files could not be loaded.");
    } finally {
      setFilesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshFiles();
  }, [refreshFiles]);

  const fileStatusCounts = {
    ready: files.filter((file) => ["ready", "succeeded"].includes(file.status.toLowerCase())).length,
    processing: files.filter((file) => ["queued", "processing", "running"].includes(file.status.toLowerCase())).length,
    failed: files.filter((file) => file.status.toLowerCase() === "failed").length,
  };
  const filesUnavailable = filesLoading || Boolean(filesError);
  const summaryItems = [
    { label: "Projects", value: projectsLoading || projectsError ? "—" : projects.length },
    { label: "Files", value: filesUnavailable ? "—" : files.length },
    { label: "Ready", value: filesUnavailable ? "—" : fileStatusCounts.ready },
    { label: "Processing", value: filesUnavailable ? "—" : fileStatusCounts.processing },
    { label: "Failed", value: filesUnavailable ? "—" : fileStatusCounts.failed },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        subtitle="Upload a drawing or return to your recent files."
        title="Workspace"
      />
      <section id="model-upload" aria-label="Model upload">
        <label className="mb-3 grid min-w-0 gap-1 text-sm">Destination project
          <select className="min-h-11 min-w-0 max-w-full rounded border px-2" value={target} disabled={uploadBusy || projectsLoading} onChange={(event) => setTarget(event.target.value)}>
            <option value="">Default folder</option>
            {allProjects.filter((item) => item.projectId !== "default").map((item) =>
              <option key={item.projectId} value={item.projectId}>{item.name}</option>)}
          </select>
        </label>
        <UploadDropzone
          busy={uploadBusy}
          onUpload={async (file) => {
            if (uploadInFlight.current) return;
            uploadInFlight.current = true;
            setUploadBusy(true);
            try {
              const fileId = await upload(file, target || undefined);
              const query = target ? `?project=${encodeURIComponent(target)}` : "";
              if (fileId) router.push(`/files/${encodeURIComponent(fileId)}/viewer${query}`);
            } finally {
              uploadInFlight.current = false;
              setUploadBusy(false);
            }
          }}
          onRetryProcessing={retryProcessing}
          uploads={items}
        />
      </section>
      {uploadError ? (
        <Card title="Upload error">
          <div className="text-sm text-[var(--foreground-muted)]">{uploadError}</div>
        </Card>
      ) : null}
      <Card title="File status">
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {summaryItems.map((item) => (
            <div key={item.label} className="rounded-[12px] border border-[#eeeeee] px-4 py-3">
              <dt className="text-[var(--foreground-soft)]">{item.label}</dt>
              <dd className="mt-2 font-medium text-[var(--foreground-strong)]">{item.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title="Recent files" actions={<Link href="/files" className="text-sm font-medium underline">All files</Link>}>
        {filesError ? (
          <RouteErrorState actionLabel="Retry" description={filesError} onAction={() => void refreshFiles()} title="Files unavailable" />
        ) : filesLoading ? <RouteLoadingState title="Loading files" /> : (
          <RecentFilesTable files={files.slice(0, 8)} />
        )}
      </Card>
      <Card title="Recent projects" actions={<Link href="/projects" className="text-sm font-medium underline">All projects</Link>}>
        {projectsError ? (
          <RouteErrorState actionLabel="Retry" description={projectsError} onAction={() => void refreshProjects()} title="Projects unavailable" />
        ) : projectsLoading ? <RouteLoadingState title="Loading projects" /> : (
          <RecentProjectsTable projects={projects.slice(0, 6)} />
        )}
      </Card>
    </div>
  );
}
