import type { Metadata } from "next";
import { CadSample } from "@/components/sample/CadSample";

export const metadata: Metadata = { title: "Örnek CAD parçası | StellCodex" };

export default function CadSamplePage() {
  return <CadSample />;
}
