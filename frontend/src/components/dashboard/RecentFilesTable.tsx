import Link from "next/link";

import { EmptyState } from "@/components/primitives/EmptyState";
import type { FileRecord } from "@/lib/contracts/ui";
import { formatBytes, formatDateTime } from "@/lib/utils";

import { FileStatusBadge } from "../files/FileStatusBadge";

export interface RecentFilesTableProps {
  files: FileRecord[];
}

export function RecentFilesTable({ files }: RecentFilesTableProps) {
  if (files.length === 0) {
    return <EmptyState description="Uploads and worker outputs will appear here once a file is accepted." title="No recent files" />;
  }

  return (
    <ul aria-label="Recent files" className="divide-y divide-slate-200">
      {files.map((file) => {
        const path = `/files/${encodeURIComponent(file.fileId)}`;
        const ready3D = file.kind === "3d" && ["ready", "succeeded"].includes(file.status.toLowerCase());
        return (
          <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5" key={file.fileId}>
            <div className="min-w-0 flex-1 basis-28">
              <Link className="block truncate text-sm font-medium text-slate-900 hover:underline" href={path} title={file.originalName}>{file.originalName}</Link>
              <p className="mt-0.5 text-xs text-slate-600">{formatBytes(file.sizeBytes)} <span className="hidden sm:inline">· {formatDateTime(file.createdAt)}</span></p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <FileStatusBadge status={file.status} />
              {ready3D ? <Link className="inline-flex min-h-11 items-center rounded-lg bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-100" href={`${path}/viewer`}>View in 3D</Link> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
