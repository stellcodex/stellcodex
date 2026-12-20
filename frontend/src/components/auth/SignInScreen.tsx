"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { login } from "@/lib/api/auth";
import { ApiError, apiJson, getApiBase } from "@/lib/api/fetch";

const titles = {
  login: "Giriş yap",
  register: "Kayıt ol",
  "forgot-password": "Sıfırlama bağlantısı gönder",
  "reset-password": "Yeni şifre belirle",
};

export interface SignInScreenProps {
  authCode?: string | null;
  nextPath: string;
  mode?: keyof typeof titles;
  token?: string;
}

function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}

export function SignInScreen({
  authCode,
  nextPath,
  mode = "login",
  token,
}: SignInScreenProps) {
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(
    authCode === "google-denied"
      ? "Google ile giriş iptal edildi."
      : authCode
        ? "Google ile giriş tamamlanamadı. Tekrar deneyin."
        : "",
  );
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const [success, setSuccess] = useState("");
  const locked = useRef(false);
  const reset = mode === "reset-password";
  const forgot = mode === "forgot-password";
  const query = new URLSearchParams({ next: nextPath }).toString();

  useEffect(() => {
    function restore() {
      locked.current = false;
      setBusy(null);
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  async function submit(form: HTMLFormElement | null) {
    if (locked.current) return;
    locked.current = true;
    setError("");
    setBusy(form ? "email" : "google");
    try {
      if (!form) {
        window.location.assign(getApiBase() + "/auth/google/start?" + query);
        return;
      }
      const data = new FormData(form);
      const email = String(data.get("email") ?? "").trim();
      const password = String(data.get("password") ?? "");
      if (mode === "login") await login(email, password);
      else {
        await apiJson("/auth/" + mode, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            reset
              ? { token, new_password: password }
              : forgot
                ? { email }
                : { email, password },
          ),
        });
      }
      if (!forgot && !reset) {
        window.location.replace(nextPath);
        return;
      }
      setSuccess(
        forgot
          ? "İsteğiniz alındı. Bu adres kayıtlıysa gelen kutunuzu ve spam klasörünü kontrol edin."
          : "Şifreniz değiştirildi. Yeni şifrenizle giriş yapabilirsiniz.",
      );
    } catch (cause) {
      setError(
        forgot && cause instanceof ApiError && cause.status === 503
          ? "Şifre yenileme hizmeti geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin."
          : cause instanceof ApiError && [400, 401, 422].includes(cause.status)
            ? reset
              ? "Bağlantı geçersiz veya süresi dolmuş. Yeni bir bağlantı isteyin."
              : mode === "register"
                ? "Kayıt tamamlanamadı. E-postanızı kontrol edin veya mevcut hesabınızla giriş yapın."
                : forgot
                  ? "E-posta adresinizi kontrol edin."
                  : "E-posta veya şifre hatalı."
            : "İşlem tamamlanamadı. Bağlantınızı kontrol edip tekrar deneyin.",
      );
    }
    locked.current = false;
    setBusy(null);
  }

  const field = "w-full rounded-xl border border-slate-400 px-3";
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <div className="space-y-5 rounded-2xl border border-slate-200 p-5 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold">{titles[mode]}</h1>
        {mode === "login" && (
          <p>Projelerinize ve dosyalarınıza erişmek için giriş yapın.</p>
        )}
        {success ? (
          <p role="status">{success}</p>
        ) : reset && !token ? (
          <p>Şifre yenileme bağlantısı eksik. Yeni bir bağlantı isteyin.</p>
        ) : (
          <form
            className="space-y-4"
            aria-busy={!!busy}
            onSubmit={(event) => {
              event.preventDefault();
              void submit(event.currentTarget);
            }}
          >
            {!reset && (
              <label className="grid gap-2">
                E-posta
                <input
                  className={field}
                  type="email"
                  name="email"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoComplete="email"
                />
              </label>
            )}
            {!forgot && (
              <div>
                <label htmlFor="password">
                  {reset ? "Yeni şifre" : "Şifre"}
                </label>
                <div className="relative mt-2">
                  <input
                    className={field + " pr-12"}
                    id="password"
                    type={visible ? "text" : "password"}
                    required
                    name="password"
                    minLength={mode === "login" ? 1 : 6}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                  />
                  <button
                    className="absolute inset-y-0 right-0 grid place-items-center"
                    type="button"
                    aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
                    onClick={() => setVisible(!visible)}
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden
                    >
                      <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {visible && <path d="M3 3L21 21" />}
                    </svg>
                  </button>
                </div>
                {mode !== "login" && (
                  <p className="mt-1 text-slate-600">
                    En az 6 karakter kullanın.
                  </p>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="text-red-800">
                {error}
              </p>
            )}
            <button className="action w-full" type="submit" disabled={!!busy}>
              {busy === "email" ? (
                <>
                  <Spinner /> Lütfen bekleyin…
                </>
              ) : (
                titles[mode]
              )}
            </button>
            {mode === "login" && (
              <button
                disabled={!!busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-400 font-semibold"
                type="button"
                onClick={() => void submit(null)}
              >
                {busy === "google" ? (
                  <>
                    <Spinner /> Google açılıyor…
                  </>
                ) : (
                  "Google ile devam et"
                )}
              </button>
            )}
          </form>
        )}
        <div className="flex flex-wrap justify-between gap-x-3 font-semibold text-teal-800">
          {(mode === "login" || (reset && !success)) && (
            <Link href={"/forgot-password?" + query}>
              {reset ? "Yeni bağlantı iste" : "Şifremi unuttum"}
            </Link>
          )}
          {mode === "login" ? (
            <Link href={"/register?" + query}>Kayıt ol</Link>
          ) : (
            <Link href={"/sign-in?" + query}>Giriş yap</Link>
          )}
        </div>
      </div>
    </main>
  );
}
