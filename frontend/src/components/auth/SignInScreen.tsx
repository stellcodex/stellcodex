"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/primitives/Button";
import { Card } from "@/components/primitives/Card";
import { Input } from "@/components/primitives/Input";
import { login } from "@/lib/api/auth";
import { googleStartPath } from "@/lib/auth/googleAvailability";

export interface SignInScreenProps {
  authCode?: string | null;
  nextPath: string;
}

function resolveAuthMessage(authCode?: string | null) {
  if (!authCode) return null;
  if (authCode === "account-disabled") return "This account is disabled. Contact your workspace administrator.";
  if (authCode === "google-denied") return "Google sign-in was cancelled.";
  if (authCode === "google-state") return "Google sign-in could not verify the session.";
  if (authCode === "google-failed") return "Google sign-in failed.";
  if (authCode === "google-missing") return "Google sign-in callback was incomplete.";
  return null;
}

export function SignInScreen({ authCode, nextPath }: SignInScreenProps) {
  const router = useRouter();
  const destination = nextPath.split("?")[0];
  const adminMode = destination === "/admin" || destination.startsWith("/admin/");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(resolveAuthMessage(authCode));
  const [googleReady, setGoogleReady] = React.useState(false);
  const [googleLoading, setGoogleLoading] = React.useState(true);
  const [googleMessage, setGoogleMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  React.useEffect(() => {
    let active = true;

    async function checkGoogleAvailability() {
      setGoogleLoading(true);
      try {
        const response = await fetch("/google-auth/availability", {
          cache: "no-store",
          credentials: "include",
        });
        const payload = (await response.json().catch(() => null)) as { available?: unknown; message?: unknown } | null;
        if (!active) return;
        const available = payload?.available === true;
        const detail = typeof payload?.message === "string" ? payload.message : null;
        setGoogleReady(available);
        setGoogleMessage(available ? null : detail || "Google sign-in is unavailable.");
      } catch {
        if (!active) return;
        setGoogleReady(false);
        setGoogleMessage("Google sign-in availability could not be verified.");
      } finally {
        if (active) {
          setGoogleLoading(false);
        }
      }
    }

    void checkGoogleAvailability();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    try {
      await login(email.trim(), password);
      setPassword("");
      startTransition(() => {
        router.push(nextPath);
        router.refresh();
      });
    } catch (caughtError) {
      setMessage(caughtError instanceof Error ? caughtError.message : "Sign-in failed.");
    }
  }

  function handleGoogleSignIn() {
    if (!googleReady) {
      setMessage(googleMessage || "Google sign-in is unavailable.");
      return;
    }
    window.location.assign(googleStartPath(nextPath));
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:py-16">
      <div className="mx-auto max-w-md space-y-5">
        <div className="space-y-2">
          <div className="text-[18px] font-semibold text-[var(--foreground-strong)]">STELLCODEX</div>
          <p className="text-sm leading-5 text-[var(--foreground-muted)]">
            {adminMode ? "Sign in with a Google account already authorized to manage this workspace." : "Sign in to upload files and open your projects."}
          </p>
        </div>

        <nav aria-label="Sign-in destination" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <Link aria-current={!adminMode ? "page" : undefined} className={`rounded-lg px-2.5 py-2.5 text-center text-sm font-medium ${!adminMode ? "bg-blue-50 text-blue-800" : "text-slate-600"}`} href="/sign-in">Member sign-in</Link>
          <Link aria-current={adminMode ? "page" : undefined} className={`rounded-lg px-2.5 py-2.5 text-center text-sm font-medium ${adminMode ? "bg-blue-50 text-blue-800" : "text-slate-600"}`} href="/sign-in?next=%2Fadmin">Admin sign-in</Link>
        </nav>
        <Card title={adminMode ? "Admin sign-in" : "Member sign-in"}>
          <div className="space-y-4">
            <Button className="min-h-11 w-full" disabled={isPending || googleLoading || !googleReady} onClick={handleGoogleSignIn} type="button" variant="primary">
              {googleLoading ? "Checking Google…" : googleReady ? "Continue with Google" : "Google unavailable"}
            </Button>
            {!googleLoading && googleMessage ? <p className="text-sm text-slate-600" role="status">{googleMessage}</p> : null}
            {message ? <p className="text-sm text-red-800" role="alert">{message}</p> : null}
            <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-medium">Use an existing password</summary>
            <form className="mt-3 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
              <div className="space-y-2">
                <label className="text-sm font-medium text-[var(--foreground-strong)]" htmlFor="sign-in-email">
                  Email
                </label>
                <Input
                  autoComplete="email"
                  type="email"
                  required
                  id="sign-in-email"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="engineer@example.com"
                  value={email}
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-[var(--foreground-strong)]" htmlFor="sign-in-password">
                  Password
                </label>
                <Input
                  autoComplete="current-password"
                  id="sign-in-password"
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  type="password"
                  required
                  value={password}
                />
              </div>

              <Button className="min-h-11 w-full" disabled={isPending} type="submit" variant="secondary">
                {isPending ? "Signing in…" : "Sign in with password"}
              </Button>
            </form>
            </details>
          </div>
        </Card>
      </div>
    </main>
  );
}
