"use client";

import * as React from "react";

import { UploadProcessingError, retryUploadProcessing, uploadFile } from "@/lib/api/files";
import { type UploadQueueItem, useUploadStore } from "@/lib/stores/uploadStore";

export function useUpload() {
  const { clearItem, items, upsertItem } = useUploadStore();
  const [activeFileId, setActiveFileId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const retryingIds = React.useRef(new Set<string>());

  const upload = React.useCallback(async (file: File, projectId?: string) => {
    const localId = `${file.name}-${Date.now()}`;
    setError(null);
    setActiveFileId(null);
    let lastProgress = 0;
    upsertItem({
      localId,
      fileName: file.name,
      progress: 0,
      status: "queued",
    });
    try {
      const result = await uploadFile(file, {
        projectId,
        onProgress: ({ progress, transferred, fileId }) => {
          if (fileId) return; // The confirmed response below is the only acceptance gate.
          lastProgress = Math.max(lastProgress, Math.min(99, progress));
          upsertItem({
            localId,
            fileName: file.name,
            progress: lastProgress,
            status: transferred ? "verifying" : "uploading",
          });
        },
      });
      upsertItem({ localId, fileName: file.name, progress: 100, status: "accepted", fileId: result.file_id });
      setActiveFileId(result.file_id);
      return result.file_id;
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : "Upload failed.";
      setError(message);
      upsertItem({
        localId,
        fileName: file.name,
        progress: lastProgress,
        status: "failed",
        fileId: caughtError instanceof UploadProcessingError ? caughtError.fileId : undefined,
        error: message,
      });
      throw caughtError;
    }
  }, [upsertItem]);

  const retryProcessing = React.useCallback(async (item: UploadQueueItem) => {
    if (!item.fileId || retryingIds.current.has(item.fileId)) return;
    retryingIds.current.add(item.fileId);
    setError(null);
    upsertItem({ ...item, status: "retrying", error: undefined });
    try {
      await retryUploadProcessing(item.fileId);
      upsertItem({ ...item, progress: 100, status: "accepted", error: undefined });
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : "Processing could not start.";
      upsertItem({ ...item, status: "failed", error: message });
    } finally {
      retryingIds.current.delete(item.fileId);
    }
  }, [upsertItem]);

  return {
    items,
    upload,
    retryProcessing,
    activeFileId,
    error,
    clearUpload: clearItem,
  };
}
