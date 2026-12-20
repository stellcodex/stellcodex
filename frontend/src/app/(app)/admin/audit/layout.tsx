import { pageMetadata } from "@/lib/pageMetadata";

export const metadata = pageMetadata(
  "Denetim kayıtları",
  "Yönetim olaylarını, işlem yapan kullanıcıları ve ilgili dosyaları inceleyin.",
);

export default function AuditLayout({ children }: { children: React.ReactNode }) {
  return children;
}
