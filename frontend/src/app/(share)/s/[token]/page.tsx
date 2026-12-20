import { pageMetadata } from "@/lib/pageMetadata";
import { PublicShareScreen } from "@/components/shares/PublicShareScreen";

export default async function PublicSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicShareScreen token={token} />;
}

export const metadata = pageMetadata("Paylaşılan model", "Paylaşım bağlantısıyla modeli görüntüleyin.");
