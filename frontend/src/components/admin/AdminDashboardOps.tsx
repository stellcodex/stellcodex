"use client";

import * as React from "react";
import { Card } from "@/components/primitives/Card";
import { EmptyState } from "@/components/primitives/EmptyState";
import { getAdminQueues, getAdminFailedJobs } from "@/lib/api/admin";
import { mapAdminQueue, mapAdminFailedJob } from "@/lib/mappers/adminMappers";
import { AdminQueuesTable } from "./AdminQueuesTable";
import { AdminFailedJobsTable } from "./AdminFailedJobsTable";

// AppShell mounts this only for an authenticated admin on /dashboard.
// Member DashboardScreen has no administrative API dependency.
export function AdminDashboardOps() {
  const [queues, setQueues] = React.useState<ReturnType<typeof mapAdminQueue>[]>([]);
  const [failedJobs, setFailedJobs] = React.useState<ReturnType<typeof mapAdminFailedJob>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reload, setReload] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([getAdminQueues(), getAdminFailedJobs()]).then(([q, f]) => {
      if (!active) return;
      setQueues(q.map(mapAdminQueue));
      setFailedJobs(f.map(mapAdminFailedJob));
    }).catch((cause: unknown) => {
      if (!active) return;
      setQueues([]);
      setFailedJobs([]);
      setError(cause instanceof Error ? cause.message : "Recent job data could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  const totals = [
    ["Queued jobs", queues.reduce((n, row) => n + row.queuedCount, 0)],
    ["Started jobs", queues.reduce((n, row) => n + row.startedCount, 0)],
    ["Failed jobs", queues.reduce((n, row) => n + row.failedCount, 0)],
  ] as const;

  return (
    <section className="mt-6 space-y-6" aria-label="Administrative operations">
      <Card title="Queue summary" actions={<button type="button" className="text-sm underline" disabled={loading} onClick={() => setReload((n) => n + 1)}>Refresh</button>}>
        <dl className="grid gap-4 text-sm md:grid-cols-3">
          {totals.map(([label, count]) => <div key={label} className="rounded-lg border border-slate-200 p-3">
            <dt>{label}</dt><dd className="mt-2 font-medium">{loading ? "—" : error ? "Unavailable" : count}</dd>
          </div>)}
        </dl>
      </Card>
      <Card title="Recent jobs">
        {loading ? <EmptyState title="Loading jobs" description="Recent job data is loading." />
          : error ? <EmptyState title="Recent jobs unavailable" description={error} />
          : <AdminFailedJobsTable items={failedJobs.slice(0, 8)} />}
      </Card>
      <Card title="Queues">
        {loading ? <EmptyState title="Loading queues" description="Queue data is loading." />
          : error ? <EmptyState title="Queue data unavailable" description={error} />
          : <AdminQueuesTable queues={queues} />}
      </Card>
    </section>
  );
}
