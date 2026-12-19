"use client";

import * as React from "react";

import { getProject } from "@/lib/api/projects";
import { usePolling } from "@/lib/hooks/usePolling";
import { mapProjectRecord } from "@/lib/mappers/projectMappers";

export function useProjectDetail(projectId: string) {
  const [project, setProject] = React.useState<ReturnType<typeof mapProjectRecord> | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const request = React.useRef<AbortController | null>(null);

  const refresh = React.useCallback(async ({ background = false } = {}) => {
    if (background && request.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!background) setLoading(true);
    try {
      const response = await getProject(projectId, controller.signal);
      if (!controller.signal.aborted) {
        setProject(mapProjectRecord(response));
        setError(null);
      }
    } catch (caughtError) {
      if (!controller.signal.aborted && !background) {
        setError(caughtError instanceof Error ? caughtError.message : "The project could not be loaded.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!background) setLoading(false);
      }
    }
  }, [projectId]);

  React.useEffect(() => {
    void refresh();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);

  const workflowSummary = React.useMemo(() => {
    if (!project) return null;
    return {
      readyCount: project.files.filter((file) => file.status === "ready").length,
      processingCount: project.files.filter((file) => ["pending", "queued", "processing", "running"].includes(file.status)).length,
      failedCount: project.files.filter((file) => file.status === "failed").length,
    };
  }, [project]);

  usePolling({
    enabled: Boolean(workflowSummary?.processingCount),
    intervalMs: 5000,
    callback: () => refresh({ background: true }),
  });

  return { project, workflowSummary, loading, error, refresh };
}
