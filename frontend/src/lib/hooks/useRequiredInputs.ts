"use client";

import * as React from "react";

import { getRequiredInputs, submitOrchestratorInput } from "@/lib/api/orchestrator";
import { mapRequiredInputRecords } from "@/lib/mappers/orchestratorMappers";

export function useRequiredInputs(sessionId: string | null) {
  const [snapshot, setSnapshot] = React.useState<{
    sessionId: string;
    fields: ReturnType<typeof mapRequiredInputRecords>;
  } | null>(null);
  const requestId = React.useRef(0);
  const snapshotSession = React.useRef<string | null>(null);
  const fields = sessionId && snapshot?.sessionId === sessionId ? snapshot.fields : [];
  const available = Boolean(sessionId && snapshot?.sessionId === sessionId);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(Boolean(sessionId));
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const request = ++requestId.current;
    if (!sessionId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getRequiredInputs(sessionId);
      if (requestId.current !== request) return;
      const mapped = mapRequiredInputRecords(response);
      const sameSession = snapshotSession.current === sessionId;
      snapshotSession.current = sessionId;
      setSnapshot({ sessionId, fields: mapped });
      setValues((current) =>
        mapped.reduce<Record<string, string>>((result, field) => {
          const submittedValue = response.submitted_inputs?.[field.key];
          result[field.key] = (sameSession ? current[field.key] : undefined) ?? (typeof submittedValue === "string" ? submittedValue : "");
          return result;
        }, {}),
      );
    } catch (caughtError) {
      if (requestId.current === request) {
        setSnapshot(null);
        setError(caughtError instanceof Error ? caughtError.message : "Required inputs could not be loaded.");
      }
    } finally {
      if (requestId.current === request) setLoading(false);
    }
  }, [sessionId]);

  React.useEffect(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);

  function setValue(key: string, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function validate() {
    return fields.filter((field) => field.required && !values[field.key]?.trim()).map((field) => field.label);
  }

  async function submit() {
    if (!sessionId || !available || loading) {
      setError("Required inputs are not available for this session.");
      return false;
    }
    const missing = validate();
    if (missing.length > 0) {
      setError(`Required inputs missing: ${missing.join(", ")}.`);
      return false;
    }
    setError(null);
    try {
      for (const field of fields) {
        await submitOrchestratorInput(sessionId, field.key, values[field.key] ?? "");
      }
      await refresh();
      return true;
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Required inputs could not be submitted.");
      return false;
    }
  }

  return { fields, values, loading, available, error, setValue, validate, submit, refresh };
}
