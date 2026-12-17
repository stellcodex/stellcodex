"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/primitives/Button";
import { Panel } from "@/components/primitives/Panel";
import type { UploadQueueItem } from "@/lib/stores/uploadStore";

export interface UploadDropzoneProps {
  busy?: boolean;
  uploads: UploadQueueItem[];
  onUpload: (file: File) => Promise<void>;
  onRetryProcessing?: (item: UploadQueueItem) => Promise<void>;
}

export function UploadDropzone({ busy, onUpload, onRetryProcessing, uploads }: UploadDropzoneProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  async function handleFiles(list: FileList | null) {
    if (busy || !list?.[0]) return;
    try {
      await onUpload(list[0]);
    } catch {
      // The caller records the failure in the visible upload queue.
    }
  }

  return (
    <Panel
      description="Choose a CAD file to open it in the viewer."
      title="Upload a file"
    >
      <div
        className="rounded-xl border border-dashed border-blue-200 bg-blue-50/60 p-3 sm:p-5"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void handleFiles(event.dataTransfer.files);
        }}
      >
        <Button className="min-h-11 w-full sm:w-auto" onClick={() => inputRef.current?.click()} disabled={busy} variant="primary">
          {busy ? "Uploading…" : "Choose file"}
        </Button>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">STEP, STL, DXF and PDF. On desktop, you can also drop a file here.</p>
        <input
          className="hidden"
          onChange={(event) => {
            void handleFiles(event.target.files);
            event.currentTarget.value = "";
          }}
          ref={inputRef}
          aria-label="CAD file"
          type="file"
        />
      </div>

      {uploads.length > 0 ? (
        <div className="mt-4 space-y-3">
          {uploads.map((upload) => (
            <div key={upload.localId} className="rounded-[var(--radius-md)] border border-[var(--border-muted)] px-4 py-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium">{upload.fileName}</div>
                  <div aria-live="polite" className="text-xs text-[var(--foreground-muted)]">
                    {upload.status === "accepted" ? "Dosya alındı. Modelin durumu ayrıca gösterilir."
                      : upload.status === "retrying" ? "İşlem yeniden başlatılıyor…"
                      : upload.status === "verifying" ? "Dosya gönderildi. Sunucu yanıtı bekleniyor."
                      : upload.status === "failed" ? (upload.error || "Dosya yüklenemedi.")
                      : upload.status === "uploading" ? "Dosya gönderiliyor…"
                      : "Sırada"}
                  </div>
                </div>
                <div className="text-sm font-medium">{upload.progress}%</div>
              </div>
              {upload.fileId && (upload.status === "accepted" || upload.status === "failed") ? (
                <div className="mt-2 flex items-center gap-3 text-sm">
                  <Link className="underline" href={`/files/${encodeURIComponent(upload.fileId)}`}>Open file</Link>
                  {upload.status === "failed" && onRetryProcessing ? (
                    <Button onClick={() => void onRetryProcessing(upload)} variant="secondary">
                      Retry processing
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-2 h-2 rounded-full bg-[var(--background-muted)]">
                <div className="h-full rounded-full bg-[var(--accent-default)]" style={{ width: `${upload.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
