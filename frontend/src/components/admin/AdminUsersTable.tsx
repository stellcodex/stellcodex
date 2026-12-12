import { Button } from "@/components/primitives/Button";
import { EmptyState } from "@/components/primitives/EmptyState";
import type { AdminUserRecord } from "@/lib/contracts/ui";
import { formatDateTime } from "@/lib/utils";

export interface AdminUsersTableProps {
  items: AdminUserRecord[];
  busy?: boolean;
  onSelectMember?: (member: AdminUserRecord) => void;
}

export function AdminUsersTable({ items, busy, onSelectMember }: AdminUsersTableProps) {
  if (items.length === 0) return <EmptyState description="No accounts match the current filters." title="No users" />;
  return (
    <ul aria-label="Workspace accounts" className="divide-y divide-slate-200">
      {items.map((item) => (
        <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3" key={item.id}>
          <div className="min-w-0 flex-1 basis-40">
            <div className="break-all text-sm font-medium text-slate-900">{item.email}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>{item.role === "admin" ? "Administrator" : "Member"}</span>
              <span className={item.suspended ? "font-medium text-amber-800" : "font-medium text-emerald-700"}>{item.suspended ? "Suspended" : "Active"}</span>
              <span className="hidden md:inline">{formatDateTime(item.createdAt)}</span>
            </div>
          </div>
          {item.role === "member" && onSelectMember ? (
            <Button className="min-h-11" disabled={busy} onClick={() => onSelectMember(item)} size="sm">{item.suspended ? "Restore access" : "Suspend access"}</Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
