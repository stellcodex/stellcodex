"use client";
import AiWorkbench, { Voice } from "./AiWorkbench";
import { useState, useRef, useEffect } from "react";
import type { VaultClient } from "./ConnectionVault";
import { services, type Message } from "@/lib/admin/connections";
import { detectTask, tasks, type Entry, type Task } from "@/lib/admin/routing";
const field =
  "block mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2";
const primary =
  "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
const names = {
  drive: "Google Drive",
  business: "Google İşletme Profili",
  pinterest: "Pinterest",
  meta: "Facebook ve Instagram",
  youtube: "YouTube",
  x: "X",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
};
function Usage({ entry }: { entry: Entry }) {
  const { meter: m, policy: p } = entry;
  return (
    <div className="text-xs text-slate-600">
      {(
        [
          ["Bugün", m.day, p.daily],
          ["Bu ay", m.month, p.monthly],
        ] as const
      ).map(([title, c, limit]) => (
        <p key={title}>
          {title} · {c.requests}
          {limit ? "/" + limit : ""} istek ·{" "}
          {c.measured
            ? c.tokens.toLocaleString("tr-TR") +
              " token (" +
              c.measured +
              " ölçüm)"
            : "Token ölçülmedi"}{" "}
          ·{" "}
          {c.priced
            ? "≈ " + c.cost.toFixed(5) + " USD (" + c.priced + " ölçüm)"
            : "Maliyet yok veya bilinmiyor"}
        </p>
      ))}
      {m.quota && m.quota.reset > Date.now() && (
        <p>
          Sağlayıcının son bildirdiği kalan istek · {m.quota.remaining}/
          {m.quota.limit} · Yenilenme{" "}
          {new Date(m.quota.reset).toLocaleString("tr-TR")}
        </p>
      )}
      {m.blockedUntil > Date.now() && (
        <p>Beklemede · {new Date(m.blockedUntil).toLocaleString("tr-TR")}</p>
      )}
    </div>
  );
}
export default function AccountRouting({
  client,
  paused = false,
  accounts = false,
}: {
  client: VaultClient;
  paused?: boolean;
  accounts?: boolean;
}) {
  const { routes = [], identities = [] } = client.info;
  const [task, choose] = useState<Task | "auto">("auto"),
    [prompt, edit] = useState(""),
    [busy, wait] = useState(false),
    [note, show] = useState(""),
    [history, setHistory] = useState<Message[]>([]),
    [economy, setEconomy] = useState(false),
    [source, via] = useState("");
  const [before, setBefore] = useState(0);
  const [thread, pick] = useState(""),
    [revision, rev] = useState(0),
    [cloud, sync] = useState(true);
  const enabled = routes.filter((x) => x.policy.enabled);
  const messages: Message[] = [{ role: "user", content: prompt.trim() }];
  for (let i = history.length - 2; i >= 0 && messages.length < 11; i -= 2) {
    const pair = history.slice(i, i + 2);
    if (JSON.stringify([...pair, ...messages]).length > 108000) break;
    messages.unshift(...pair);
  }
  const [measurement, status] = useState("");
  const running = useRef(false);
  const lastDrive = useRef(0);
  const current = useRef({ client, busy });
  useEffect(() => {
    current.current = { client, busy };
  });
  async function refreshAccounts(manual = false) {
    if (running.current || current.current.busy) return;
    running.current = true;
    status("Hesaplar kontrol ediliyor…");
    try {
      const result = await current.current.client.call({
        action: "measure",
        manual,
      });
      status(result.notice || "");
      if (
        result.social?.drive &&
        (manual || Date.now() - lastDrive.current >= 3600000)
      ) {
        lastDrive.current = Date.now();
        try {
          await current.current.client.call({
            action: "socialCheck",
            network: "drive",
          });
        } catch (e) {
          status((result.notice || "") + " · Google Drive: " + e.message);
        }
      }
    } catch (e) {
      status("Kontrol başarısız. " + e.message);
    } finally {
      running.current = false;
    }
  }
  useEffect(() => {
    if (paused) return;
    let last = 0;
    const check = () => {
      if (
        document.visibilityState !== "visible" ||
        current.current.busy ||
        running.current ||
        Date.now() - last < 300000
      )
        return;
      last = Date.now();
      void refreshAccounts();
    };
    const start = setTimeout(check, 200),
      timer = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [paused]);
  function report() {
    const rows = routes.map(({ label, service, policy, meter }) => ({
      label,
      service,
      model: policy.model,
      usdPerMillion: policy.rate || null,
      dayLimit: policy.daily || null,
      monthLimit: policy.monthly || null,
      today: meter.day,
      month: meter.month,
      lastReportedWindow: meter.quota ?? null,
      lastBalanceOrKeyLimit: meter.balance ?? null,
    }));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              scope:
                "StellCodex UTC, tahmini USD, boş alanlar bilinmiyor veya sınırsız",
              rows,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "stell-kullanim.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function run(data: Record<string, unknown>) {
    wait(true);
    show("");
    if (data.action === "automatic") {
      via("");
    }
    try {
      const id = thread || crypto.randomUUID();
      const result = await client.call(
        data.action === "automatic" && cloud
          ? { ...data, thread: id, revision }
          : data,
      );
      if (result.revision) {
        pick(id);
        rev(result.revision);
      } else if (result.reply && cloud) sync(false);
      if (result.thread) {
        pick(result.thread.id);
        rev(result.thread.version);
        sync(true);
        setBefore(result.thread.before);
        setHistory(
          data.before
            ? [...result.thread.messages, ...history]
            : result.thread.messages,
        );
        if (data.before) return;
        edit("");
        via("");
        show("");
        return;
      }
      if (data.action === "deleteThread" && data.thread === thread) {
        setHistory([]);
        pick("");
        setBefore(0);
        rev(0);
      }

      if (result.attempts) via(result.attempts.join(" → "));
      if (result.reply) {
        setHistory([
          ...history,
          { role: "user", content: prompt.trim() },
          { role: "assistant", content: result.reply },
        ]);
        edit("");
      }
      show(result.notice ?? (result.reply ? "" : "Ayar kaydedildi."));
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <h2 className="text-base font-bold">
        Otomatik seçim · {enabled.length}/{routes.length} bağlantı
      </h2>
      <p>
        Standart seçimde önce iş için tercih ettiğiniz hesaplar, ardından
        önerilen servisler ve daha az kullanılan hesaplar seçilir.
      </p>
      <div hidden={accounts}>
        <AiWorkbench client={client} />
      </div>
      <div hidden={!accounts}>
      <p className="text-xs text-slate-600" role="status">
        {measurement} · Kasa açık ve sekme görünürken 5 dakikada bir kontrol
        edilir. Hizmet hesapları saatte bir doğrulanır.
      </p>
      <details open={accounts || undefined}>
        <summary className="cursor-pointer font-semibold text-blue-700">
          Hesaplar, kalan haklar ve maliyetler ({routes.length})
        </summary>
        <div className="my-3 flex flex-wrap gap-3">
          <button
            type="button"
            className={primary}
            onClick={() => refreshAccounts(true)}
          >
            Hesapları şimdi kontrol et
          </button>
          <button
            type="button"
            className="font-semibold text-blue-700"
            onClick={report}
          >
            Kullanım raporunu indir
          </button>
        </div>
        <p className="mb-3 text-xs">
          Raporda hesap adları ve son ölçümler bulunur. Anahtar ve sohbet
          içeriği eklenmez. Diğer sağlayıcıların faturaları kendi panellerinde
          görünür.
        </p>
        <p role="status">{note}</p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {routes.map((e) => {
            const { day, month, balance } = e.meter;
            const left = (limit: number, count: number) =>
              limit ? Math.max(0, limit - count) : "sınırsız";
            return (
              <article
                key={e.profile + e.service}
                className="rounded-lg border border-slate-200 p-3 text-sm"
              >
                <strong>
                  {services[e.service][0]} · {e.label}
                </strong>
                <p className="break-all">
                  {e.policy.model} · {e.policy.enabled ? "Otomatik" : "Manuel"}
                </p>
                <p>
                  Site hakkı · Bugün {left(e.policy.daily, day.requests)} · Bu
                  ay {left(e.policy.monthly, month.requests)}
                </p>
                {balance?.empty && <p className="font-semibold text-amber-800">Yetersiz bakiye</p>}
                <details><summary className="cursor-pointer py-2 text-blue-700">Kullanım ve bakiye</summary>
                <Usage entry={e} />
                <p>
                  {e.policy.rate
                    ? e.policy.rate + " USD / milyon token"
                    : "Birim fiyat girilmedi"}
                </p>
                {balance && (
                  <p>
                    {balance.text} ·{" "}
                    {new Date(balance.at).toLocaleString("tr-TR")}{" "}
                    {balance.empty &&
                      balance.at + 300000 > Date.now() &&
                      "· Yetersiz limit, 5 dakika beklemede"}
                  </p>
                )}
                {e.service === "deepseek" || e.service === "openrouter" ? (
                  <button
                    type="button"
                    className="font-semibold text-blue-700"
                    onClick={() =>
                      run({
                        action: "balance",
                        target: e.profile,
                        service: e.service,
                      })
                    }
                  >
                    {e.service === "deepseek"
                      ? "Bakiyeyi sorgula"
                      : "Anahtar limitini sorgula"}
                  </button>
                ) : (
                  <p>Sağlayıcı bakiyesi okunmuyor.</p>
                )}
                </details>
              </article>
            );
          })}
        </div>
      </details>
      <details>
        <summary className="cursor-pointer text-blue-700">
          API özellikleri ve tarifeler
        </summary>
        <p>
          Bağlantı kartlarında anahtar doğrulama, model listeleme ve manuel
          metin sohbeti kullanılabilir. Otomatik sohbette iş seçimi, yedek
          sağlayıcı, istek sınırları, bildirilen tokenlar ve tahmini maliyet
          izlenir.
        </p>
        <p>
          Belge, web, Python ve görsel araçları OpenAI, video ise Gemini
          hesabını kullanır. Dikte ve sesli okuma tarayıcıya bağlıdır. Vektör
          işlemleri ayrı bir entegrasyon gerektirir.
        </p>
        {Array.from(new Set(routes.map((e) => e.service))).map((id) => (
          <p key={id}>
            {services[id][0]} ·{" "}
            <a
              className="text-blue-700 underline"
              target="_blank"
              rel="noreferrer"
              href={
                {
                  openai: "https://platform.openai.com/docs/pricing",
                  gemini: "https://ai.google.dev/gemini-api/docs/pricing",
                  deepseek: "https://api-docs.deepseek.com/quick_start/pricing",
                  openrouter: "https://openrouter.ai/models",
                  qwen: "https://www.alibabacloud.com/help/en/model-studio/model-pricing",
                  groq: "https://groq.com/pricing",
                  mistral: "https://mistral.ai/pricing",
                  anthropic: "https://www.anthropic.com/pricing",
                  xai: "https://docs.x.ai/docs/models",
                }[id]
              }
            >
              Model ve fiyat bilgisi ↗
            </a>
          </p>
        ))}
      </details>
      <details open={(routes.length > 0 && !enabled.length) || undefined}>
        <summary className="cursor-pointer font-semibold text-blue-700">
          Gelişmiş ayarlar ve kullanım
        </summary>
        <p className="my-2 text-xs text-slate-600">
          Sınırlar bu kasadan gönderilen sohbet denemeleri içindir. Gün ve ay
          UTC ile yenilenir. 0 sınır koymaz. Sağlayıcı bakiyesi ayrı olabilir.
          Maliyet için milyon token başına ortalama USD fiyatını girin. Sadece
          bildirilen tokenlar sayılır.
        </p>
        {!routes.length && (
          <p>Önce aşağıdan bir yapay zekâ servisi bağlayın.</p>
        )}
        {routes.map((e) => (
          <details
            key={e.profile + e.service + JSON.stringify(e.policy)}
            className="border-t py-3"
          >
            <summary className="cursor-pointer font-semibold">
              {services[e.service][0]} · {e.label} ·{" "}
              {e.policy.enabled ? "Otomatik" : "Manuel"} ·{" "}
              {e.meter.day.requests} istek bugün · Düzenle
            </summary>
            <Usage entry={e} />
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                void run({
                  action: "setPolicy",
                  service: e.service,
                  target: e.profile,
                  policy: {
                    enabled: f.has("enabled"),
                    model: String(f.get("model")).trim(),
                    preferred: f.getAll("preferred"),
                    daily: Number(f.get("daily")),
                    monthly: Number(f.get("monthly")),
                    rate: Number(f.get("rate")),
                  },
                });
              }}
            >
              <label className="block font-semibold">
                <input
                  type="checkbox"
                  style={{ width: 18, height: 18 }}
                  name="enabled"
                  defaultChecked={e.policy.enabled}
                />{" "}
                Otomatik seçimde bu hesaba mesaj gönderilebilir
              </label>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label>
                  Model
                  <input
                    className={field}
                    name="model"
                    required
                    maxLength={180}
                    defaultValue={e.policy.model}
                  />
                </label>
                {(["daily", "monthly", "rate"] as const).map((key, i) => (
                  <label key={key}>
                    {["Günlük istek", "Aylık istek", "USD / milyon token"][i]}
                    <input
                      className={field}
                      type="number"
                      min={0}
                      step={i === 2 ? "any" : 1}
                      name={key}
                      defaultValue={e.policy[key]}
                    />
                  </label>
                ))}
              </div>
              <p>Öncelik verilecek işler</p>
              <div className="flex flex-wrap gap-3">
                {Object.entries(tasks).map(([k, v]) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      style={{ width: 18, height: 18 }}
                      name="preferred"
                      value={k}
                      defaultChecked={e.policy.preferred.includes(k as Task)}
                    />{" "}
                    {v}
                  </label>
                ))}
              </div>
              <button className={primary}>Tercihleri kaydet</button>
            </form>
          </details>
        ))}
      </details>
      </div>
      <details hidden={accounts}>
        <summary className="cursor-pointer font-semibold text-blue-700">
          Şifreli sohbet arşivi ({client.info.threads?.length || 0})
        </summary>
        {client.info.threads?.map((t) => (
          <div key={t.id} className="flex justify-between gap-2 border-b py-2">
            <button
              className="truncate text-left"
              onClick={() => {
                if (
                  (!prompt && !(!cloud && history.length)) ||
                  confirm("Kaydedilmemiş içerik kapatılsın mı?")
                )
                  run({ action: "openThread", thread: t.id });
              }}
            >
              {t.id === thread ? "● " : ""}
              {t.title}
            </button>
            <button
              className="text-red-700"
              onClick={() => {
                if (confirm("Bu sohbet arşivden silinsin mi?"))
                  run({
                    action: "deleteThread",
                    thread: t.id,
                    revision: t.version,
                  });
              }}
            >
              Sil
            </button>
          </div>
        ))}
      </details>
      {enabled.length > 0 && !accounts && (
        <>
          <label className="block">
            <input
              type="checkbox"
              checked={economy}
              onChange={(e) => setEconomy(e.target.checked)}
            />{" "}
            Ekonomik seçim · En düşük kayıtlı fiyat iş tercihinden önce gelir.
            Fiyatı bilinmeyenler son sırada.
          </label>
          {before > 0 && (
            <button
              className="text-blue-700"
              onClick={() =>
                run({ action: "openThread", thread, revision, before })
              }
            >
              Önceki mesajları yükle
            </button>
          )}
          {history.map((m, i) => (
            <div
              key={i}
              className="whitespace-pre-wrap break-words rounded-lg bg-blue-50 p-3"
            >
              <strong>{m.role === "user" ? "Siz" : "Asistan"}</strong>
              <p>{m.content}</p>
            </div>
          ))}
          <button
            type="button"
            className="text-blue-700"
            onClick={() => {
              pick("");
              setBefore(0);
              rev(0);
              sync(true);
              setHistory([]);
              edit("");
              via("");
              show("");
            }}
          >
            Yeni sohbet
          </button>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              className="text-blue-700 disabled:opacity-50"
              type="button"
              disabled={!history.length}
              onClick={async () => {
                wait(true);
                try {
                  const chunks = [history];
                  let index = before;
                  while (index > 0) {
                    const page = (
                      await client.call({
                        action: "openThread",
                        thread,
                        revision,
                        before: index,
                      })
                    ).thread;
                    if (!page || page.before >= index)
                      throw Error("Arşiv okunamadı.");
                    chunks.unshift(page.messages);
                    index = page.before;
                  }
                  const link = document.createElement("a");
                  link.href = URL.createObjectURL(
                    new Blob([JSON.stringify(chunks.flat())], {
                      type: "application/json",
                    }),
                  );
                  link.download = "stell-sohbet-" + Date.now() + ".json";
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                } catch (e) {
                  show(e.message);
                } finally {
                  wait(false);
                }
              }}
            >
              Sohbeti indir (şifresiz JSON)
            </button>
            <label>
              Stell sohbeti aç
              <input
                type="file"
                accept=".json"
                disabled={!!history.length || !!prompt}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  wait(true);
                  try {
                    if (file.size > 16000000) throw Error();
                    const list = JSON.parse(await file.text());
                    if (
                      !Array.isArray(list) ||
                      !list.length ||
                      list.length % 2 ||
                      list.length > 20000 ||
                      !list.every(
                        (m, i) =>
                          m?.role === (i % 2 ? "assistant" : "user") &&
                          typeof m.content === "string" &&
                          m.content.trim() &&
                          m.content.length <= 32000,
                      )
                    )
                      throw Error();
                    sync(false);
                    setHistory(
                      list.map(({ role, content }) => ({ role, content })),
                    );
                    show(
                      "Sohbet açıldı. Göndermeden önce içeriği kontrol edin.",
                    );
                  } catch {
                    show(
                      "Geçersiz Stell sohbeti veya dosya çok büyük (16 MB).",
                    );
                  } finally {
                    wait(false);
                  }
                }}
              />
            </label>
            <p>
              Dosya açmak için önce yeni sohbet başlatın. İndirdiğiniz dosyayı
              güvenli bir yerde saklayın.
            </p>
          </div>
          <label className="block">
            İş türü
            <select
              className={field}
              value={task}
              onChange={(e) => choose(e.target.value as Task | "auto")}
            >
              <option value="auto">Mesajdan belirle</option>
              {Object.entries(tasks).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Mesajınız
            <textarea
              className={field}
              rows={3}
              value={prompt}
              maxLength={32000}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <Voice edit={edit} reply={history.at(-1)?.content} />
          <label className="block">
            <input
              type="checkbox"
              disabled={!!history.length}
              checked={cloud}
              onChange={(e) => sync(e.target.checked)}
            />{" "}
            Şifreli kasaya kaydet
          </label>
          <p className="text-xs text-slate-600">
            {cloud
              ? "Otomatik sohbet şifreli arşive kaydedilir."
              : "Bu sohbet yalnızca açık panelde tutulur."}{" "}
            Son {Math.floor(messages.length / 2)} soru ve yanıt (en fazla 5
            çift) ile mesajınız kota veya hizmet hatasında en fazla üç farklı
            sağlayıcıya gönderilebilir. Ücret oluşabilir. İzin verilenler ·{" "}
            {enabled
              .map((e) => services[e.service][0] + " (" + e.label + ")")
              .join(", ")}
          </p>
          <button
            className={primary}
            disabled={!prompt.trim()}
            onClick={() =>
              run({
                action: "automatic",
                task: task === "auto" ? detectTask(prompt) : task,
                messages,
                economy,
              })
            }
          >
            Gönder
          </button>
          {source && <p className="break-words text-xs">{source}</p>}
        </>
      )}
      <details hidden={!accounts}>
        <summary className="cursor-pointer font-semibold text-blue-700">
          Sosyal hesaplar ve günlük kontrol sınırları
        </summary>
        <p className="my-2">
          Sıradaki kontrol, izni geçerli olan ve bugün en az kontrol edilen
          profili okur. Etkin hesabı değiştirmez ve paylaşım yapmaz. 0
          sınırsızdır.
        </p>
        {Object.entries(names).map(([platform, name]) => {
          const accounts = identities.flatMap((p) =>
            p.accounts
              .filter((a) => a.platform === platform)
              .map((a) => ({ ...a, id: p.id, label: p.label })),
          );
          return (
            <div key={platform} className="border-t py-2">
              <strong>
                {name} · {accounts.length} hesap
              </strong>
              {accounts.map((a) => (
                <form
                  className="my-2 flex flex-wrap items-center gap-2"
                  key={a.id}
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void run({
                      action: "socialLimit",
                      target: a.id,
                      platform,
                      limit: Number(
                        new FormData(ev.currentTarget).get("limit"),
                      ),
                    });
                  }}
                >
                  <span>
                    {a.label} ·{" "}
                    {a.expires <= Date.now()
                      ? "İzin süresi doldu"
                      : a.used + " kontrol"}
                  </span>
                  <label>
                    Günlük sınır{" "}
                    <input
                      type="number"
                      name="limit"
                      className="w-20 rounded border p-1"
                      min={0}
                      max={1000000}
                      defaultValue={a.limit}
                    />
                  </label>
                  <button className="text-blue-700">Kaydet</button>
                </form>
              ))}
              {!!accounts.length && (
                <button
                  className={primary}
                  onClick={() => run({ action: "checkNext", platform })}
                >
                  Sıradaki hesabı kontrol et
                </button>
              )}
            </div>
          );
        })}
      </details>
      <p role="status" className="text-blue-800">
        {busy ? "İşleniyor…" : note}
      </p>
    </fieldset>
  );
}
