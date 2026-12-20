import { pageMetadata } from "@/lib/pageMetadata";
import { SignInScreen } from "@/components/auth/SignInScreen";
import { sanitizeNextPath, DEFAULT_WORKSPACE_ROUTE } from "@/lib/auth/session";

export default async function Account({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; next?: string }>;
}) {
  const params = await searchParams;
  return (
    <SignInScreen
      mode="register"
      token={params.token}
      nextPath={sanitizeNextPath(params.next) ?? DEFAULT_WORKSPACE_ROUTE}
    />
  );
}

export const metadata = pageMetadata(
  "Kayıt ol",
  "Projelerinizi kaydetmek için hesap oluşturun.",
);
