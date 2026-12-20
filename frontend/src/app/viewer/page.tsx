import { pageMetadata } from "@/lib/pageMetadata";
import { ViewerWorkspace } from "@/components/product/ViewerWorkspace";
import { ViewerEntry } from "@/components/viewer/ViewerEntry";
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
        <ViewerWorkspace fileId={fileId} />
      ) : (
        <ViewerEntry />
      )}
    </AppShell>
  );
}

export const metadata = pageMetadata("CAD görüntüleyici", "Bir model seçin veya yeni dosya yükleyin.");
