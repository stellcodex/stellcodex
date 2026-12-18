import Link from "next/link";

import { RouteErrorState } from "@/components/states/RouteErrorState";
import { requireWorkspaceSession } from "@/lib/server/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireWorkspaceSession();

  if (session.role !== "admin") {
    return (
      <div className="max-w-3xl">
        <RouteErrorState
          description="Admin surfaces are restricted to authenticated admin users."
          title="Admin access denied"
        />
        <Link className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-3 text-sm" href="/dashboard">Back to workspace</Link>
      </div>
    );
  }

  return children;
}
