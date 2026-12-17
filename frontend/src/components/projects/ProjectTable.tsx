import Link from "next/link";
import { EmptyState } from "@/components/primitives/EmptyState";
import type { ProjectRecord } from "@/lib/contracts/ui";
import { formatDate } from "@/lib/utils";

export interface ProjectTableProps {
  projects: ProjectRecord[];
}

export function ProjectTable({ projects }: ProjectTableProps) {
  if (projects.length === 0) {
    return <EmptyState description="Arama ölçütlerini değiştir veya yeni bir proje klasörü oluştur." title="Gösterilecek proje klasörü yok" />;
  }

  return (
    <ul aria-label="Proje klasörleri" className="grid min-w-0 gap-2">
      {projects.map((project) => (
        <li className="min-w-0" key={project.projectId}>
          <Link className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--border-muted)] px-3 py-2 hover:bg-[var(--background-subtle)] focus-visible:outline focus-visible:outline-2" href={`/projects/${encodeURIComponent(project.projectId)}`}>
            <svg aria-hidden="true" className="h-6 w-6 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6"><path strokeLinejoin="round" d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="break-words text-sm font-medium">{project.name}</span>
              <span className="text-xs text-[var(--foreground-muted)]">{project.fileCount} dosya{project.updatedAt ? ` · ${formatDate(project.updatedAt)}` : ""}</span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-[var(--foreground-muted)]">›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
