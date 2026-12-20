import { pageMetadata } from "@/lib/pageMetadata";
export default function Layout({children}: {children: React.ReactNode}) { return children; }

export const metadata = pageMetadata("Dosya yönetimi", "Platformdaki dosyaları denetleyin.");
