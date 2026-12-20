import { pageMetadata } from "@/lib/pageMetadata";
import { CadSample } from "@/components/sample/CadSample";


export default function CadSamplePage() {
  return <CadSample />;
}

export const metadata = pageMetadata("Örnek CAD parçası", "Delikli plakayı döndürün ve kesitini inceleyin.", true);
