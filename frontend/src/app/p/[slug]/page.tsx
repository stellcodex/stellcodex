import Portfolio from "@/components/projects/Portfolio";
export const metadata = { robots: { index: false, follow: false } };
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return <Portfolio slug={(await params).slug} />;
}
