import type { RawSessionState } from "../src/lib/contracts/auth";

export function cadOwner(session: RawSessionState): boolean {
  const email = process.env.STELLCAD_OWNER_EMAIL?.trim().toLowerCase();
  const user = session.user;
  return Boolean(email && session.authenticated && user?.is_active === true &&
    user.auth_provider === "google" && user.email?.trim().toLowerCase() === email);
}
