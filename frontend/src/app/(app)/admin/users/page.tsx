"use client";

import { useEffect, useRef, useState } from "react";

import { AdminUsersTable } from "@/components/admin/AdminUsersTable";
import { Button } from "@/components/primitives/Button";
import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { setAdminMemberAccess } from "@/lib/api/admin";
import type { AdminUserRecord } from "@/lib/contracts/ui";
import { useAdminUsers } from "@/lib/hooks/useAdminUsers";

export default function AdminUsersPage() {
  const { items, loading, error, refresh } = useAdminUsers();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [target, setTarget] = useState<AdminUserRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const confirmation = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!target || !confirmation.current) return;
    confirmation.current.focus({ preventScroll: true });
    confirmation.current.scrollIntoView({ block: "nearest" });
  }, [target]);

  async function confirmAccessChange() {
    if (!target || busy) return;
    setBusy(true);
    setFailure(null);
    setNotice(null);
    try {
      await setAdminMemberAccess(target.id, target.suspended);
      setNotice(target.suspended ? "Member access restored." : "Member access suspended.");
      setTarget(null);
      await refresh();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Account access could not be changed.");
    } finally {
      setBusy(false);
    }
  }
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
        {notice ? <p className="mb-3 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900" role="status">{notice}</p> : null}
        {target ? (
          <section ref={confirmation} tabIndex={-1} aria-label="Confirm access change" className="mb-3 scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] scroll-mt-16 rounded-lg border border-slate-200 p-3 md:scroll-mb-4">
            <h2 className="text-sm font-semibold">{target.suspended ? "Restore access?" : "Suspend access?"}</h2>
            <p className="my-2 break-all text-sm text-slate-700">{target.email}</p>
            {!target.suspended ? <p className="mb-2 text-sm text-slate-600">This member will lose access until you restore it.</p> : null}
            {failure ? <p className="mb-2 text-sm text-red-800" role="alert">{failure}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" disabled={busy} onClick={() => void confirmAccessChange()} variant="primary">{busy ? "Saving…" : "Confirm"}</Button>
              <Button className="min-h-11" disabled={busy} onClick={() => { setTarget(null); setFailure(null); }}>Cancel</Button>
            </div>
          </section>
        ) : null}
        <AdminUsersTable items={matching} busy={busy} onSelectMember={(member) => { setTarget(member); setNotice(null); setFailure(null); }} />
      </Card>
    </div>
  );
}
