import { pageMetadata } from "@/lib/pageMetadata";
import { PublicShareScreen } from "@/components/shares/PublicShareScreen";

export default async function PublicShareAliasPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicShareScreen token={token} />;
}

export const metadata = pageMetadata("Dosya paylaşımı", "Size gönderilen dosyayı açın.");
