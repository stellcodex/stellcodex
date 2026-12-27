import type { RawSessionState } from "@/lib/contracts/auth";

// Verified backend session only; the configured owner email is server-only.
export function canOpenOwnerAdministration(session: RawSessionState, configuredEmail?: string) {
  const owner = configuredEmail?.trim().toLowerCase();
  const user = session.user;
  return Boolean(owner && session.authenticated && session.role === "admin"
    && user?.role === "admin" && user.is_active && user.auth_provider === "google"
    && typeof user.email === "string" && user.email.trim().toLowerCase() === owner);
}
