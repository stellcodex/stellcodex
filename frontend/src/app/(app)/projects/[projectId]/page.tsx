import { pageMetadata } from "@/lib/pageMetadata";
import { ProjectWorkspace } from "@/components/product/ProjectWorkspace";

export default async function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <ProjectWorkspace projectId={projectId} />;
}

export const metadata = pageMetadata("Proje ayrıntıları", "Projedeki klasör ve dosyaları inceleyin.");
