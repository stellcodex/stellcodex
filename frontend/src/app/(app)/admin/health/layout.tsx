import { pageMetadata } from "@/lib/pageMetadata";
export default function Layout({children}: {children: React.ReactNode}) { return children; }

export const metadata = pageMetadata("Sistem durumu", "Servislerin durumunu denetleyin.");
