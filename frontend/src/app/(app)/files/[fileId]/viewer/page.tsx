import { ViewerWorkspace } from "@/components/product/ViewerWorkspace";

export default async function ViewerPage({ params, searchParams }: {
  params: Promise<{ fileId: string }>;
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  const [{ fileId }, { project }] = await Promise.all([params, searchParams]);
  const returnProjectId = typeof project === "string" && project !== "." && project !== ".." ? project : undefined;
  return <ViewerWorkspace fileId={fileId} returnProjectId={returnProjectId} />;
}
