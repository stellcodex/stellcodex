"use client";
import { useRef, useState, useEffect, useMemo, type ReactNode } from "react";
import type { Service } from "@/lib/admin/connections";
import type { PageInfo } from "@/server/connectionVault";
import { readNotice } from "@/lib/admin/socialHealth";
import SocialCenter from "./SocialCenter";
import ServiceAccounts from "./ServiceAccounts";
import AccountRouting from "./AccountRouting";
import type { Entry } from "@/lib/admin/routing";
type Summary = {
  recovery?: import("@/lib/admin/social").Recovery[];
  posts?: Omit<import("@/lib/admin/social").Post, "upload">[];
  inbox?: { author: string; text: string; time: string }[];
  syncing?: {
    approvedAt?: number;
    last: number;
    failed?: boolean;
    cursor: number;
  };
  interactions?: import("@/lib/admin/listening").Interaction[];
  background?: import("@/lib/admin/social").WorkerLog;
  monitor?: import("@/lib/admin/listening").Monitor;
  metaMessages?: boolean;
  metaComments?: boolean;
  metaPublishing?: boolean;
  integrations?: Partial<
    Record<
      import("@/lib/admin/infrastructure").Vendor,
      import("@/lib/admin/infrastructure").Measurement
    >
  >;
  threads?: { id: string; version: number; title: string }[];
  thread?: {
    before: number;
    id: string;
    version: number;
    messages: import("@/lib/admin/connections").Message[];
  };
  revision?: number;
  image?: string;
  job?: string;
  asset?: string;
  sources?: string[];
  video?: Blob;
  routes: Entry[];
  identities: {
    id: string;
    label: string;
    accounts: {
      platform: string;
      targets?: Partial<
        Record<
          import("@/lib/admin/social").Channel | "business" | "pinterest",
          number
        >
      >;
      name?: string;
      instagram?: string;
      checked?: number;
      failed?: number;
      renewable?: boolean;
      refreshExpires?: number;
      metrics?: string;
      expires: number;
      limit: number;
      used: number;
    }[];
  }[];
  attempts?: string[];
  notice?: string;
  available: string[];
  customApps: string[];
  social?: Record<
    string,
    {
      label: string;
      expires: number;
      renewable?: boolean;
      subject?: string;
      engage?: boolean;
      publishing?: boolean;
    }
  >;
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
export type VaultSession = {
  profile: string;
  generation?: string;
  routes: Entry[];
  threads?: Summary["threads"];
  call: VaultClient["call"];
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
  if (res.ok && res.headers.get("Content-Type")?.startsWith("video/mp4"))
    return { video: await res.blob() };
  const result = await res.json().catch(() => null);
  if (!result || !res.ok || (result.error && !result.saved))
    throw Error(
      result?.error || "Kasa isteği başarısız. Oturumunuzu kontrol edin.",
    );
  if (
    [
      "unlock",
      "resetVault",
      "create",
      "forget",
      "setPolicy",
      "save",
      "remove",
      "deleteProfile",
    ].includes(String(body.action))
  )
    window.dispatchEvent(new Event("stell-device-change"));
  return result;
}
export default function ConnectionVault({
  children,
  accounts = false,
  socialMode = false,
  aiMode, manage, onSession,
}: {
  accounts?: boolean;
  socialMode?: boolean;
  aiMode: boolean;
  manage: () => void;
  onSession?: (session: VaultSession | null) => void;
  children: (client?: VaultClient) => ReactNode;
}) {
  const [services, showServices] = useState(false);
  const [socialKeys, setSocialKeys] = useState(false);
  const [versions, setVersions] = useState<string[]>([]);
  const [generation, select] = useState("");
  const [reset, resetting] = useState(false);
  const [listError, setListError] = useState(false);
  const [exists, status] = useState<boolean>();
  const [remember, setRemember] = useState(true);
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
    post({ action: "resume" }, controller.signal)
      .catch(() => null)
      .then((data) => {
        if (active && data?.active) {
          select(data.generation ?? "");
          set(data);
          return [{ exists: true }, null] as [object, null];
        }
        return Promise.all([
          post({ action: "status" }, controller.signal).catch(
            (error: Error) => error,
          ),
          post({ action: "versions" }, controller.signal).catch(() => null),
        ]);
      })
      .then(([original, listing]) => {
        if (!active) return {};
        const ids: string[] = listing?.versions ?? [];
        setListError(!listing);
        setVersions(ids);
        if (listing) select(ids[0] ?? "");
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
  async function disconnectDevice() {
    wait(true);
    try {
      await post({ action: "forget" });
      lock();
      status(undefined);
      retry((x) => x + 1);
    } catch {
      warn("Cihaz kaldırılamadı. Tekrar deneyin.");
    } finally {
      wait(false);
    }
  }
  function lock() {
    sessionEpoch.current++;
    onSession?.(null);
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
        remember,
      });
      if (data.remembered) setPassword("");
      else if (remember)
        warn("Tarayıcı hatırlanamadı. Bağlantılar yalnızca bu sekmede açık.");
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
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const sessionEpoch = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const client = useMemo<VaultClient | undefined>(() => {
    if (!info) return undefined;
    const epoch = sessionEpoch.current;
    return {
        info,
        call: async (data) => {
          const notice = readNotice(data);
          if (
            notice &&
            !confirm(
              notice +
                " için API kotası kullanılabilir ve ücret oluşabilir. Bu işlemi onaylıyor musunuz?",
            )
          )
            throw Error("İşlem iptal edildi.");
          const work = queue.current.then(() => {
            if (!mounted.current || epoch !== sessionEpoch.current) throw Error("Kasa oturumu kapandı.");
            return post({
              profile: info.profile,
              ...data,
              readApproved: notice ? true : undefined,
              generation: generation || undefined,
              password: password || undefined,
            });
          });
          queue.current = work.then(
            () => undefined,
            () => undefined,
          );
          const result = await work;
          if (!mounted.current || epoch !== sessionEpoch.current) throw Error("Kasa oturumu kapandı.");
          if (Array.isArray(result.saved) && Array.isArray(result.routes))
            set((old) => {
              if (!old || old.profile !== info.profile) return old;
              // A chat may target another profile; do not switch the selected account.
              if (result.profile !== old.profile && ["chat", "automatic", "tool"].includes(String(data.action)))
                return { ...old, routes: result.routes, threads: result.threads };
              return result;
            });
          if (result.error)
            throw Error(
              result.error + " " + (result.attempts ?? []).join(" → "),
            );
          return result;
        },
      };
  }, [info, generation, password]);
  useEffect(() => {
    if (client) {
      onSession?.({
        profile: client.info.profile,
        generation: generation || undefined,
        routes: client.info.routes,
        threads: client.info.threads,
        call: client.call,
      });
    } else if (exists !== undefined || unavailable) onSession?.(null);
  }, [client, generation, exists, unavailable, onSession]);
  useEffect(() => () => onSession?.(null), [onSession]);
  const routingPaused = !aiMode && (!accounts || services);
  return (
    <div className="space-y-4 text-sm">
      <div hidden={!!info && (aiMode||socialMode||accounts) && !error} className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-blue-950">
            Bağlantılar ·{" "}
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
            <button
              className={secondary}
              disabled={busy}
              onClick={disconnectDevice}
            >
              Bu cihazı unut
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
        {listError && !info && (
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
                ? "Mevcut bağlantılarınızı bu cihazda etkinleştirin."
                : "En az 14 karakterlik benzersiz bir parola seçin. Parolanızı kaybederseniz kayıtlar kurtarılamaz. Parolayı parola yöneticinizde saklayın."}
            </p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="!h-4 !w-4"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              Bu kişisel tarayıcıyı 30 gün hatırla. Paylaşılan cihazlarda
              kapatın.
            </label>
            <p className="text-xs">
              Oturum açtığınızda ana sohbet işinize uygun bağlı yapay zekâyı
              seçer. Manuel seçtiğiniz hesaplar hariç tutulur. Kullanım ücretli
              olabilir.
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
                    ? "Bağlantıları etkinleştir"
                    : reset
                      ? "Eski kasayı koru ve yeni kasa oluştur"
                      : "Şifreli kasa oluştur"}
              </button>
            </div>
          </form>
        )}
        {info && (
          <p className="mt-2 text-xs">
            {password
              ? "Yalnızca bu sekmede etkin."
              : "Bu tarayıcı hatırlanıyor. Diğer cihazlar için yeniden doğrulama gerekir."}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>

      {client && accounts && <nav className="flex gap-2">
        <button className={services?secondary:primary} aria-pressed={!services} onClick={()=>showServices(false)}>Kota ve maliyet</button>
        <button className={services?primary:secondary} aria-pressed={services} onClick={()=>showServices(true)}>Hizmet hesapları</button>
      </nav>}
      {client && !socialMode && !aiMode && !accounts && <Profiles key={"profiles:" + info.profile} client={client} />}
      {client && !accounts && !aiMode && !socialMode && <nav className="flex flex-wrap gap-2">
        <button className={!socialKeys?primary:secondary} aria-pressed={!socialKeys} onClick={()=>setSocialKeys(false)}>Yapay zekâ API’leri</button>
        <button className={socialKeys?primary:secondary} aria-pressed={socialKeys} onClick={()=>setSocialKeys(true)}>Sosyal hesaplar ve Drive</button>
      </nav>}
      {client && (
        <div hidden={routingPaused}>
          <AccountRouting
            paused={routingPaused}
            accounts={accounts}
            key={"routing:" + info.profile}
            client={client}
          />
        </div>
      )}
      {client && (
        <SocialCenter
          key={"social:" + info.profile}
          client={client}
          visible={socialMode}
          connect={(network)=>{
            setSocialKeys(true);
            manage();
            requestAnimationFrame(()=>document.getElementById("connect-"+network)?.scrollIntoView({block:"center"}));
          }}
        />
      )}
      {client && accounts && <div hidden={!services}><ServiceAccounts client={client} /></div>}
      {client && (
        <section hidden={accounts || aiMode || socialMode || !socialKeys}
          key={info.profile}
          className="rounded-xl border bg-white px-4 py-3"
        >
          <h2 className="py-2 text-base font-bold">
            Google Drive ve sosyal medya
          </h2>
          <p className="pb-3 text-slate-600">
            Hesap izni vermek paylaşım yapmaz. Yayın izni isteğe bağlıdır. Her
            gönderiyi StellSosyal bölümünde ayrı onaylayın.
          </p>
          <Meta client={client} />
          <Social client={client} />
        </section>
      )}
      <div
        hidden={accounts || socialMode || aiMode || socialKeys}
        key={info ? "providers:" + info.profile : "closed"}
      >
        {children(client)}
      </div>
    </div>
  );
}
function useConsentTab() {
  const popup = useRef<Window | null>(null);
  return {
    open() {
      const w = window.open("about:blank", "_blank");
      if (w) {
        w.opener = null;
        w.document.title = "StellCodex";
        w.document.body.textContent = "İzin ekranı hazırlanıyor…";
      }
      popup.current = w;
    },
    navigate(url: string) {
      const w = popup.current;
      popup.current = null;
      if (w && !w.closed && new URL(url).protocol === "https:")
        w.location.replace(url);
    },
    cancel() {
      popup.current?.close();
      popup.current = null;
    },
  };
}
function Meta({ client }: { client: VaultClient }) {
  const popup = useConsentTab();
  const { appId, pages, expires } = client.info;
  const [comments, allowComments] = useState(!!client.info.metaComments);
  const [engage, setEngage] = useState(!!client.info.metaMessages);
  const [publishing, allow] = useState(!!client.info.metaPublishing);
  const [id, edit] = useState("");
  const [secret, hide] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [login, link] = useState<{ state: string; url: string }>();
  async function act(action: string, extra = {}) {
    wait(true);
    warn("");
    if (action === "start" || action === "configure") popup.open();
    try {
      if (action === "configure") {
        await client.call({ action, ...extra });
        hide("");
        edit("");
        action = "start";
        extra = {};
      }
      const result = await client.call({
        action,
        ...extra,
        ...(action === "start" ? { publishing, comments, engage } : {}),
      });
      hide("");
      edit("");
      link(
        action === "start"
          ? { state: result.state, url: result.url }
          : undefined,
      );
    } catch (e) {
      popup.cancel();
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!login) return;
    const channel = new BroadcastChannel("stell-meta-" + login.state);
    popup.navigate(login.url);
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
    <fieldset
      disabled={busy}
      id="connect-meta"
      className="border-t border-slate-100 py-3 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <strong>Facebook ve Instagram</strong>
          <p className="text-xs text-slate-600">
            {pages
              ? expires > Date.now()
                ? "Meta bağlı"
                : "İzin süresi doldu"
              : appId
                ? "Bağlı değil"
                : "İlk kurulum gerekli"}
          </p>
        </div>
        {appId && (
          <button className={primary} onClick={() => act("start")}>
            {pages ? "Yeniden bağla" : "Bağla"}
          </button>
        )}
      </div>
      <label className="block">
        <input
          type="checkbox"
          checked={publishing}
          onChange={(e) => allow(e.target.checked)}
        />{" "}
        Bağlarken Facebook Sayfası ve Instagram profesyonel hesabı için yayın
        izni iste (pages_manage_posts, instagram_content_publish)
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={comments}
          onChange={(e) => allowComments(e.target.checked)}
        />{" "}
        Bağlarken Meta yorum izni iste (pages_read_user_content,
        instagram_manage_comments)
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={engage}
          onChange={(e) => setEngage(e.target.checked)}
        />{" "}
        Messenger ve Instagram mesajlarını okuma ve Facebook yorumlarını
        yanıtlama izinlerini iste (pages_messaging, instagram_manage_messages,
        pages_manage_engagement)
      </label>
      {!appId ? (
        <details>
          <summary className="cursor-pointer text-blue-700 font-semibold">
            Meta kurulumunu aç
          </summary>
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
              Kaydet ve Facebook ile bağlan
            </button>
          </div>
        </details>
      ) : (
        <>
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
              İzin sekmesi açılmadıysa buraya dokunun ↗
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
      className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
    >
      <label className="flex flex-wrap items-center gap-3 font-bold">
        Etkin hesap · {profiles.length}/25
        <select
          value={profile}
          className="min-w-0 rounded-lg border px-3 font-normal"
          onChange={(e) => run("selectProfile", { profile: e.target.value })}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} · {p.count} API anahtarı{p.meta ? " · Meta bağlı" : ""}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary className="cursor-pointer py-2 font-semibold text-blue-700">Profil yönetimi</summary>
      {profiles.length < 10 && (
        <button
          className={secondary}
          onClick={() => run("prepareProfiles", { reuseApp: !!appId })}
        >
          Profil sayısını 10’a tamamla
        </button>
      )}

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
            Yeni hesapta aynı Meta uygulamasını kullan. Facebook izni ayrı
            alınır.
          </label>
        )}
      </details>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
function Social({ client }: { client: VaultClient }) {
  const popup = useConsentTab();
  const [setup, setSetup] = useState("");
  const [engagement, permit] = useState<Record<string, boolean>>({});
  const [writeMode, setWriteMode] = useState<Record<string, boolean>>({});
  const extraScopes = {
    youtube: "youtube.upload",
    x: "tweet.write",
    linkedin: "w_member_social",
    tiktok: "video.upload",
  };
  const [login, setLogin] = useState<{
    network: string;
    url: string;
    state: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [message, show] = useState("");
  async function act(action: string, network: string, fields = {}) {
    if (action === "socialStart") popup.open();
    setBusy(true);
    show("");
    try {
      const result = await client.call({
        action,
        network,
        ...fields,
        ...(action === "socialStart"
          ? {
              engage:
                engagement[network] ?? !!client.info.social?.[network]?.engage,
              publishing:
                writeMode[network] ??
                !!client.info.social?.[network]?.publishing,
            }
          : {}),
      });
      if (action === "socialStart") {
        setSetup("");
        setLogin({ network, url: result.url, state: result.state });
      } else
        show(
          action === "socialRemove"
            ? "Hesap kasadan kaldırıldı."
            : "Hesap doğrulandı.",
        );
    } catch (e) {
      popup.cancel();
      show(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!login) return;
    const channel = new BroadcastChannel("stell-meta-" + login.state);
    popup.navigate(login.url);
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
  const platforms = {
    pinterest: [
      "Pinterest",
      "https://developers.pinterest.com/apps/",
      "Pinterest API v5 · user_accounts:read · Hesap ve sağlanan istatistikler. Yayın izni istenmez.",
    ],
    business: [
      "Google İşletme Profili",
      "https://console.cloud.google.com/apis/credentials",
      "Business Profile Account Management API · business.manage · Google bu uç nokta için yönetim kapsamı ister. StellCodex yalnızca ilk sayfadaki ilk hesap kaydını okur. Google erişim onayı gerekebilir.",
    ],
    drive: [
      "Google Drive",
      "https://console.cloud.google.com/apis/credentials",
      "Drive API · drive.file · Yalnızca uygulama ile açılan veya oluşturulan dosyalara erişim. Depolama bilgisi okunur.",
    ],
    youtube: [
      "YouTube",
      "https://console.cloud.google.com/apis/credentials",
      "YouTube Data API v3 · youtube.readonly",
    ],
    linkedin: [
      "LinkedIn",
      "https://www.linkedin.com/developers/apps",
      "Sign In with LinkedIn · openid profile",
    ],
    x: [
      "X",
      "https://console.x.com/",
      "Web App · tweet.read users.read offline.access",
    ],
    tiktok: [
      "TikTok",
      "https://developers.tiktok.com/apps/",
      "Login Kit Web · user.info.basic",
    ],
  };
  return (
    <fieldset disabled={busy}>
      {Object.entries(platforms).map(([network, [name, url, scope]]) => {
        const account = client.info.social?.[network],
          available = client.info.available?.includes(network);
        const active = account && account.expires > Date.now();
        const toggle = () => setSetup(setup === network ? "" : network);
        return (
          <div
            id={"connect-" + network}
            key={network}
            className="border-t border-slate-100 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1">
                <strong>{name}</strong>
                <p
                  className={
                    active
                      ? "text-xs text-emerald-700"
                      : "text-xs text-slate-600"
                  }
                >
                  {account
                    ? account.label +
                      " · " +
                      (active
                        ? "Bağlı"
                        : account.renewable
                          ? "Kontrolde yenilenir"
                          : "İzin süresi doldu")
                    : available
                      ? "Bağlı değil"
                      : "İlk kurulum gerekli"}
                </p>
              </div>
              {account && (
                <>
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
                    Kaldır
                  </button>
                </>
              )}
              {client.info.customApps?.includes(network) && (
                <button className="text-blue-700" onClick={toggle}>
                  Ayarlar
                </button>
              )}
              <button
                className={available ? primary : secondary}
                disabled={!!login}
                onClick={() =>
                  available ? act("socialStart", network) : toggle()
                }
              >
                {available
                  ? account
                    ? "Yeniden bağla"
                    : "Bağla"
                  : setup === network
                    ? "Kapat"
                    : "Kurulumu aç"}
              </button>
            </div>
            {["youtube", "x"].includes(network) && (
              <label className="block text-xs">
                <input
                  type="checkbox"
                  checked={engagement[network] ?? !!account?.engage}
                  onChange={(e) =>
                    permit({ ...engagement, [network]: e.target.checked })
                  }
                />{" "}
                {network === "x"
                  ? "Özel mesajları okuma izni (dm.read)"
                  : "Yorum yanıtları için genişletilmiş izin (youtube.force-ssl)"}
              </label>
            )}
            {network !== "drive" &&
              network !== "business" &&
              network !== "pinterest" && (
                <label className="my-2 block text-xs">
                  <input
                    type="checkbox"
                    checked={writeMode[network] ?? !!account?.publishing}
                    onChange={(e) =>
                      setWriteMode({
                        ...writeMode,
                        [network]: e.target.checked,
                      })
                    }
                  />{" "}
                  Bağlarken{" "}
                  {network === "tiktok"
                    ? "TikTok gelen kutusuna yükleme"
                    : "yayınlama"}{" "}
                  izni iste · {extraScopes[network]}
                </label>
              )}
            {setup === network && (
              <form
                autoComplete="off"
                className="mt-3 space-y-3 rounded-lg bg-slate-50 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  if (
                    !confirm(
                      name +
                        " geliştirici uygulamasına ait kimlik ve gizli anahtarı kontrol ettiniz mi? StellCodex parolanızı bu alana girmeyin.",
                    )
                  )
                    return;
                  void act("socialStart", network, {
                    application: {
                      id: String(data.get("id")).trim(),
                      secret: String(data.get("secret")).trim(),
                    },
                  });
                }}
              >
                <p>
                  Bu kasadaki tüm profiller için bir kez ayarlayın. Her hesap
                  ayrı izin verir.
                </p>
                <a
                  className="block text-blue-700 underline"
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {name} geliştirici panelini aç ↗
                </a>
                <p>Web uygulamasına bu dönüş adresini ekleyin.</p>
                <code className="block break-all">
                  {window.location.origin + "/owner-connections/callback"}
                </code>
                <p>Gerekli izinler · {scope}</p>
                <p className="text-sm font-medium text-amber-900">
                  Yalnızca {name} geliştirici panelindeki uygulama bilgilerini
                  kullanın. Tarayıcının doldurduğu oturum parolasını
                  kaydetmeyin.
                </p>
                <label className="block">
                  {network === "tiktok" ? "Client Key" : "Client ID"}
                  <input
                    required
                    name="id"
                    minLength={3}
                    maxLength={256}
                    pattern="[a-zA-Z0-9_.\-]{3,256}"
                    title="Geliştirici panelindeki uygulama kimliğini girin."
                    autoComplete="off"
                    className={field}
                  />
                </label>
                <label className="block">
                  Client Secret
                  <input
                    required
                    type="password"
                    name="secret"
                    minLength={8}
                    maxLength={512}
                    autoComplete="new-password"
                    className={field}
                  />
                </label>
                <button disabled={!!login} className={primary}>
                  Şifreli kaydet ve bağlan
                </button>
              </form>
            )}
            {login?.network === network && (
              <div className="mt-3">
                <a
                  className="text-blue-700 underline"
                  target="_blank"
                  rel="noreferrer"
                  href={login.url}
                >
                  İzin sekmesi açılmadıysa buraya dokunun ↗
                </a>{" "}
                <button
                  className={secondary}
                  onClick={() => setLogin(undefined)}
                >
                  İptal
                </button>
              </div>
            )}
          </div>
        );
      })}
      <p role="status">{busy ? "Kontrol ediliyor…" : message}</p>
    </fieldset>
  );
}
