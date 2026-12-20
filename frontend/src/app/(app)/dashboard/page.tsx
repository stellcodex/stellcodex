import { pageMetadata } from "@/lib/pageMetadata";
import { DashboardWorkspace } from "@/components/product/DashboardWorkspace";

export default function DashboardPage() {
  return <DashboardWorkspace />;
}

export const metadata = pageMetadata("Çalışma alanı", "Kişisel çalışma alanınızı açın.");
