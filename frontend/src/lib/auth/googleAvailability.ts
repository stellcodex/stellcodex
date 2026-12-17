// Google starts on the same origin as the browser session by design.
export function googleStartPath(next: string) {
  return `/api/v1/auth/google/start?${new URLSearchParams({ next })}`;
}

export async function probeGoogleAvailability(
  origin: string,
  request: typeof fetch = fetch,
  timeoutMs = 4_000,
): Promise<{ available: boolean; message: string | null }> {
  try {
    const response = await request(new URL(googleStartPath("/dashboard"), origin), {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const location = response.headers.get("location");
    if (response.status === 302 && location) {
      const target = new URL(location, origin);
      if (target.origin === "https://accounts.google.com" && target.pathname === "/o/oauth2/v2/auth") {
        return { available: true, message: null };
      }
    }
    return {
      available: false,
      message: response.status === 404
        ? "Google sign-in is not connected to this site."
        : "Google sign-in is unavailable.",
    };
  } catch {
    return { available: false, message: "Google sign-in could not be reached. Please try again later." };
  }
}
