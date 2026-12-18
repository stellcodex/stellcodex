"use client";

import Link from "next/link";

import { Button } from "@/components/primitives/Button";
import type { FileRecord } from "@/lib/contracts/ui";
import { FileStatusBadge } from "../files/FileStatusBadge";

export interface ViewerToolbarProps {
  file: FileRecord;
  returnProjectId?: string;
  onOpenShare: () => void;
  onToggleFullscreen: () => void;
}

export function ViewerToolbar({ file, returnProjectId, onOpenShare, onToggleFullscreen }: ViewerToolbarProps) {
  const filePath = `/files/${encodeURIComponent(file.fileId)}`;
  return (
    <div className="viewer-file-toolbar flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
      <div className="viewer-file-heading min-w-0 space-y-1">
        <h2 className="truncate text-sm font-semibold text-slate-900 sm:text-base" title={file.originalName}>{file.originalName}</h2>
        <FileStatusBadge status={file.status} />
      </div>
      <details className="relative shrink-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-slate-200 px-2 text-sm font-medium">More</summary>
        <div className="absolute right-0 z-30 mt-1 grid min-w-32 rounded-lg border border-slate-200 bg-white p-1 shadow-md">
          {returnProjectId ? <Link className="rounded-md px-2 py-2.5 text-sm hover:bg-slate-50" href={`/projects/${encodeURIComponent(returnProjectId)}`}>Proje klasörüne dön</Link> : null}
          <Link className="rounded-md px-2 py-2.5 text-sm hover:bg-slate-50" href={filePath}>File details</Link>
          <Link className="rounded-md px-2 py-2.5 text-sm hover:bg-slate-50" href={`${filePath}/versions`}>Versions</Link>
          <Button className="justify-start border-0 px-2" onClick={onOpenShare} size="sm" variant="ghost">Share</Button>
          <Button className="justify-start border-0 px-2" onClick={onToggleFullscreen} size="sm" variant="ghost">Fullscreen</Button>
        </div>
      </details>
    </div>
  );
}
