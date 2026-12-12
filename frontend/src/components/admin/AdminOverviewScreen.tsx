"use client";

import Link from "next/link";

import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { useAdminHealth } from "@/lib/hooks/useAdminHealth";

import { AdminHealthPanel } from "./AdminHealthPanel";

export function AdminOverviewScreen() {
  const { items, loading, error, refresh } = useAdminHealth();


  return (
    <div className="space-y-6">
      <PageHeader subtitle="Check service health and open the tools needed to investigate or manage the platform." title="Operations" />
      {error ? (
        <Card title="Service health">
          <RouteErrorState actionLabel="Retry" description={error} onAction={() => void refresh()} title="Service health unavailable" />
        </Card>
      ) : loading ? <Card><RouteLoadingState title="Checking services" /></Card> : <AdminHealthPanel items={items} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {([
          ["/admin/users", "Users", "Find accounts and review roles and account status."],
          ["/admin/queues", "Conversion queues", "See what is waiting or processing."],
          ["/admin/queues/failed", "Failed conversions", "Find file processing failures."],
          ["/admin/health", "System health", "Inspect the status of connected services."],
          ["/admin/audit", "Audit trail", "Review recorded administrative events."],
          ["/admin/files", "Files", "Review file status and visibility."],
        ] as const).map(([href, name, description]) => (
          <Link
            className="block rounded-xl border border-[var(--border-muted)] bg-[var(--background-surface)] p-5 hover:bg-[var(--background-subtle)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            href={href}
            key={href}
          >
            <h2 className="font-semibold text-[var(--foreground-strong)]">{name}</h2>
            <p className="mt-2 text-sm text-[var(--foreground-muted)]">{description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
