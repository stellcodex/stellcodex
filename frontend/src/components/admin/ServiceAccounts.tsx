"use client";
import { useState } from "react";
import type { VaultClient } from "./ConnectionVault";
import { vendors, infra, type Vendor } from "@/lib/admin/infrastructure";
const input = "w-full rounded-lg border border-slate-300 p-2";
export default function ServiceAccounts({ client }: { client: VaultClient }) {
  const [busy, wait] = useState(false),
    [note, show] = useState("");
  async function run(vendor: Vendor, action: string, form?: HTMLFormElement) {
    const data = form && new FormData(form);
    const credential = data
      ? {
          token: String(data.get("token")).trim(),
          accessId: data.get("accessId") || undefined,
          session: data.get("session") || undefined,
        }
      : undefined;
    wait(true);
    show("");
    try {
      await client.call({ action, vendor, credential });
      form?.reset();
      show(
        infra[vendor][0] +
          (action === "infraRemove"
            ? " bağlantısı kasadan kaldırıldı."
            : " hesabı doğrulandı."),
      );
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="space-y-3 rounded-xl border bg-white p-4"
    >
      <h2 className="text-lg font-bold">Hizmet hesapları</h2>
      <p>
        Bağlantılar tüm profillerde ortak kullanılır ve şifreli kasada saklanır.
        Yalnızca gerekli okuma izinlerini verin. Bu kontroller hesap erişimini
        gösterir. Fatura bilgisi için sağlayıcı panelini kullanın.
      </p>
      <p role="status" className="text-blue-800">
        {busy ? "Hesap doğrulanıyor…" : note}
      </p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {vendors.map((v) => {
          const [name, url, hint] = infra[v],
            status = client.info.integrations?.[v];
          return (
            <article
              className="min-w-0 space-y-2 rounded-lg border p-3"
              key={v}
            >
              <strong>{name}</strong>
              {status ? (
                <>
                  <p className="break-words">{status.label}</p>
                  <p
                    className={
                      status.failed ? "text-amber-800" : "text-emerald-800"
                    }
                  >
                    {status.failed ? "Son kontrol başarısız. " : ""}Son
                    doğrulama · {new Date(status.at).toLocaleString("tr-TR")}
                  </p>
                  <button
                    className="mr-3 text-blue-700"
                    type="button"
                    onClick={() => run(v, "infraCheck")}
                  >
                    Kontrol et
                  </button>
                  <button
                    className="text-red-700"
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          name +
                            " bağlantısı tüm profillerden kaldırılsın mı? Sağlayıcıdaki anahtar iptal edilmez.",
                        )
                      )
                        run(v, "infraRemove");
                    }}
                  >
                    Kaldır
                  </button>
                </>
              ) : (
                <details>
                  <summary className="cursor-pointer font-semibold text-blue-700">
                    API ile bağla
                  </summary>
                  <form
                    autoComplete="off"
                    className="my-2 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(v, "infraConnect", e.currentTarget);
                    }}
                  >
                    <p className="text-xs">{hint}</p>
                    {v === "aws" && (
                      <input
                        required
                        className={input}
                        name="accessId"
                        placeholder="Access key ID"
                      />
                    )}
                    <input
                      className={input}
                      name="token"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder={
                        v === "aws" ? "Secret access key" : "API belirteci"
                      }
                    />
                    {v === "aws" && (
                      <input
                        className={input}
                        name="session"
                        type="password"
                        autoComplete="new-password"
                        placeholder="Geçici oturum belirteci (varsa)"
                      />
                    )}
                    <button className="rounded-lg bg-blue-700 px-3 py-2 text-white">
                      Doğrula ve kaydet
                    </button>
                  </form>
                </details>
              )}
              <a
                href={url}
                className="block text-blue-700 underline"
                rel="noreferrer"
                target="_blank"
              >
                Sağlayıcı paneli ↗
              </a>
            </article>
          );
        })}
      </div>
      <p>
        Google Drive, Meta ve LinkedIn için aşağıdaki izin bağlantılarını
        kullanın. Profil seçimi her hesabın izinlerini ayrı tutar.
      </p>
    </fieldset>
  );
}
