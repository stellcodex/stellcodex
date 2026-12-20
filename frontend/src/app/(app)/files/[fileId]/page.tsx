import { pageMetadata } from "@/lib/pageMetadata";
import { FileWorkspace } from "@/components/product/FileWorkspace";

export default async function FileDetailPage({ params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return <FileWorkspace fileId={fileId} />;
}

export const metadata = pageMetadata("Dosya ayrıntıları", "Dosya bilgilerini ve durumunu inceleyin.");
