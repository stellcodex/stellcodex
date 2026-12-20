import { pageMetadata } from "@/lib/pageMetadata";
import { redirect } from "next/navigation";
import { SIGN_IN_ROUTE, sanitizeNextPath } from "@/lib/auth/session";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = sanitizeNextPath((await searchParams).next);
  redirect(
    next ? SIGN_IN_ROUTE + "?next=" + encodeURIComponent(next) : SIGN_IN_ROUTE,
  );
}

export const metadata = pageMetadata(
  "Hesaba erişim",
  "Güvenli giriş sayfasına geçin.",
);
