"use client";

import * as React from "react";
import Link from "next/link";

import { RecentFilesTable } from "@/components/dashboard/RecentFilesTable";
import { Card } from "@/components/primitives/Card";
import { PageHeader } from "@/components/shell/PageHeader";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { listFiles } from "@/lib/api/files";
import { mapFileRecord } from "@/lib/mappers/fileMappers";

export default function FilesPage() {
  const [files, setFiles] = React.useState<ReturnType<typeof mapFileRecord>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFiles((await listFiles()).map(mapFileRecord));
    } catch {
      setError("Your files could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div className="space-y-4">
      <PageHeader title="Your files" subtitle="Open a file to see its details, or view a processed model in 3D." />
      <Link className="inline-flex min-h-11 items-center rounded-lg bg-black px-4 text-sm font-medium text-white" href="/dashboard#model-upload">
        Upload a model
      </Link>
      <Card title="Files you can access">
        {loading ? <RouteLoadingState title="Loading files" /> : error ? (
          <RouteErrorState title="Files unavailable" description={error} actionLabel="Retry" onAction={() => void refresh()} />
        ) : (
          <RecentFilesTable files={files} />
        )}
      </Card>
    </div>
  );
}
