import { pageMetadata } from "@/lib/pageMetadata";
import { ProjectsWorkspace } from "@/components/product/ProjectsWorkspace";

export default function ProjectsPage() {
  return <ProjectsWorkspace />;
}

export const metadata = pageMetadata("Projelerim", "Proje klasörlerinize erişin.");
