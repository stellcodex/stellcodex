"use client";

import Link from "next/link";

import { Button } from "@/components/primitives/Button";
import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { useAdminHealth } from "@/lib/hooks/useAdminHealth";
import { AdminHealthPanel } from "./AdminHealthPanel";

const adminGroups = [
  { title: "People and access", tools: [
    { href: "/admin/users", label: "Manage users", description: "Search accounts and review roles and active status." },
    { href: "/admin/audit", label: "View audit trail", description: "See recorded administrative changes." },
  ] },
  { title: "CAD operations", tools: [
    { href: "/admin/queues", label: "Open conversion queue", description: "See what is waiting or processing." },
    { href: "/admin/queues/failed", label: "Review failed jobs", description: "Find files that need attention." },
    { href: "/admin/files", label: "Review files", description: "Check file status and visibility." },
  ] },
  { title: "Platform status", tools: [
    { href: "/admin/health", label: "Inspect system health", description: "Check the API, storage and worker connections." },
  ] },
] as const;

export function AdminOverviewScreen() {
  const { items, loading, error, refresh } = useAdminHealth();
  return (
    <div className="space-y-5">
      <PageHeader subtitle="Manage access, CAD jobs and service health." title="Administration" />
      <div className="grid gap-3 lg:grid-cols-3">
        {adminGroups.map((group) => (
          <section aria-label={group.title} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3" key={group.title}>
            <h2 className="mb-2 text-base font-semibold text-slate-900">{group.title}</h2>
            <ul className="space-y-2">
              {group.tools.map((tool) => (
                <li key={tool.href}>
                  <Link className="block min-h-11 rounded-lg border border-slate-200 px-3 py-2 hover:border-blue-200 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2" href={tool.href}>
                    <span className="block text-sm font-semibold text-slate-900">{tool.label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">{tool.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <Card title="Service status" actions={<Button disabled={loading} onClick={() => void refresh()} size="sm" variant="secondary">Refresh status</Button>}>
        {error ? (
          <RouteErrorState description={error} title="Service health unavailable" />
        ) : loading ? <RouteLoadingState title="Checking services" /> : <AdminHealthPanel items={items} />}
      </Card>
    </div>
  );
}
