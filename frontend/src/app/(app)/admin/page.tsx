import { redirect } from "next/navigation";
import { requireWorkspaceSession } from "@/lib/server/auth";
import { canOpenOwnerAdministration } from "@/lib/admin/owner-access";
import { pageMetadata } from "@/lib/pageMetadata";
import { AdminOverviewScreen } from "@/components/admin/AdminOverviewScreen";

export default async function AdminPage() {
  const session = await requireWorkspaceSession("/admin");
  if (canOpenOwnerAdministration(session, process.env.STELLCODEX_PLATFORM_OWNER_EMAIL)) redirect("/dashboard");
  return <AdminOverviewScreen />;
}

export const metadata = pageMetadata("Yönetim", "Platform yönetim araçlarına erişin.");
