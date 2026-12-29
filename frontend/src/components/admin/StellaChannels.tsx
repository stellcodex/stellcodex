"use client";
import { useEffect, useState } from "react";
import {
  labels,
  type Right,
  type Person,
  type State,
  type Item,
} from "@/lib/stella";
const button =
  "rounded-lg bg-blue-700 px-4 py-2 text-sm text-white disabled:opacity-40";
const field = "w-full rounded-lg border border-slate-300 p-2 text-sm";
async function call(action: string, body: object = {}) {
  const r = await fetch("/stella/control", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }),
  });
  if (!r.ok) throw Error();
  return r.json();
}
const blank: Person = {
  name: "",
  id: "",
  phone: "",
  user: "",
  rights: [],
  consent: false,
};
function Messages({
  items,
  people = [],
}: {
  items: Item[];
  people?: Person[];
}) {
  return (
    <div className="max-h-80 space-y-2 overflow-auto">
      {items.map((m, i) => (
        <article
          key={i}
          className="break-words rounded-lg bg-slate-50 p-3 text-sm"
        >
          <small>
            {people.find((p) => p.id === m.person)?.name} · {m.channel} ·{" "}
            {new Date(m.time).toLocaleString("tr")}
          </small>
          <p>{m.text}</p>
          <p className="text-blue-800">{m.reply}</p>
        </article>
      ))}
    </div>
  );
}
export function StellaChannels({
  users = [],
}: {
  users?: { id: string; email?: string | null }[];
}) {
  const [s, set] = useState<State>(),
    [p, edit] = useState(blank),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  async function load(action = "state") {
    lock(true);
    say("");
    try {
      if (action === "invite") {
        if (
          !confirm(
            p.name +
              " için kayıtlı numaraya onaylı WhatsApp şablonu gönderilsin mi?",
          )
        )
          return;
        await call(action, { version: s?.version, id: p.id });
      }
      if (action === "save")
        await call(action, { version: s?.version, person: p });
      const data: State = await call("state");
      set(data);
      edit(
        data.people.find((v) =>
          p.id
            ? v.id === p.id
            : (p.phone && v.phone === p.phone) || (p.user && v.user === p.user),
        ) ?? blank,
      );
      say(
        action === "save"
          ? "İzinler kaydedildi."
          : action === "invite"
            ? "Meta daveti kabul etti."
            : "",
      );
    } catch {
      say(
        action === "invite"
          ? "Gönderim doğrulanamadı. Tekrar göndermeden önce geçmişi kontrol edin."
          : "Kayıt doğrulanamadı. Bağlantıyı, hesabı ve numarayı kontrol edip yenileyin.",
      );
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    let active = true;
    call("state")
      .then((state) => { if (active) set(state); })
      .catch(() => { if (active) say("Bağlantı doğrulanamadı. Yeniden deneyin."); });
    return () => { active = false; };
  }, []);
  function change(k: Right, on: boolean) {
    const rights = p.rights.filter(
      (v) => v !== k && (k !== "whatsapp" || on || v !== "outbound"),
    );
    if (on) rights.push(k);
    edit({ ...p, rights });
  }
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4 text-slate-900">
      <h2 className="font-bold">Stella AI · Sohbet ve kanal izinleri</h2>
      <button className={button} disabled={busy} onClick={() => load()}>
        Yenile
      </button>
      <span role="status" className="ml-3 text-sm">
        {msg}
      </span>
      {s && (
        <>
          <p className="text-sm">
            {s.ready
              ? "WhatsApp ayarları mevcut. Teslimat ayrıca doğrulanmalı."
              : "WhatsApp kapalı. Meta bağlantı ayarları eksik."}
          </p>
          <fieldset disabled={busy} className="space-y-3">
            <select
              className={field}
              aria-label="Kişi seç"
              value={p.id}
              onChange={(e) =>
                edit(s.people.find((v) => v.id === e.target.value) ?? blank)
              }
            >
              <option value="">+ Kişi ekle</option>
              {s.people.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.phone || v.user}
                </option>
              ))}
            </select>
            <div className="grid gap-3 md:grid-cols-3">
              <label>
                Ad veya bölüm
                <input
                  className={field}
                  maxLength={80}
                  value={p.name}
                  onChange={(e) => edit({ ...p, name: e.target.value })}
                />
              </label>
              <label>
                Site hesabı
                <select
                  className={field}
                  disabled={!!s.people.find((v) => v.id === p.id)?.user}
                  value={p.user}
                  onChange={(e) => edit({ ...p, user: e.target.value })}
                >
                  <option value="">Hesap yok</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.email || u.id}
                    </option>
                  ))}
                  {p.user && !users.some((u) => u.id === p.user) && (
                    <option value={p.user}>{p.user}</option>
                  )}
                </select>
              </label>
              <label>
                WhatsApp numarası
                <input
                  className={field}
                  disabled={!!s.people.find((v) => v.id === p.id)?.phone}
                  placeholder="90…"
                  maxLength={15}
                  inputMode="numeric"
                  value={p.phone}
                  onChange={(e) =>
                    edit({
                      ...p,
                      phone: e.target.value.replace(/\D/g, ""),
                      consent: false,
                    })
                  }
                />
              </label>
            </div>
            <label className="block">
              <input
                type="checkbox"
                checked={p.consent}
                disabled={!p.phone}
                onChange={(e) =>
                  edit({
                    ...p,
                    consent: e.target.checked,
                    rights: p.rights.filter((k) => k !== "outbound"),
                  })
                }
              />{" "}
              Kişinin dış mesaj iznini doğruladım
            </label>
            <div className="grid gap-2 md:grid-cols-3">
              {(Object.keys(labels) as Right[]).map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={p.rights.includes(k)}
                    disabled={
                      k === "outbound" &&
                      (!p.consent || !p.rights.includes("whatsapp"))
                    }
                    onChange={(e) => change(k, e.target.checked)}
                  />{" "}
                  {labels[k]}
                </label>
              ))}
            </div>
            <p className="text-sm text-slate-600">
              Konu izinleri yalnızca rehber yanıtları açar. Özel dosyalar,
              yönetici sohbetleri ve şirket verileri paylaşılmaz. Bir numarayı
              başka bir kişiye devretmeyin.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                disabled={!p.name.trim() || (!p.phone && !p.user)}
                onClick={() => load("save")}
              >
                Kaydet
              </button>
              <button
                type="button"
                className={button}
                onClick={() => edit({ ...p, rights: [], consent: false })}
              >
                Tüm izinleri temizle
              </button>
              <button
                className={button}
                disabled={
                  !s.inviteReady ||
                  !p.id ||
                  !p.rights.includes("outbound") ||
                  JSON.stringify(p) !==
                    JSON.stringify(s.people.find((v) => v.id === p.id))
                }
                onClick={() => load("invite")}
              >
                WhatsApp daveti gönder
              </button>
            </div>
          </fieldset>
          <h3 className="font-semibold">
            Uygulama ve WhatsApp · Son 100 mesaj
          </h3>
          <Messages items={s.messages} people={s.people} />
        </>
      )}
    </section>
  );
}
export function StellaHelp() {
  const [data, set] = useState<{ rights: Right[]; messages: Item[] }>(),
    [text, edit] = useState(""),
    [error, warn] = useState(false);
  useEffect(() => {
    call("mine")
      .then(set)
      .catch(() => set(undefined));
  }, []);
  if (error) return <p role="alert">Sohbet erişimi doğrulanamadı.</p>;
  if (!data) return null;
  async function send(value: string) {
    try {
      set(await call("chat", { text: value }));
      edit("");
    } catch {
      set(undefined);
      warn(true);
    }
  }
  return (
    <details className="m-4 space-y-3 rounded-xl border bg-white p-4 text-slate-900">
      <summary className="cursor-pointer font-bold">
        Stella AI · Uygulama rehberi
      </summary>
      <p className="text-sm">
        Konu seçin. Bu görüşme yönetici tarafından görülebilir.
      </p>
      <div className="flex flex-wrap gap-2">
        {data.rights.map((k) => (
          <button key={k} className={button} onClick={() => send(labels[k])}>
            {labels[k]}
          </button>
        ))}
      </div>
      <Messages items={[...data.messages].reverse()} />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          className={field}
          aria-label="Mesaj"
          placeholder="Konu yazın"
          maxLength={1500}
          required
          value={text}
          onChange={(e) => edit(e.target.value)}
        />
        <button className={button}>Gönder</button>
      </form>
    </details>
  );
}
