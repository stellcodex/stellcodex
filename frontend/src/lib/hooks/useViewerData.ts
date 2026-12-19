"use client";

import * as React from "react";

import { getFile, getFileManifest, getFileStatus } from "@/lib/api/files";
import { mapViewerModel, viewerAssetsReady } from "@/lib/mappers/fileMappers";

export function useViewerData(fileId: string) {
  const [viewer, setViewer] = React.useState<ReturnType<typeof mapViewerModel> | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const generation = React.useRef(0);
  const pending = React.useRef<string | null>(null);
  const refresh = React.useCallback(async () => {
    if (pending.current === fileId) return;
    pending.current = fileId;
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const [file, status] = await Promise.all([getFile(fileId), getFileStatus(fileId)]);
      if (current !== generation.current) return;
      // Pending conversions have no manifest yet. A failed request for a ready
      // model must reach the retry UI, not masquerade as missing metadata.
      const manifest = file.kind === "3d" && viewerAssetsReady(file.status, status.state)
        ? await getFileManifest(fileId) : null;
      if (current !== generation.current) return;
      setViewer(mapViewerModel({ file, status, manifest }));
    } catch (caughtError) {
      if (current !== generation.current) return;
      setError(caughtError instanceof Error ? caughtError.message : "Viewer data could not be loaded.");
    } finally {
      if (current === generation.current) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, [fileId]);

  React.useEffect(() => {
    setViewer(null);
    void refresh();
    return () => { generation.current++; pending.current = null; };
  }, [refresh]);

  return { viewer, loading, error, refresh };
}
