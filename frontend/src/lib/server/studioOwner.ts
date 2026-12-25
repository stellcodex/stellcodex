import { fetchSessionState, resolveApiBase } from "@/lib/auth/session";
import { canOpenOwnerAdministration } from "@/lib/admin/owner-access";
export async function studioOwner(req: Request, signal?: AbortSignal) {
  const origin = new URL(req.url).origin;
  if (
    req.headers.get("origin") !== origin ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return false;
  const session = await fetchSessionState(
    resolveApiBase("https://stellcodex.com"),
    req.headers.get("cookie"),
    signal,
  );
  if (
    !canOpenOwnerAdministration(
      session,
      process.env.STELLCODEX_PLATFORM_OWNER_EMAIL,
    )
  )
    return false;
  return session.user!.id;
}
