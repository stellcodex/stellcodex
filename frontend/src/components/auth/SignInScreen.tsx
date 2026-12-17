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
  const [googleLoading, setGoogleLoading] = React.useState(true);
  const [googleMessage, setGoogleMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();
  const [submitting, setSubmitting] = React.useState(false);
  const googleNavigation = React.useRef(false);
  const passwordSubmitting = React.useRef(false);
  const [googleStarting, setGoogleStarting] = React.useState(false);
  const busy = isPending || submitting || googleStarting;

  React.useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      googleNavigation.current = false;
      setGoogleStarting(false);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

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
        setGoogleMessage(available ? null : detail || "Google sign-in is unavailable.");
      } catch {
        if (!active) return;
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
    if (busy || googleNavigation.current || passwordSubmitting.current) return;
    passwordSubmitting.current = true;
    setSubmitting(true);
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
    } finally {
      passwordSubmitting.current = false;
      setSubmitting(false);
    }
  }

  function handleGoogleSignIn() {
    if (busy || googleNavigation.current || passwordSubmitting.current) return;
    // Availability is advisory: a transient probe failure cannot block real OAuth.
    googleNavigation.current = true;
    setGoogleStarting(true);
    setMessage(null);
    try {
      window.location.assign(googleStartPath(nextPath));
    } catch {
      googleNavigation.current = false;
      setGoogleStarting(false);
      setMessage("Could not open Google. Try again.");
    }
  }

  return (
    <main className="min-h-dvh bg-slate-50 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-8 lg:grid lg:place-items-center lg:py-10">
      <div className="mx-auto grid w-full max-w-md gap-4 lg:max-w-4xl lg:grid-cols-[1fr_1fr] lg:gap-8">
        <section className="relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_90%_10%,#193450,#020617_70%)] px-5 py-5 text-white sm:px-7 lg:flex lg:min-h-[430px] lg:flex-col lg:justify-between lg:px-8 lg:py-8">
          <div>
            <span className="inline-flex items-center rounded-lg border border-white/20 px-2.5 py-1 text-xs font-semibold tracking-[0.15em]">STELLCODEX</span>
            <h1 className="mt-4 text-[1.65rem] font-semibold leading-tight tracking-tight lg:text-4xl">{adminMode ? "Administration" : "CAD workspace"}</h1>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-300">
              {adminMode ? "Sign in with a Google account already authorized to manage this workspace." : "Upload a model, inspect it in 3D and share it with your team."}
            </p>
          </div>
          <svg aria-hidden="true" className="mx-auto mt-6 hidden max-h-48 w-full text-blue-300 lg:block" viewBox="0 0 240 160" fill="none" stroke="currentColor">
            <path opacity=".2" d="M14 76h212M14 100h212M14 124h212M48 56v91M84 56v91M120 56v91M156 56v91M192 56v91" />
            <path strokeWidth="2" d="m43 73 76-40 77 40-77 40-76-40Zm0 0v32l76 40 77-40V73m-77 40v32" />
            <path opacity=".55" d="m82 53 76 40v32m-40-92v81M6 146h227" />
            <circle cx="119" cy="113" r="4" fill="currentColor" />
          </svg>
        </section>
        <div className="min-w-0 space-y-4 lg:self-center">

        <nav aria-label="Sign-in destination" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <Link aria-current={!adminMode ? "page" : undefined} className={`rounded-lg px-2.5 py-2.5 text-center text-sm font-medium min-h-11 ${!adminMode ? "bg-blue-50 text-blue-800" : "text-slate-600"}`} href="/sign-in">Member sign-in</Link>
          <Link aria-current={adminMode ? "page" : undefined} className={`rounded-lg px-2.5 py-2.5 text-center text-sm font-medium min-h-11 ${adminMode ? "bg-blue-50 text-blue-800" : "text-slate-600"}`} href="/sign-in?next=%2Fadmin">Admin sign-in</Link>
        </nav>
        <Card title={adminMode ? "Admin sign-in" : "Member sign-in"}>
          <div className="space-y-4">
            <Button className="min-h-11 w-full" disabled={busy} onClick={handleGoogleSignIn} type="button" variant="primary">
              {googleStarting ? "Opening Google…" : "Continue with Google"}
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

              <Button className="min-h-11 w-full" disabled={busy} type="submit" variant="secondary">
                {busy ? "Signing in…" : "Sign in with password"}
              </Button>
            </form>
            </details>
          </div>
        </Card>
        </div>
      </div>
    </main>
  );
}
