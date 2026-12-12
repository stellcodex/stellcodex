import Link from "next/link";

import { ViewerWorkspace } from "@/components/product/ViewerWorkspace";
import { AppShell } from "@/components/shell/AppShell";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { mapSessionUser } from "@/lib/mappers/authMappers";
import { requireWorkspaceSession } from "@/lib/server/auth";

type ViewerPageProps = {
  searchParams: Promise<{
    id?: string | string[];
  }>;
};

export default async function ViewerPage({ searchParams }: ViewerPageProps) {
  const session = await requireWorkspaceSession("/viewer");
  const user = mapSessionUser(session);
  const params = await searchParams;
  const rawId = params.id;
  const fileId = Array.isArray(rawId) ? (rawId[0] ?? "").trim() : (rawId ?? "").trim();

  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <RouteErrorState
          description="Workspace session data is unavailable. Sign in again if this state persists."
          title="Workspace unavailable"
        />
      </main>
    );
  }

  return (
    <AppShell session={user}>
      {fileId ? (
        <ViewerWorkspace key={fileId} fileId={fileId} />
      ) : (
        <section className="space-y-4 rounded-2xl border border-[#eee] p-5 sm:p-6" aria-labelledby="viewer-start-title">
          <h1 className="text-xl font-semibold" id="viewer-start-title">Open a 3D model</h1>
          <p className="text-sm text-[var(--foreground-muted)]">
            Choose a processed file or upload a new model to get started.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className="inline-flex min-h-11 items-center rounded-lg bg-black px-4 text-sm font-medium text-white" href="/files">
              Choose a file
            </Link>
            <Link className="inline-flex min-h-11 items-center rounded-lg border border-[#eee] px-4 text-sm font-medium" href="/dashboard#model-upload">
              Upload a model
            </Link>
          </div>
        </section>
      )}
    </AppShell>
  );
}
