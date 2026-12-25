"use client";
import { SocialStudio, MediaEditor } from "./SocialStudio";
import { WorkerPanel, ActivityReport } from "./SocialInsights";
import Listening from "./Listening";
import SocialCalendar from "./SocialCalendar";
import { useEffect, useRef, useState } from "react";
import type { VaultClient } from "./ConnectionVault";
import {
  channels,
  channelNames,
  profileOnly,
  profileNetworks,
  chunkSize,
  maxText,
  type Channel,
} from "@/lib/admin/social";
const primary =
  "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-40";
const secondary =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-blue-800 disabled:opacity-40";
const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white p-2";
const card = "rounded-xl border border-slate-200 bg-white p-4";
const names = {
  draft: "Onay bekliyor",
  blocked: "Gönderim durduruldu · geçmişi kontrol edin",
  scheduled: "Onaylandı · zamanlandı",
  sending: "Gönderim başladı · sonucu kontrol edin",
  published: "Yayınlandı",
  inbox: "TikTok’a gönderildi · uygulamada tamamlayın",
  uploading: "Yükleme başladı",
  uploaded: "YouTube’a aktarıldı",
  uncertain: "Sonucu platformda kontrol edin",
};
const portals = {
  facebook: "https://business.facebook.com/",
  instagram: "https://business.facebook.com/",
  linkedin: "https://www.linkedin.com/feed/",
  x: "https://x.com/home",
  youtube: "https://studio.youtube.com/",
  tiktok: "https://www.tiktok.com/tiktokstudio",
};
const platform = (n: (typeof profileNetworks)[number]) =>
  n === "instagram" || n === "facebook" ? "meta" : n;
const tabs = [
  "Hesaplar",
  "İçerik hazırla",
  "Takvim",
  "Onay kuyruğu",
  "Yayın geçmişi",
  "Raporlar",
  "Birleşik kutu",
  "Marka ve rakip takibi",
  "Sistem sağlığı",
  "Stell AI stüdyosu",
  "Medya düzenleyici",
];
const date = (n: number) =>
  new Date(n).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " TSİ";
