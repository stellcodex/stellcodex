"use client";

import * as React from "react";

import { Button } from "@/components/primitives/Button";
import { Panel } from "@/components/primitives/Panel";
import type { UploadQueueItem } from "@/lib/stores/uploadStore";

export interface UploadDropzoneProps {
  busy?: boolean;
  disabled?: boolean;
  uploads: UploadQueueItem[];
  onUpload: (file: File) => Promise<void>;
}

export function UploadDropzone({ busy, disabled, onUpload, uploads }: UploadDropzoneProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  async function handleFiles(list: FileList | null) {
    if (disabled || busy || !list?.[0]) return;
    try {
      await onUpload(list[0]);
    } catch {
      // The caller records the failure in the visible upload queue.
    }
  }

  return (
    <Panel
      description="Dosyanız seçtiğiniz projeye kaydedilir."
      title="Upload intake"
    >
      <div
        className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--background-subtle)] px-6 py-10 text-center"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void handleFiles(event.dataTransfer.files);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        aria-disabled={disabled || busy}
        tabIndex={disabled || busy ? -1 : 0}
      >
        <div className="text-lg font-semibold text-[var(--foreground-strong)]">
          {disabled ? "Önce hedef projeyi seçin" : busy ? "Dosya işleniyor…" : "CAD dosyasını buraya bırakın veya seçin"}
        </div>
        <p className="mx-auto mt-2 max-w-xl text-sm text-[var(--foreground-muted)]">
          STEP / STP (128 MiB, sıkıştırıldığında en fazla 20 MiB) ve ikili STL (1 MiB).
        </p>
        <Button disabled={disabled || busy} className="mt-5" variant="primary">
          Dosya seç
        </Button>
        <input
          disabled={disabled || busy}
          className="hidden"
          onChange={(event) => {
            void handleFiles(event.target.files);
            event.currentTarget.value = "";
          }}
          ref={inputRef}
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
                    {upload.status === "success" ? "Dosya alındı. Modelin durumu ayrıca gösterilir."
                      : upload.status === "verifying" ? "Dosya gönderildi. Sunucu yanıtı bekleniyor."
                      : upload.status === "failed" ? (upload.error || "Dosya yüklenemedi.")
                      : upload.status === "uploading" ? "Dosya gönderiliyor…"
                      : /\.ste?p$/i.test(upload.fileName) ? "STEP modeli hazırlanıyor. Büyük modeller birkaç dakika sürebilir…" : "Sırada"}
                  </div>
                </div>
                <div className="text-sm font-medium">{upload.status === "failed" ? "Başarısız" : upload.status === "verifying" ? "İşleniyor" : upload.status === "queued" ? "" : `${upload.progress}%`}</div>
              </div>
              {upload.status === "uploading" && <div className="mt-2 h-2 rounded-full bg-[var(--background-muted)]">
                <div className="h-full rounded-full bg-[var(--accent-default)]" style={{ width: `${upload.progress}%` }} />
              </div>}
            </div>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
