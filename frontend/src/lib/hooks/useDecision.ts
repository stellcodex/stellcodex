"use client";

import * as React from "react";

import { getDecision } from "@/lib/api/orchestrator";
import type { DecisionRecord } from "@/lib/contracts/ui";
import { mapDecisionRecord } from "@/lib/mappers/orchestratorMappers";

type DecisionResult =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; decision: DecisionRecord }
  | { key: string; status: "unavailable"; error: string };

export function useDecision({ fileId, sessionId }: { fileId?: string; sessionId?: string }) {
  const key = JSON.stringify([fileId, sessionId]);
  const [result, setResult] = React.useState<DecisionResult | null>(null);
  const inFlight = React.useRef<AbortController | null>(null);

  const refresh = React.useCallback(async () => {
    if (!fileId && !sessionId) return;
    inFlight.current?.abort();
    const request = new AbortController();
    inFlight.current = request;
    // An unavailable decision should not keep the CAD workspace in limbo.
    const timeout = setTimeout(() => request.abort(), 4000);
    setResult({ key, status: "loading" });
    try {
      const response = await getDecision({ fileId, sessionId }, request.signal);
      if (inFlight.current !== request) return;
      if (request.signal.aborted || typeof response?.approval_required !== "boolean") {
        throw new Error("Current approval status was not returned.");
      }
      setResult({ key, status: "ready", decision: mapDecisionRecord(response) });
    } catch {
      if (inFlight.current === request) {
        setResult({ key, status: "unavailable", error: "Decision unavailable. Current approval cannot be verified." });
      }
    } finally {
      clearTimeout(timeout);
      if (inFlight.current === request) inFlight.current = null;
    }
  }, [fileId, sessionId, key]);

  React.useEffect(() => {
    void refresh();
    return () => {
      const request = inFlight.current;
      inFlight.current = null;
      request?.abort();
    };
  }, [refresh]);

  // Never show a previous file's decision, or treat an old decision as current
  // during a refresh or after an outage.
  const current = result?.key === key ? result : null;
  return {
    decision: current?.status === "ready" ? current.decision : null,
    loading: Boolean(fileId || sessionId) && (!current || current.status === "loading"),
    error: current?.status === "unavailable" ? current.error : null,
    refresh,
  };
}
