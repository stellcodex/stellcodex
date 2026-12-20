import { pageMetadata } from "@/lib/pageMetadata";
import { AdminOverviewScreen } from "@/components/admin/AdminOverviewScreen";

export default function AdminPage() {
  return <AdminOverviewScreen />;
}

export const metadata = pageMetadata("Yönetim", "Platform yönetim araçlarına erişin.");