function encoded(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Video okunamadı."));
    reader.readAsDataURL(blob);
  });
}
export default function SocialCenter({
  client,
  visible, connect,
}: {
  client: VaultClient;
  visible: boolean;
  connect: (network:string)=>void;
}) {
  const { info } = client;
  const profile = info.identities.find((p) => p.id === info.profile);
  const accounts = profile?.accounts ?? [];
  const posts = info.posts ?? [];
  const [tab, go] = useState(0),
    [channel, choose] = useState<Channel>("instagram"),
    [text, edit] = useState(""),
    [media, attach] = useState(""),
    [title, name] = useState(""),
    [privacy, visibility] = useState("private"),
    [query, search] = useState(""),
    [status, setStatus] = useState(""),
    [editing, setEditing] = useState<{ id: string; revision: string }>(),
    [campaign, setCampaign] = useState(""),
    [repeat, setRepeat] = useState(1),
    [gap, setGap] = useState(7),
    [variants, variant] = useState<Partial<Record<Channel, string>>>({}),
    [backupNote, backup] = useState(""),
    [plan, when] = useState(""),
    [review, select] = useState(""),
    [target, dest] = useState(""),
    [busy, wait] = useState(false),
    [note, show] = useState(""),
    [file, setFile] = useState<File>(),
    [preview, watch] = useState(""),
    [filter, filterBy] = useState("");
  const active = posts.find((p) => p.id === review && p.status === "draft");
  const account = active && info.social?.[active.channel];
  const selectedAccount = info.social?.[channel];
  const readyToPublish = platform(channel) === "meta"
    ? info.metaPublishing && info.expires > Date.now() &&
      info.pages?.some(page => channel === "facebook" || page.instagramId)
    : selectedAccount?.publishing && selectedAccount.subject &&
      (selectedAccount.renewable || selectedAccount.expires > Date.now());
  const destinations =
    active && platform(active.channel) === "meta"
      ? info.metaPublishing && info.expires > Date.now()
        ? (info.pages ?? []).flatMap((p) =>
            active.channel === "facebook"
              ? [{ id: p.id, label: p.name }]
              : p.instagramId
                ? [{ id: p.instagramId, label: p.instagram || p.name }]
                : [],
          )
        : []
      : account?.publishing &&
          account.subject &&
          (account.renewable || account.expires > Date.now())
        ? [{ id: account.subject, label: account.label }]
        : [];
  const destination = destinations.find((d) => d.id === target);
  const locked = useRef(false);
  const state = useRef({ client, busy });
  useEffect(() => {
    state.current = { client, busy };
  });
  useEffect(() => {
    if (!file) {
      watch("");
      return;
    }
    const url = URL.createObjectURL(file);
    watch(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    const dispatched = new Set<string>();
    async function tick() {
      const { client, busy } = state.current;
      if (
        client.info.background ||
        busy ||
        locked.current ||
        document.visibilityState !== "visible"
      )
        return;
      const now = Date.now();
      const next = client.info.posts?.find(
        (p) =>
          p.status === "scheduled" &&
          p.planned <= now &&
          now - p.planned <= 900000 &&
          !dispatched.has(p.id),
      );
      if (!next) return;
      dispatched.add(next.id);
      locked.current = true;
      try {
        const result = await client.call({
          action: "socialPost",
          post: { kind: "dispatch", id: next.id },
        });
        show(result.notice || "");
      } catch (e) {
        show(e.message);
      } finally {
        locked.current = false;
      }
    }
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!visible || !info.background || info.background.last) return;
    let pending = false;
    const started = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - started > 90000) {
        clearInterval(timer);
        return;
      }
      if (
        pending ||
        state.current.busy ||
        document.visibilityState !== "visible"
      )
        return;
      pending = true;
      try {
        const r = await state.current.client.call({ action: "selectProfile" });
        if (!r.background || r.background.last) clearInterval(timer);
      } catch {
        clearInterval(timer);
        show("Sunucu durumu okunamadı. Durumu yenileyin.");
      } finally {
        pending = false;
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [visible, info.background?.since, info.background?.last]);
  const recoveryId = useRef<string>(undefined);
  const saved = useRef("");
  const copies = Object.entries(variants) as [Channel, string][];
  const totalDrafts = repeat * (copies.length + 1);
  const snapshot = JSON.stringify({
    draft: {
      channel,
      text,
      title: channel === "youtube" ? title : undefined,
      visibility: channel === "youtube" ? privacy : undefined,
      media: ["instagram", "tiktok"].includes(channel) ? media : undefined,
      campaign: campaign.trim() || undefined,
      planned: plan ? Date.parse(plan + "+03:00") : undefined,
    },
    variants,
  });
  useEffect(() => {
    if (!visible || tab !== 1 || busy || snapshot === saved.current) return;
    if (!text.trim() && !title.trim() && !media.trim() && !copies.length) {
      backup("");
      return;
    }
    backup("Kurtarma kopyası bekliyor…");
    const timer = setTimeout(async () => {
      const id = (recoveryId.current ??= crypto.randomUUID());
      try {
        await state.current.client.call({
          action: "socialPost",
          post: { kind: "recoverable", id, ...JSON.parse(snapshot) },
        });
        if (recoveryId.current === id) {
          saved.current = snapshot;
          backup("Kurtarma kopyası kaydedildi · " + date(Date.now()));
        }
      } catch {
        backup("Kurtarma kopyası kaydedilemedi. Taslağı elle kaydedin.");
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [snapshot, visible, tab, busy]);
  if (!visible) return null;
  function loadDraft(
    d: import("@/lib/admin/social").Draft,
    source?: (typeof posts)[number],
    restored?: import("@/lib/admin/social").Recovery,
  ) {
    if (
      text.trim() &&
      !confirm("Düzenleyicideki kaydedilmemiş metin değiştirilsin mi?")
    )
      return;
    close();
    variant(restored?.variants ?? {});
    backup("");
    saved.current = "";
    recoveryId.current = restored?.id;
    setRepeat(1);
    edit(d.text);
    attach(d.media || "");
    name(d.title || "");
    visibility(d.visibility || "private");
    choose(d.channel);
    setCampaign(d.campaign || "");
    when(
      (source || restored) && d.planned
        ? new Date(d.planned + 10800000).toISOString().slice(0, 16)
        : "",
    );
    setEditing(
      source
        ? { id: source.id, revision: source.revision ?? source.id }
        : undefined,
    );
    go(1);
  }
  function close() {
    select("");
    dest("");
    setFile(undefined);
  }
  async function run(data: Record<string, unknown>) {
    wait(true);
    show("");
    try {
      const r = await client.call(data);
      show(r.notice || "İşlem tamamlandı.");
      return true;
    } catch (e) {
      show(e.message);
      return false;
    } finally {
      wait(false);
    }
  }
  async function publish(schedule = false) {
    if (!destination || !active || busy) return;
    const video = active.channel === "youtube";
    if (
      video &&
      (!file ||
        file.type !== "video/mp4" ||
        !file.size ||
        file.size > 256 * 1024 * 1024)
    ) {
      show("En fazla 256 MB MP4 seçin.");
      return;
    }
    if (
      !confirm(
        channelNames[active.channel] +
          " · " +
          destination.label +
          " (" +
          target +
          ")\n" +
          [
            active.title,
            active.text,
            active.media,
            video && file.name,
            active.visibility,
          ]
            .filter(Boolean)
            .join("\n") +
          "\n" +
          " · " +
          (schedule
            ? "Planlanan saatte gönderim onaylansın mı? " + date(active.planned)
            : active.channel === "tiktok"
              ? "Gelen kutusuna gönderilsin mi?"
              : video
                ? "Video seçilen görünürlükle yüklensin mi?"
                : "Şimdi herkese açık yayınlansın mı?"),
      )
    )
      return;
    wait(true);
    show("Onay kaydediliyor…");
    try {
      const chunks: string[] = [];
      if (video) {
        show("Video doğrulanıyor…");
        for (let i = 0; i < file.size; i += chunkSize) {
          const digest = await crypto.subtle.digest(
            "SHA-256",
            await file.slice(i, i + chunkSize).arrayBuffer(),
          );
          chunks.push(
            Array.from(new Uint8Array(digest), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join(""),
          );
        }
      }
      let result = await client.call({
        action: "socialPost",
        post: {
          kind: "publish",
          approved: true,
          revision: active.revision ?? active.id,
          chunks: video ? chunks : undefined,
          schedule,
          id: active.id,
          destination: target,
          size: video ? file.size : undefined,
        },
      });
      if (video) {
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          show(
            "YouTube · %" +
              Math.round((offset / file.size) * 100) +
              " · Sekmeyi açık tutun.",
          );
          result = await client.call({
            action: "socialPost",
            post: {
              kind: "chunk",
              id: active.id,
              offset,
              data: await encoded(file.slice(offset, offset + chunkSize)),
            },
          });
        }
      }
      show(result.notice || "İşlem tamamlandı.");
      go(schedule ? 2 : 4);
    } catch (e) {
      show(
        e.message + " Sonucu kontrol etmeden yeni bir gönderim başlatmayın.",
      );
    } finally {
      close();
      wait(false);
    }
  }
  const count = posts.filter((p) => p.status === "draft").length;
  const rows = posts
    .filter(
      (p) =>
        (!query.trim() ||
          [p.title, p.text, p.destination, p.remote, p.campaign]
            .join(" ")
            .toLocaleLowerCase("tr")
            .includes(query.trim().toLocaleLowerCase("tr"))) &&
        (tab !== 4 || !status || p.status === status) &&
        (!filter || filter === p.channel) &&
        (tab === 2
          ? !!p.planned
          : tab === 3
            ? p.status === "draft"
            : p.status !== "draft"),
    )
    .sort((a, b) =>
      tab === 2
        ? a.planned - b.planned
        : (b.approved || b.created) - (a.approved || a.created),
    );
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{profile?.label} · StellSosyal</h2>
          <span>
            {count} taslak ·{" "}
            {posts.filter((p) => p.status === "published").length} doğrulanmış
            yayın
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
          <div className="flex-1">
            <strong>
              {info.background ? "7/24 · Sunucu kuyruğu" : "Arka plan kapalı"}
            </strong>
            <p className="text-xs">
              {info.background?.last
                ? "Son çalışma · " + date(info.background.last)
                : info.background
                  ? "İlk çalışma bekleniyor."
                  : "Bağlı sosyal hesapların yenilenmesi ve onaylı işler için etkinleştirin."}
            </p>
          </div>
          <button
            className={secondary}
            onClick={() => run({ action: "selectProfile" })}
          >
            Durumu yenile
          </button>
          <button
            className={secondary}
            onClick={() => {
              if (
                confirm(
                  info.background
                    ? "Tüm profiller için sunucu durdurulsun ve bekleyen planlar taslağa dönsün mü?"
                    : "Tüm profiller için sunucu başlatılsın mı? Daha önce onayladığınız kutu ve tarama görevleri devam eder. API ücreti oluşabilir.",
                )
              )
                run({ action: info.background ? "workerOff" : "workerOn" });
            }}
          >
            {info.background ? "Durdur" : "7/24 başlat"}
          </button>
        </div>
        <nav aria-label="StellSosyal" className="mt-4 grid gap-3">
          {[[0,1,3,2,4],[9,10,6,7,5,8]].map((group,index)=><div key={index} className="flex flex-wrap gap-2">
          {group.map(i => (
            <button
              type="button"
              key={i}
              className={tab === i ? primary : secondary}
              aria-pressed={tab === i}
              onClick={() => {
                close();
                go(i);
                show("");
                filterBy("");
              }}
            >
              {tabs[i]}{i===3 ? " ("+count+")":""}
            </button>
          ))}</div>)}
        </nav>
        {note && (
          <p
            role="status"
            className="mt-3 break-words rounded-lg bg-blue-50 p-3 text-blue-900"
          >
            {note}
          </p>
        )}
      </div>
      {tab === 0 && (
        <>
          <section className={card}>
            <h3 className="font-bold">Tüm profillerde sosyal hesaplar</h3>
            <p className="text-xs mb-3">
              Kasa kayıtları gösterilir. Aynı hesap farklı profillerde yer
              alabilir. Stell AI anahtarları bu sayılara dahil değildir.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {info.identities.map((p) => {
                const list = profileNetworks.flatMap((n) => {
                  const count = p.accounts.find(
                    (a) => a.platform === platform(n),
                  )?.targets?.[n];
                  return count
                    ? [{ ...channelNames, ...profileOnly }[n] + " × " + count]
                    : [];
                });
                return (
                  <button
                    key={p.id}
                    className="rounded-lg border p-2 text-left break-words disabled:bg-blue-50"
                    disabled={p.id === info.profile}
                    onClick={() => {
                      if (
                        !text.trim() ||
                        confirm(
                          "Profil değiştirilsin mi? Önce kurtarma kopyasının kaydedildiğini kontrol edin.",
                        )
                      )
                        run({ action: "selectProfile", profile: p.id });
                    }}
                  >
                    <strong>
                      {p.label}
                      {p.id === info.profile ? " · Etkin" : ""}
                    </strong>
                    <span className="block text-sm">
                      {list.join(" · ") || "Sosyal hedef kaydı yok"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {channels.map((n) => {
              const k = platform(n),
                a = accounts.find((x) => x.platform === k);
              const label = n === "instagram" ? a?.instagram : a?.name;
              const expired = a?.expires <= Date.now();
              const needs =
                a &&
                ((!a.renewable && a.expires < Date.now() + 604800000) ||
                  a.refreshExpires < Date.now() + 604800000);
              const writing =
                k === "meta"
                  ? info.metaPublishing
                  : info.social?.[n]?.publishing;
              return (
                <article key={n} className={card + " space-y-2 break-words"}>
                  <h3 className="font-bold text-base">{channelNames[n]}</h3>
                  <p>
                    {label ||
                      (!a
                        ? "Bağlı değil"
                        : n === "instagram"
                          ? "Sayfaya bağlı profesyonel hesap bulunamadı"
                          : "Hesap bulunamadı")}
                  </p>
                  {a && (
                    <>
                      <p
                        className={
                          needs || a.failed
                            ? "text-amber-800"
                            : "text-slate-600"
                        }
                      >
                        {a.failed
                          ? "Kontrol başarısız · " + date(a.failed)
                          : expired && !a.renewable
                            ? "Yeniden izin gerekli"
                            : a.checked
                              ? "Son doğrulama · " + date(a.checked)
                              : "Kontrol bekleniyor"}
                      </p>
                      <p className="text-xs">
                        {a.renewable
                          ? "Otomatik yenileme"
                          : "Sağlayıcı onayı gerekebilir"}{" "}
                        · {date(a.expires)}
                      </p>
                      {needs && (
                        <p className="font-semibold text-amber-800">
                          İzin süresini kontrol edin.
                        </p>
                      )}
                      <p>
                        {writing
                          ? n === "tiktok"
                            ? "Gelen kutusu aktarımı"
                            : "Yayın izni istendi"
                          : "Okuma bağlantısı"}{" "}
                        · Bugün {a.used}/{a.limit || "∞"} kontrol
                      </p>
                      <button
                        className={secondary}
                        onClick={() =>
                          run({
                            action: "checkNext",
                            platform: k,
                            target: info.profile,
                          })
                        }
                      >
                        Kontrol et
                      </button>
                    </>
                  )}
                  {label && writing && <button type="button" className={primary} onClick={()=>{
                    if (channel!==n && (editing || text || media || file || copies.length)) {
                      show("Açık taslağı önce kaydedin ve yeni içerik başlatın.");
                      go(1);
                      return;
                    }
                    choose(n);
                    show("");
                    go(1);
                  }}>İçerik hazırla</button>}
                  <div className="flex flex-wrap gap-4">
                    <button type="button"
                      onClick={()=>connect(k)}
                      className="font-semibold text-blue-700"
                    >
                      {a
                        ? "İzinleri yönet"
                        : (
                              k === "meta"
                                ? info.appId
                                : info.available?.includes(k)
                            )
                          ? "Hesabı bağla"
                          : "Uygulama kurulumuna git"}
                    </button>
                    <a
                      href={portals[n]}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700"
                    >
                      Platform ↗
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(profileOnly).map(([network, name]) => {
              const a = accounts.find((x) => x.platform === network);
              return (
                <article
                  className={card + " space-y-2 break-words"}
                  key={network}
                >
                  <h3 className="text-base font-bold">{name}</h3>
                  <p>{a?.name || "Bağlı değil"} · Yalnızca hesap bilgisi</p>
                  {a && (
                    <>
                      <p>
                        {a.failed
                          ? "Son kontrol başarısız"
                          : a.expires <= Date.now()
                            ? "Erişim süresi doldu"
                            : a.checked
                              ? "Son kontrol · " + date(a.checked)
                              : "Kontrol bekleniyor"}
                      </p>
                      <p>{a.metrics || "Ek ölçüm bildirilmedi."}</p>
                      <button
                        className={secondary}
                        onClick={() =>
                          run({
                            action: "checkNext",
                            platform: network,
                            target: info.profile,
                          })
                        }
                      >
                        Kontrol et
                      </button>
                    </>
                  )}
                  <button type="button"
                    className="block font-semibold text-blue-700"
                    onClick={()=>connect(network)}
                  >
                    {a
                      ? "İzinleri yönet"
                      : info.available?.includes(network)
                        ? "Hesabı bağla"
                        : "Uygulama kurulumuna git"}
                  </button>
                </article>
              );
            })}
          </div>
          <p className="text-sm">
            Sunucu etkinse yenileme izinleri tarayıcıdan bağımsız kullanılır.
            Bağlantı kontrolü için “Kontrol et”i seçip isteği onaylayın. API
            kullanımı ücretli olabilir. Facebook ve Instagram aynı Meta
            bağlantısını kullanır. Yenileme izni verilirse erişim gerektiğinde
            yenilenir. İzin iptali veya süre sonu yeni onay gerektirebilir.
          </p>
          <details className={card}>
            <summary className="cursor-pointer font-semibold">
              Günlük kontrol sınırları
            </summary>
            {[
              "meta",
              "linkedin",
              "x",
              "tiktok",
              "youtube",
              "business",
              "pinterest",
            ].map((k) => (
              <form
                key={k}
                className="my-2 flex flex-wrap items-center gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run({
                    action: "socialLimit",
                    target: info.profile,
                    platform: k,
                    limit: Number(new FormData(e.currentTarget).get("limit")),
                  });
                }}
              >
                <label>
                  {k === "meta"
                    ? "Facebook ve Instagram"
                    : { ...channelNames, ...profileOnly }[k]}{" "}
                  <input
                    className="w-24 rounded border p-2"
                    type="number"
                    min="0"
                    max="1000000"
                    name="limit"
                    required
                    defaultValue={
                      accounts.find((a) => a.platform === k)?.limit || 0
                    }
                  />
                </label>
                <button className={secondary}>Kaydet</button>
              </form>
            ))}
            0 sınırsız kontrol anlamına gelir.
          </details>
        </>
      )}
      {tab === 1 && (
        <form
          className={card + " space-y-4"}
          onSubmit={async (e) => {
            e.preventDefault();
            const draft = {
              channel,
              text,
              planned: plan ? Date.parse(plan + "+03:00") : undefined,
              media: ["instagram", "tiktok"].includes(channel)
                ? media
                : undefined,
              title: channel === "youtube" ? title : undefined,
              visibility: channel === "youtube" ? privacy : undefined,
              campaign: campaign.trim() || undefined,
            };
            const items = Array.from({ length: repeat }, (_, i) => {
              const planned = draft.planned
                ? draft.planned + i * gap * 86400000
                : undefined;
              return [
                { ...draft, planned },
                ...copies.map(([channel, text]) => ({
                  channel,
                  text,
                  planned,
                  campaign: draft.campaign,
                })),
              ];
            }).flat();
            const post = editing
              ? { kind: "revise", ...editing, draft }
              : items.length > 1
                ? { kind: "batch", items }
                : { kind: "save", ...draft };
            if (await run({ action: "socialPost", post })) {
              recoveryId.current = undefined;
              saved.current = "";
              backup("");
              variant({});
              setEditing(undefined);
              setCampaign("");
              setRepeat(1);
              search("");
              edit("");
              name("");
              attach("");
              when("");
              go(3);
              filterBy("");
            }
          }}
        >
          <div className="rounded-xl bg-slate-50 p-4">
            <strong>{channelNames[channel]} · {profile?.label}</strong>
            <p className="mt-1">Kaydettiğiniz içerik onay kuyruğuna eklenir. Yayın ve zamanlama için hedef hesabı seçip ayrıca onay verin.</p>
            {!readyToPublish && <div className="mt-2 text-amber-900">
              Bu kanal için yayın hedefi bulunamadı. Taslak hazırlayabilirsiniz.
              <button type="button" className={secondary+" ml-2"} onClick={()=>connect(platform(channel))}>Bağlantı ve izinleri aç</button>
            </div>}
          </div>
          <details>
            <summary className="cursor-pointer">
              Şifreli kurtarma kopyaları ({info.recovery?.length ?? 0})
            </summary>
            <p>
              Yazmaya 5 saniye ara verince bir kopya saklanır. En son 5 kopyayı
              yeni taslak olarak açabilirsiniz. Tekrar ayarları ve video dosyası
              saklanmaz.
            </p>
            {info.recovery?.map((r) => (
              <div key={r.id} className="border-t py-2 break-words">
                <p>
                  {date(r.at)} · {channelNames[r.draft.channel]} ·{" "}
                  {r.draft.text.slice(0, 100)}
                </p>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => loadDraft(r.draft, undefined, r)}
                >
                  Kopyayı aç
                </button>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => {
                    if (
                      confirm("Yalnızca bu kurtarma kopyası kaldırılsın mı?")
                    ) {
                      if (recoveryId.current === r.id) {
                        saved.current = snapshot;
                        backup("");
                        recoveryId.current = undefined;
                      }
                      run({
                        action: "socialPost",
                        post: { kind: "discardRecovery", id: r.id },
                      });
                    }
                  }}
                >
                  Kopyayı kaldır
                </button>
              </div>
            ))}
          </details>
          <p role="status" className="text-xs">
            {backupNote}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Platform
              <select
                className={field}
                value={channel}
                onChange={(e) => {
                  if (copies.length && !confirm("Ek metinler temizlensin mi?"))
                    return;
                  variant({});
                  choose(e.target.value as Channel);
                  attach("");
                }}
              >
                {channels.map((n) => (
                  <option key={n} value={n}>
                    {channelNames[n]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Planlanan zaman · Türkiye saati · isteğe bağlı
              <input
                type="datetime-local"
                className={field}
                value={plan}
                onChange={(e) => when(e.target.value)}
              />
            </label>
          </div>
          <label className="block">
            Kampanya adı · isteğe bağlı
            <input
              className={field}
              value={campaign}
              maxLength={80}
              onChange={(e) => setCampaign(e.target.value)}
            />
          </label>
          {editing ? (
            <div className="flex flex-wrap items-center gap-3">
              <strong>Taslak düzenleniyor</strong>
              <button
                type="button"
                className={secondary}
                onClick={() => setEditing(undefined)}
              >
                Yeni kopya olarak devam et
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <label>
                Taslak sayısı
                <select
                  className={field}
                  value={repeat}
                  onChange={(e) => setRepeat(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              {repeat > 1 && (
                <label>
                  Tekrar aralığı
                  <select
                    className={field}
                    value={gap}
                    onChange={(e) => setGap(Number(e.target.value))}
                  >
                    {[1, 2, 3, 7, 14, 28].map((n) => (
                      <option key={n} value={n}>
                        {n} gün
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          {repeat > 1 && (
            <p>
              {plan
                ? "Son taslak · " +
                  date(
                    Date.parse(plan + "+03:00") + (repeat - 1) * gap * 86400000,
                  )
                : "İlk tarihi seçin."}{" "}
              Her taslak ayrı onay gerektirir.
            </p>
          )}
          {channel === "youtube" && (
            <>
              <label>
                Video başlığı
                <input
                  required
                  maxLength={100}
                  className={field}
                  value={title}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label>
                Görünürlük
                <select
                  value={privacy}
                  className={field}
                  onChange={(e) => visibility(e.target.value)}
                >
                  <option value="private">Gizli</option>
                  <option value="unlisted">Liste dışı</option>
                  <option value="public">Herkese açık</option>
                </select>
              </label>
            </>
          )}
          <label className="block">
            {channel === "tiktok"
              ? "TikTok için metin notu · uygulamada yapıştırın"
              : "Gönderi metni"}
            <textarea
              required
              rows={5}
              className={field}
              maxLength={maxText[channel]}
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <p>
            {text.length} / {maxText[channel]} karakter
          </p>
          {["instagram", "tiktok"].includes(channel) && (
            <label className="block">
              {channel === "instagram"
                ? "Herkese açık JPEG bağlantısı"
                : "TikTok tarafından doğrulanmış alan adındaki video bağlantısı"}
              <input
                className={field}
                type="url"
                required
                pattern="https://.*"
                value={media}
                onChange={(e) => attach(e.target.value)}
              />
            </label>
          )}
          {!editing && (
            <section className="space-y-2">
              <strong>Diğer platformlara ayrı metin hazırla</strong>
              <p className="text-xs">
                Metin kopyaları bağımsız taslaklar olarak saklanır. Görsel ve
                video aktarılmaz.
              </p>
              {(["x", "facebook", "linkedin"] as const)
                .filter((n) => n !== channel)
                .map((n) => (
                  <div key={n}>
                    <label>
                      <input
                        type="checkbox"
                        checked={variants[n] !== undefined}
                        onChange={(e) => {
                          const copy = { ...variants };
                          if (e.target.checked) copy[n] = text;
                          else delete copy[n];
                          variant(copy);
                        }}
                      />{" "}
                      {channelNames[n]}
                    </label>
                    {variants[n] !== undefined && (
                      <>
                        <textarea
                          className={field}
                          required
                          rows={3}
                          aria-label={channelNames[n] + " metni"}
                          value={variants[n]}
                          onChange={(e) =>
                            variant({ ...variants, [n]: e.target.value })
                          }
                        />
                        <p>
                          {variants[n].length} / {maxText[n]} karakter
                        </p>
                      </>
                    )}
                  </div>
                ))}
              {totalDrafts > 12 && (
                <p role="alert">
                  Tek işlemde en fazla 12 taslak kaydedilebilir.
                </p>
              )}
            </section>
          )}
          <p>
            Tarih eklemek paylaşımı başlatmaz. Onay kuyruğunda ayrıca zamanlama
            onayı verin. Sunucu, tarayıcı kapalıyken de onaylanan planları
            işler. 15 dakikadan fazla geciken içerik gönderilmez. YouTube için
            videoyu plan saatinden önce yükleyin.
          </p>
          <button
            className={primary}
            disabled={
              !text.trim() ||
              text.length > maxText[channel] ||
              totalDrafts > 12 ||
              copies.some(([n, t]) => !t.trim() || t.length > maxText[n]) ||
              (repeat > 1 && !plan)
            }
          >
            {editing
              ? "Değişiklikleri kaydet"
              : totalDrafts > 1
                ? totalDrafts + " taslak oluştur"
                : "Taslağı kaydet"}
          </button>
        </form>
      )}
      {tab >= 2 && tab <= 4 && (
        <>
          <select
            aria-label="Platform filtresi"
            className={field}
            value={filter}
            onChange={(e) => {
              filterBy(e.target.value);
              close();
            }}
          >
            <option value="">Tüm platformlar</option>
            {channels.map((n) => (
              <option key={n} value={n}>
                {channelNames[n]}
              </option>
            ))}
          </select>
          <input
            type="search"
            className={field}
            aria-label="İçerik ara"
            placeholder="Metin, başlık, kampanya, hesap veya kayıt numarası ara"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              close();
            }}
          />
          {tab === 4 && (
            <select
              className={field}
              aria-label="Gönderim durumu"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Tüm gönderim durumları</option>
              {Object.entries(names)
                .filter(([key]) => key !== "draft")
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          )}
          {tab === 2 && (
            <SocialCalendar
              rows={rows}
              onMove={(p, planned) => {
                if (
                  !busy &&
                  confirm(
                    "Taslak " +
                      date(planned) +
                      " tarihine taşınsın mı? Yayın yapılmaz.",
                  )
                ) {
                  close();
                  const { channel, text, title, media, visibility, campaign } =
                    p;
                  run({
                    action: "socialPost",
                    post: {
                      kind: "revise",
                      id: p.id,
                      revision: p.revision ?? p.id,
                      draft: {
                        channel,
                        text,
                        title,
                        media,
                        visibility,
                        campaign,
                        planned,
                      },
                    },
                  });
                }
              }}
            />
          )}
          {!rows.length && (
            <p className={card}>
              {query || filter || (tab === 4 && status)
                ? "Filtrelere uyan kayıt yok."
                : tab === 2
                  ? "Zaman belirlediğiniz taslaklar burada listelenir."
                  : tab === 3
                    ? "Onay bekleyen taslak yok."
                    : "Bu profilde henüz gönderim yok."}
            </p>
          )}
          {rows.map((p) => (
            <article
              id={"post-" + p.id}
              key={p.id}
              className={card + " space-y-3 break-words"}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <strong>
                  {channelNames[p.channel]} · {p.destination || profile?.label}
                </strong>
                <span>{names[p.status]}</span>
              </div>
              <p>
                {p.planned
                  ? "Plan · " + date(p.planned)
                  : "Kayıt · " + date(p.created)}{" "}
                {p.approved && " · Onay " + date(p.approved)}
              </p>
              {p.title && (
                <strong>
                  {p.title} · {p.visibility}
                </strong>
              )}
              <p className="whitespace-pre-wrap">{p.text}</p>
              {p.media && (
                <a
                  href={p.media}
                  target="_blank"
                  rel="noreferrer"
                  className="block text-blue-700 underline"
                >
                  Medyayı incele · {p.media}
                </a>
              )}
              {!!p.history?.length && (
                <details>
                  <summary className="cursor-pointer">
                    Onay ve işlem geçmişi ({p.history.length})
                  </summary>
                  {p.history.map((event, i) => (
                    <p key={i}>
                      {date(event.at)} · {event.action} {event.target}
                      {event.planned && " · Plan " + date(event.planned)}
                    </p>
                  ))}
                </details>
              )}
              {p.campaign && <p>Kampanya · {p.campaign}</p>}
              {!!p.versions?.length && (
                <details>
                  <summary className="cursor-pointer">
                    Önceki sürümler · en son 5
                  </summary>
                  {p.versions.map((v, i) => (
                    <div key={i} className="border-t py-2">
                      <p>
                        {date(v.at)} · {channelNames[v.channel]} · {v.title}{" "}
                        {v.campaign}
                      </p>
                      <p className="whitespace-pre-wrap">{v.text}</p>
                      {v.media && <p>{v.media}</p>}
                      <button
                        className={secondary}
                        onClick={() =>
                          loadDraft(v, p.status === "draft" ? p : undefined)
                        }
                      >
                        {p.status === "draft"
                          ? "Düzenleyiciye yükle"
                          : "Yeni taslağa kopyala"}
                      </button>
                    </div>
                  ))}
                </details>
              )}
              {p.remote && <p>Platform kayıt numarası · {p.remote}</p>}
              <div className="flex flex-wrap gap-2">
                {(p.status === "scheduled" || p.status === "blocked") && (
                  <>
                    <button
                      className={secondary}
                      onClick={() =>
                        run({
                          action: "socialPost",
                          post: { kind: "cancel", id: p.id },
                        })
                      }
                    >
                      Onayı geri çek ve taslağa dön
                    </button>
                    <span>
                      {p.status === "blocked"
                        ? "Yeniden onay gerekiyor."
                        : p.planned + 900000 < Date.now()
                          ? "Süre geçti. İptal edip yeni zaman seçin."
                          : "Sunucuda planlandı · tarayıcı kapatılabilir."}
                    </span>
                  </>
                )}
                {p.status === "draft" && (
                  <button
                    className={primary}
                    onClick={() => {
                      close();
                      select(p.id);
                    }}
                  >
                    İncele ve onayla
                  </button>
                )}
                {p.status === "draft" && (
                  <button className={secondary} onClick={() => loadDraft(p, p)}>
                    Taslağı düzenle
                  </button>
                )}
                <button className={secondary} onClick={() => loadDraft(p)}>
                  Kopyasını düzenle
                </button>
                <button
                  className={secondary}
                  onClick={() =>
                    navigator.clipboard.writeText(p.text).then(
                      () => show("Metin kopyalandı."),
                      () => show("Panoya erişilemedi."),
                    )
                  }
                >
                  Metni kopyala
                </button>
                <button
                  className="text-red-700"
                  onClick={() => {
                    if (
                      confirm(
                        "Yerel kayıt silinsin mi? Platformdaki yayın korunur.",
                      )
                    )
                      run({
                        action: "socialPost",
                        post: { kind: "remove", id: p.id },
                      });
                  }}
                >
                  Kaydı sil
                </button>
              </div>
              {active?.id === p.id && (
                <div className="space-y-3 rounded-xl bg-blue-50 p-4">
                  {!destinations.length ? (
                    <button type="button"
                      className="text-blue-800 underline"
                      onClick={()=>connect(platform(p.channel))}
                    >
                      Yayın iznini seçip hesabı bağlayın veya yeniden
                      yetkilendirin
                    </button>
                  ) : (
                    <>
                      <label>
                        Hedef hesap
                        <select
                          className={field}
                          value={target}
                          onChange={(e) => dest(e.target.value)}
                        >
                          <option value="">Hesabı seçin</option>
                          {destinations.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.label} · {d.id}
                            </option>
                          ))}
                        </select>
                      </label>
                      {p.channel === "youtube" && (
                        <>
                          <label>
                            MP4 · en fazla 256 MB
                            <input
                              type="file"
                              accept="video/mp4"
                              className={field}
                              onChange={(e) => setFile(e.target.files?.[0])}
                            />
                          </label>
                          {preview && (
                            <video
                              controls
                              className="max-h-64 max-w-full"
                              src={preview}
                            />
                          )}
                        </>
                      )}
                      <p>
                        {p.channel === "tiktok"
                          ? "Video TikTok gelen kutusuna aktarılır. Metni kopyalayıp TikTok’ta yayını tamamlayın."
                          : p.channel === "youtube"
                            ? "Yükleme hemen başlar. Sekmeyi kapatmayın. YouTube görünürlüğü ve işleme durumunu kontrol edin."
                            : "Bu içerik hemen herkese açık yayınlanacak."}
                      </p>
                      <button
                        disabled={
                          !destination || (p.channel === "youtube" && !file)
                        }
                        className={primary}
                        onClick={() => publish()}
                      >
                        {p.channel === "tiktok"
                          ? "Onayla ve gelen kutusuna aktar"
                          : p.channel === "youtube"
                            ? "Onayla ve yükle"
                            : "Onayla ve şimdi yayınla"}
                      </button>
                      {p.planned > Date.now() &&
                        (p.channel !== "youtube" ||
                          p.visibility === "public") && (
                          <div className="mt-3">
                            <p>
                              {p.channel === "youtube"
                                ? "Önce yüklemeyi tamamlayın. YouTube belirtilen saatte herkese açar. İptal için YouTube Studio kullanın."
                                : "Sunucu plan saatinde çalışır. 15 dakikadan fazla geciken içerik gönderilmez."}
                            </p>
                            <button
                              disabled={
                                !destination ||
                                (p.channel === "youtube" && !file)
                              }
                              className={secondary}
                              onClick={() => publish(true)}
                            >
                              Onayla ve zamanla · {date(p.planned)}
                            </button>
                          </div>
                        )}
                    </>
                  )}
                  <button className={secondary} onClick={close}>
                    Vazgeç
                  </button>
                </div>
              )}
            </article>
          ))}
        </>
      )}
      {(tab === 6 || tab === 7) && (
        <Listening client={client} watch={tab === 7} />
      )}
      {tab === 9 && (
        <SocialStudio client={client} transfer={(d) => loadDraft(d)} />
      )}
      {tab === 10 && <MediaEditor />}
      {tab === 8 && <WorkerPanel info={info} />}
      {tab === 5 && (
        <div className={card}>
          <ActivityReport info={info} />
          <h3 className="font-bold">Bu profilin kayıtları</h3>
          {channels.map((n) => (
            <div className="border-b py-3" key={n}>
              <strong>{channelNames[n]}</strong>
              <p>
                {
                  posts.filter((p) => p.channel === n && p.status === "draft")
                    .length
                }{" "}
                taslak ·{" "}
                {
                  posts.filter(
                    (p) => p.channel === n && p.status === "published",
                  ).length
                }{" "}
                doğrulanmış yayın ·{" "}
                {
                  posts.filter(
                    (p) =>
                      p.channel === n &&
                      ["inbox", "uploaded"].includes(p.status),
                  ).length
                }{" "}
                aktarım
              </p>
              <p>
                {accounts.find((a) => a.platform === n)?.metrics ||
                  "Platform istatistiği alınmadı."}
              </p>
            </div>
          ))}
          <p className="mt-3">
            Sayılar bu panelde tutulan kayıtlara dayanır. Aktarılan videoların
            yayın durumunu platformdan doğrulayın.
          </p>
        </div>
      )}
    </fieldset>
  );
}
