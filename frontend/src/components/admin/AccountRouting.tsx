"use client";
import { useState } from "react";
import type { VaultClient } from "./ConnectionVault";
import { services } from "@/lib/admin/connections";
import { detectTask, tasks, type Entry, type Task } from "@/lib/admin/routing";
const field =
  "block mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2";
const primary =
  "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
const names = {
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
export default function AccountRouting({ client }: { client: VaultClient }) {
  const { routes = [], identities = [] } = client.info;
  const [task, choose] = useState<Task | "auto">("auto"),
    [prompt, edit] = useState(""),
    [busy, wait] = useState(false),
    [note, show] = useState(""),
    [reply, answer] = useState(""),
    [source, via] = useState("");
  const enabled = routes.filter((x) => x.policy.enabled);
  async function run(data: Record<string, unknown>) {
    wait(true);
    show("");
    if (data.action === "automatic") {
      answer("");
      via("");
    }
    try {
      const result = await client.call(data);
      if (result.attempts) via(result.attempts.join(" → "));
      if (result.reply) answer(result.reply);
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
        Önce iş için tercih ettiğiniz hesaplar, ardından önerilen servisler ve
        daha az kullanılan hesaplar seçilir.
      </p>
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
      {enabled.length > 0 && (
        <>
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
          <p className="text-xs text-slate-600">
            Mesajınız kota veya hizmet hatasında en fazla üç farklı sağlayıcıya
            gönderilebilir. Ücret oluşabilir. İzin verilenler ·{" "}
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
                messages: [{ role: "user", content: prompt.trim() }],
              })
            }
          >
            Gönder
          </button>
          {source && <p className="break-words text-xs">{source}</p>}
          {reply && (
            <p className="whitespace-pre-wrap break-words rounded-lg bg-blue-50 p-3">
              {reply}
            </p>
          )}
        </>
      )}
      <details>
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
