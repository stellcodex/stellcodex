"use client";
import { useState, useEffect, type ReactNode } from "react";
import type { Service } from "@/lib/admin/connections";
import type { PageInfo } from "@/server/connectionVault";
type Summary = {
  social?: Record<string, { label: string; expires: number }>;
  profile: string;
  profiles: { id: string; label: string; count: number; meta: boolean }[];
  saved: Service[];
  appId?: string;
  pages?: PageInfo[];
  expires?: number;
};
export type VaultClient = {
  info: Summary;
  call: (
    data: Record<string, unknown>,
  ) => Promise<
    Summary & { models: string[]; reply: string; url: string; state: string }
  >;
};
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
const primary =
  "rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50";
const secondary =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-blue-800";
async function post(body: Record<string, unknown>, signal?: AbortSignal) {
  const res = await fetch("/owner-connections/vault", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => null);
  if (!result || !res.ok || result.error)
    throw Error(
      result?.error || "Kasa isteği başarısız. Oturumunuzu kontrol edin.",
    );
  return result;
}
export default function ConnectionVault({
  children,
}: {
  children: (client?: VaultClient) => ReactNode;
}) {
  const [versions, setVersions] = useState<string[]>([]);
  const [generation, select] = useState("");
  const [reset, resetting] = useState(false);
  const [listError, setListError] = useState(false);
  const [exists, status] = useState<boolean>();
  const [password, setPassword] = useState("");
  const [repeat, confirmPassword] = useState("");
  const [info, set] = useState<Summary>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [attempt, retry] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 17000);
    Promise.all([
      post({ action: "status" }, controller.signal).catch(
        (error: Error) => error,
      ),
      post({ action: "versions" }, controller.signal).catch(() => null),
    ])
      .then(([original, listing]) => {
        if (!active) return {};
        const ids: string[] = listing?.versions ?? [];
        setListError(!listing);
        setVersions(ids);
        select(ids[0] ?? "");
        if (ids.length) return { exists: true };
        if (original instanceof Error) throw original;
        return original;
      })
      .then((result) => {
        if (typeof result.exists !== "boolean") throw Error();
        if (active) status(result.exists);
      })
      .catch((e) => {
        if (active) {
          setUnavailable(true);
          warn(
            e.name === "AbortError"
              ? "Kasa yanıt vermedi."
              : e.message || "Kasa yanıtı geçersiz.",
          );
        }
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [attempt]);
  function lock() {
    set(undefined);
    setPassword("");
    confirmPassword("");
    warn("");
  }
  async function unlock() {
    wait(true);
    warn("");
    try {
      const data = await post({
        action: reset ? "resetVault" : exists ? "unlock" : "create",
        generation: reset ? undefined : generation || undefined,
        password,
      });
      if (reset) {
        select(data.generation);
        setVersions((old) => [data.generation, ...old]);
        resetting(false);
      }
      set(data);
      status(true);
      confirmPassword("");
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const client: VaultClient = info
    ? {
        info,
        call: async (data) => {
          const result = await post({
            profile: info.profile,
            ...data,
            generation: generation || undefined,
            password,
          });
          if (result.saved)
            set((old) => (old?.profile === info.profile ? result : old));
          return result;
        },
      }
    : undefined;
  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-blue-950">
            Bağlantı kasası ·{" "}
            {info
              ? "Açık"
              : exists === false
                ? "Kurulum"
                : exists
                  ? "Kilitli"
                  : unavailable
                    ? "Durum alınamadı"
                    : "Kontrol ediliyor…"}
          </h2>
          {info && (
            <button className={secondary} onClick={lock}>
              Kasayı kilitle
            </button>
          )}
        </div>
        {exists === undefined && unavailable && (
          <div className="mt-3 space-y-2">
            <p role="alert">
              Kasa durumu doğrulanamadı. Yeniden deneyin veya mevcut kasanızı
              parolanızla açın.
            </p>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                warn("");
                setUnavailable(false);
                retry((n) => n + 1);
              }}
            >
              Yeniden dene
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                warn("");
                status(true);
              }}
            >
              Mevcut kasayı aç
            </button>
          </div>
        )}
        {listError && (
          <p role="alert">
            Ek kasalar listelenemedi. İlk kasa gösteriliyor. Ek kasalar için
            sayfayı yenileyin.
          </p>
        )}
        {!info && exists && !reset && versions.length > 0 && (
          <label>
            Kasa seçin{" "}
            <select
              disabled={busy}
              value={generation}
              onChange={(e) => {
                lock();
                select(e.target.value);
              }}
              className={field}
            >
              {versions.map((id, i) => (
                <option key={id} value={id}>
                  {i === 0 ? "En yeni kasa" : "Önceki kasa"} ·{" "}
                  {new Date(Number(id.slice(0, 13))).toLocaleString("tr-TR")} ·{" "}
                  {id.slice(-4)}
                </option>
              ))}
              <option value="">İlk kasa · Eski parola gerekir</option>
            </select>
          </label>
        )}
        {!info && exists && (
          <button
            type="button"
            disabled={busy}
            className={secondary + " mt-3"}
            onClick={() => {
              lock();
              resetting(!reset);
            }}
          >
            {reset ? "Vazgeç ve mevcut kasaya dön" : "Kasa parolamı unuttum"}
          </button>
        )}
        {reset && (
          <p className="mt-3 font-medium">
            Eski kasa korunur ve eski parolayla açılabilir. Yeni kasa boş
            başlar. API anahtarlarını ve sosyal medya hesaplarını yeniden
            bağlamanız gerekir.
          </p>
        )}
        {!info && exists !== undefined && (
          <form
            key={reset ? "reset" : "regular"}
            className="mt-3 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void unlock();
            }}
          >
            <p>
              {exists && !reset
                ? "Kaydedilmiş anahtarları ve Meta hesaplarını kullanmak için kasayı açın."
                : "En az 14 karakterlik benzersiz bir parola seçin. Parolanızı kaybederseniz kayıtlar kurtarılamaz. Parolayı parola yöneticinizde saklayın."}
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                autoComplete={
                  exists && !reset ? "current-password" : "new-password"
                }
                aria-label="Kasa parolası"
                placeholder="Kasa parolası"
                className={field + " max-w-xs"}
                value={password}
                disabled={busy}
                maxLength={256}
                onChange={(e) => setPassword(e.target.value)}
              />
              {!(exists && !reset) && (
                <input
                  type="password"
                  autoComplete="new-password"
                  aria-label="Parolayı tekrarlayın"
                  placeholder="Parolayı tekrarlayın"
                  className={field + " max-w-xs"}
                  value={repeat}
                  disabled={busy}
                  onChange={(e) => confirmPassword(e.target.value)}
                />
              )}
              <button
                className={primary}
                disabled={
                  busy ||
                  password.length < 14 ||
                  (!(exists && !reset) && password !== repeat)
                }
              >
                {busy
                  ? "Bekleyin…"
                  : exists && !reset
                    ? "Kasayı aç"
                    : reset
                      ? "Eski kasayı koru ve yeni kasa oluştur"
                      : "Şifreli kasa oluştur"}
              </button>
            </div>
          </form>
        )}
        <p className="mt-2 text-xs text-slate-600">
          Kasa parolası sekme belleğinde kalır ve kasa işlemlerinde HTTPS ile
          sunucuya gönderilir. Sayfayı yenilemek veya kilitlemek açık sohbetleri
          temizler.
        </p>
        {error && <p role="alert">{error}</p>}
      </div>
      {client && <Profiles key={"profiles:" + info.profile} client={client} />}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="font-bold">Facebook ve Instagram</h2>
        {client ? (
          <Meta key={info.profile} client={client} />
        ) : (
          <p className="mt-1 text-slate-600">
            Facebook Sayfalarını ve bağlı profesyonel Instagram hesaplarını
            bağlamak için kasayı açın.
          </p>
        )}
      </section>
      {client && <Social key={"social:" + info.profile} client={client} />}
      <div key={info ? "providers:" + info.profile : "closed"}>
        {children(client)}
      </div>
    </div>
  );
}
function Meta({ client }: { client: VaultClient }) {
  const { appId, pages, expires } = client.info;
  const [id, edit] = useState("");
  const [secret, hide] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [login, link] = useState<{ state: string; url: string }>();
  async function act(action: string, extra = {}) {
    wait(true);
    warn("");
    try {
      const result = await client.call({ action, ...extra });
      hide("");
      edit("");
      link(
        action === "start"
          ? { state: result.state, url: result.url }
          : undefined,
      );
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!login) return;
    const channel = new BroadcastChannel("stell-meta-" + login.state);
    channel.onmessage = ({ data }) => {
      if (data?.state !== login.state) return;
      channel.close();
      link(undefined);
      if (data.code) void act("finish", { state: data.state, code: data.code });
      else warn("Meta yetkilendirmesi iptal edildi.");
    };
    return () => channel.close();
  }, [login]);
  return (
    <fieldset disabled={busy} className="mt-2 space-y-3">
      <p>
        Facebook ile giriş, Sayfa ve Instagram profil bilgilerini okuma izni
        ister. Paylaşım yapmaz.
      </p>
      {!appId ? (
        <>
          <p>
            <a
              className="text-blue-700 underline"
              target="_blank"
              rel="noreferrer"
              href="https://developers.facebook.com/apps/"
            >
              Meta uygulamanızda
            </a>{" "}
            geçerli OAuth yönlendirme adreslerine bu adresi ekleyin.
          </p>
          <code className="block break-all">
            {window.location.origin + "/owner-connections/callback"}
          </code>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Meta App ID"
              inputMode="numeric"
              autoComplete="off"
              className={field + " max-w-xs"}
              placeholder="Meta App ID"
              value={id}
              onChange={(e) => edit(e.target.value)}
            />
            <input
              aria-label="Meta App Secret"
              type="password"
              autoComplete="new-password"
              className={field + " max-w-xs"}
              placeholder="Meta App Secret"
              value={secret}
              onChange={(e) => hide(e.target.value)}
            />
            <button
              className={primary}
              disabled={
                !/^\d{5,30}$/.test(id.trim()) ||
                !/^[a-zA-Z0-9_-]{16,256}$/.test(secret.trim())
              }
              onClick={() =>
                act("configure", { appId: id.trim(), secret: secret.trim() })
              }
            >
              Uygulamayı şifreli kaydet
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Meta App ID · {appId}</p>
          {pages && (
            <>
              <p>Yetki süresi · {new Date(expires).toLocaleString("tr-TR")}</p>
              {pages.map((p) => (
                <div key={p.id} className="rounded-lg bg-slate-50 p-3">
                  {p.name} ·{" "}
                  {p.instagram
                    ? "Instagram @" + p.instagram
                    : "Bağlı Instagram profili bulunamadı"}
                </div>
              ))}
              {!pages.length && <p>Erişilebilir Sayfa bulunamadı.</p>}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={secondary} onClick={() => act("start")}>
              {pages ? "Yetkiyi yenile" : "Meta bağlantısını başlat"}
            </button>
            {pages && (
              <button className={secondary} onClick={() => act("refresh")}>
                Hesapları yenile
              </button>
            )}
            <button
              className="text-red-700"
              onClick={() => {
                if (
                  confirm(
                    "Meta uygulama bilgileri ve belirteç kasadan silinsin mi? Meta tarafındaki izinler ayrıca kaldırılmalıdır.",
                  )
                )
                  void act("disconnect");
              }}
            >
              Meta kaydını sil
            </button>
          </div>
          {login && (
            <a
              className={primary + " inline-block"}
              target="_blank"
              rel="noopener noreferrer"
              href={login.url}
            >
              Facebook ile devam et ↗
            </a>
          )}
        </>
      )}
      {busy && <p role="status">İşlem sürüyor…</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

function Profiles({ client }: { client: VaultClient }) {
  const { profiles, profile, appId } = client.info;
  const [name, edit] = useState("");
  const [reuse, check] = useState(false);
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  async function run(action: string, extra = {}) {
    wait(true);
    warn("");
    try {
      await client.call({ action, ...extra });
      edit("");
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <label className="block font-bold">
        Etkin hesap · {profiles.length}/25
        <select
          value={profile}
          className={field + " mt-2 font-normal"}
          onChange={(e) => run("selectProfile", { profile: e.target.value })}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} · {p.count} API anahtarı{p.meta ? " · Meta bağlı" : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-slate-600">
        Her hesap kendi anahtarlarını ve Meta oturumunu kullanır. Hesap
        değiştirince açık sohbetler ve kaydedilmemiş metinler temizlenir.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          className={field + " max-w-xs"}
          value={name}
          maxLength={60}
          aria-label="Hesap adı"
          placeholder="Hesap adı"
          onChange={(e) => edit(e.target.value)}
        />
        <button
          className={primary}
          disabled={!name.trim() || profiles.length >= 25}
          onClick={() => run("addProfile", { label: name, reuseApp: reuse })}
        >
          Hesap ekle
        </button>
        <button
          className={secondary}
          disabled={!name.trim()}
          onClick={() => run("renameProfile", { label: name })}
        >
          Etkin hesabı yeniden adlandır
        </button>
        {profiles.length > 1 && !client.info.saved.length && !appId && (
          <button
            className="text-red-700"
            onClick={() => {
              if (confirm("Etkin boş hesap silinsin mi?"))
                void run("deleteProfile");
            }}
          >
            Boş hesabı sil
          </button>
        )}
      </div>
      {appId && (
        <label className="block">
          <input
            type="checkbox"
            checked={reuse}
            onChange={(e) => check(e.target.checked)}
          />{" "}
          Yeni hesapta aynı Meta uygulamasını kullan. Facebook izni ayrı alınır.
        </label>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
function Social({ client }: { client: VaultClient }) {
  const [login, setLogin] = useState<{
    network: string;
    url: string;
    state: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [message, show] = useState("");
  async function act(action: string, network: string, fields = {}) {
    setBusy(true);
    show("");
    try {
      const result = await client.call({ action, network, ...fields });
      if (action === "socialStart")
        setLogin({ network, url: result.url, state: result.state });
      else
        show(
          action === "socialRemove"
            ? "Hesap kasadan kaldırıldı."
            : "Hesap doğrulandı.",
        );
    } catch (e) {
      show(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!login) return;
    const channel = new BroadcastChannel("stell-meta-" + login.state);
    channel.onmessage = ({ data }) => {
      if (data?.state !== login.state) return;
      channel.close();
      setLogin(undefined);
      if (data.code)
        void act("socialFinish", login.network, {
          state: login.state,
          code: data.code,
        });
      else show("Yetkilendirme iptal edildi.");
    };
    return () => channel.close();
  }, [login]);
  return (
    <fieldset
      disabled={busy}
      className="space-y-3 rounded-xl border bg-white p-4"
    >
      <h2 className="font-bold">Sosyal medya hesapları</h2>
      <p>
        Profil bilgilerini doğrular. İkinci hesap için yeni bir kasa profili
        ekleyin. Süresi dolan izinleri yeniden bağlayın.
      </p>
      {Object.entries({
        linkedin: "LinkedIn",
        x: "X",
        youtube: "YouTube",
        tiktok: "TikTok",
      }).map(([network, name]) => {
        const account = client.info.social?.[network];
        return (
          <div key={network} className="flex flex-wrap items-center gap-2">
            <strong>{name}</strong>
            {account && (
              <>
                {account.label} ·{" "}
                {account.expires <= Date.now()
                  ? "Süresi doldu"
                  : new Date(account.expires).toLocaleString("tr-TR") +
                    " tarihine kadar"}
                <button
                  className={secondary}
                  onClick={() => act("socialCheck", network)}
                >
                  Test et
                </button>
                <button
                  className={secondary}
                  onClick={() => {
                    if (confirm(name + " bağlantısı kasadan kaldırılsın mı?"))
                      void act("socialRemove", network);
                  }}
                >
                  Kasadan kaldır
                </button>
              </>
            )}
            <button
              disabled={!!login}
              className={secondary}
              onClick={() => act("socialStart", network)}
            >
              {account ? "Yeniden bağla" : "Bağla"}
            </button>
          </div>
        );
      })}
      {login && (
        <p>
          <a
            className={primary}
            target="_blank"
            rel="noreferrer"
            href={login.url}
          >
            {login.network} izin ekranını aç
          </a>{" "}
          <button className={secondary} onClick={() => setLogin(undefined)}>
            İptal
          </button>
        </p>
      )}
      <p role="status">{busy ? "Kontrol ediliyor…" : message}</p>
    </fieldset>
  );
}
