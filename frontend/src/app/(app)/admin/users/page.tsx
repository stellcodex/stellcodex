"use client";

import { useState } from "react";

import { AdminUsersTable } from "@/components/admin/AdminUsersTable";
import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { useAdminUsers } from "@/lib/hooks/useAdminUsers";

export default function AdminUsersPage() {
  const { items, loading, error, refresh } = useAdminUsers();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  if (loading) return <RouteLoadingState title="Loading users" />;
  if (error) return <RouteErrorState actionLabel="Retry" description={error} onAction={() => void refresh()} title="Users unavailable" />;
  const matching = items.filter((item) =>
    (item.email.toLowerCase().includes(query.trim().toLowerCase()) || item.role.toLowerCase().includes(query.trim().toLowerCase())) &&
    (status === "all" || item.suspended === (status === "suspended")),
  );
  return (
    <div className="space-y-6">
      <PageHeader subtitle="Search the latest accounts by email or role and review their access status." title="Users" />
      <Card title="Accounts">
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem]">
          <label className="grid gap-1 text-sm font-medium">
            Search email or role
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="rounded-lg border border-[var(--border-muted)] bg-[var(--background-surface)] px-3 py-2" type="search" />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Account status
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-lg border border-[var(--border-muted)] bg-[var(--background-surface)] px-3 py-2">
              <option value="all">All accounts</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
        </div>
        <p className="mb-3 text-sm text-[var(--foreground-muted)]" role="status">{matching.length} of {items.length} loaded accounts</p>
        <AdminUsersTable items={matching} />
      </Card>
    </div>
  );
}
