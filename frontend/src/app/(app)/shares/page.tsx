import { pageMetadata } from "@/lib/pageMetadata";
import { SharesScreen } from "@/components/shares/SharesScreen";

export default function SharesPage() {
  return <SharesScreen />;
}

export const metadata = pageMetadata("Paylaşımlar", "Dosya bağlantılarınızı yönetin.");
