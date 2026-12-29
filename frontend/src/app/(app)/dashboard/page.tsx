import { StellaHelp } from "@/components/admin/StellaChannels";
import { pageMetadata } from "@/lib/pageMetadata";
import { requireWorkspaceSession } from "@/lib/server/auth";
import { canOpenOwnerAdministration } from "@/lib/admin/owner-access";
import { OwnerControlPanel } from "@/components/admin/OwnerControlPanel";
import { DashboardWorkspace } from "@/components/product/DashboardWorkspace";

export default async function DashboardPage() {
  const session = await requireWorkspaceSession("/dashboard");
  if (canOpenOwnerAdministration(session, process.env.STELLCODEX_PLATFORM_OWNER_EMAIL)) {
    return <OwnerControlPanel ownerId={session.user!.id} ownerLabel={session.user!.full_name || session.user!.email} />;
  }
  return <><StellaHelp /><DashboardWorkspace /></>;
}

export const metadata = pageMetadata("Çalışma alanı", "Kişisel çalışma alanınızı açın.");
