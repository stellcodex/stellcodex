"use client";
import ConnectionVault, { type VaultClient, type VaultSession } from "./ConnectionVault";
import { useState } from "react";
import {
  ids,
  services,
  type Service,
  type Message,
} from "@/lib/admin/connections";
import { sendOwnerStellMessage } from "@/lib/api/admin";

type Provider = Service | "stell";
const label = (id: Provider) => (id === "stell" ? "Stell AI" : services[id][0]);
const input =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal text-slate-900";
const button =
  "rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-45";
const channels = [
  "Sohbet",
  "Instagram",
  "Facebook",
  "LinkedIn",
  "X",
  "TikTok",
  "YouTube",
];

export default function Connections({
  accounts = false,
  socialMode = false,
  aiMode, manage, onSession,
}: {
  accounts?: boolean;
  socialMode?: boolean;
  aiMode: boolean;
  manage: () => void;
  onSession?: (session: VaultSession | null) => void;
}) {
  return (
    <ConnectionVault aiMode={aiMode} manage={manage} accounts={accounts} socialMode={socialMode} onSession={onSession}>
      {(client) => <Providers client={client} />}
    </ConnectionVault>
  );
}
function Providers({ client }: { client?: VaultClient }) {
  const [selected, select] = useState<Provider>();
  const [connected, set] = useState<Partial<Record<Provider, boolean>>>({});
  const all: Provider[] = ["stell", ...ids];
  return (
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-3">

      {!client && (
        <p className="text-slate-600">Kalıcı bağlantılar için kasayı açın.</p>
      )}
      <div className="grid items-start gap-x-6 lg:grid-cols-2">
      {all.map((id) => {
        const ready =
          id === "stell" ||
          !!connected[id] ||
          client?.info.saved.some((x) => x === id);
        const open = selected === id;
        return (
          <div key={id} className={open?"min-w-0 lg:col-span-2":"min-w-0 border-t border-slate-100"}>
            <button
              type="button"
              className="flex w-full items-center gap-3 py-3 text-left hover:bg-slate-50"
              aria-expanded={open}
              onClick={() => select(open ? undefined : id)}
            >
              <span
                aria-hidden
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 font-bold text-slate-700"
              >
                {label(id).slice(0, 2)}
              </span>
              <span className="min-w-0 flex-1 font-semibold">
                {label(id)}
                <span
                  className={
                    "block text-xs font-normal " +
                    (ready ? "text-emerald-700" : "text-slate-500")
                  }
                >
                  {id === "stell"
                    ? "Yerleşik"
                    : ready
                      ? "Bağlı"
                      : client
                        ? "Bağlı değil · API anahtarı"
                        : "Geçici kullanım"}
                </span>
              </span>
              <span
                className={
                  open || ready
                    ? "rounded-lg border px-3 py-2 text-blue-700"
                    : button
                }
              >
                {open ? "Kapat" : ready ? "Aç" : client ? "Bağla" : "Dene"}
              </span>
            </button>
            <div hidden={!open}>
              <ProviderPanel
                client={client}
                id={id}
                ready={!!ready}
                change={(value) => set((old) => ({ ...old, [id]: value }))}
              />
            </div>
          </div>
        );
      })}</div>
    </section>
  );
}
function ProviderPanel({
  client,
  id,
  ready,
  change,
}: {
  client?: VaultClient;
  id: Provider;
  ready: boolean;
  change: (v: boolean) => void;
}) {
  const persisted = client?.info.saved.some((x) => x === id);
  const config = id === "stell" ? null : services[id];
  const [key, setKey] = useState("");
  const [models, list] = useState<string[]>([]);
  const [model, choose] = useState<string>(config?.[2] ?? "");
  const [channel, target] = useState(channels[0]);
  const [prompt, edit] = useState("");
  const [balanceFallback, allowBackup] = useState(true);
  const [sources, setSources] = useState<Record<number,string>>({});
  const [history, save] = useState<Message[]>([]);
  const [session, remember] = useState<string>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [verified, verify] = useState(false);
  const [copied, copy] = useState(false);
  function reset() {
    save([]);
    setSources({});
    remember(undefined);
    verify(false);
    warn("");
    copy(false);
  }
  async function run(test: boolean) {
    wait(true);
    verify(false);
    warn("");
    copy(false);
    try {
      const text =
        channel === channels[0]
          ? prompt.trim()
          : channel +
            " için yayıma hazır Türkçe bir sosyal medya taslağı yaz. Yalnızca taslak metnini döndür. Konu ve talimatlar\n" +
            prompt.trim();
      const messages: Message[] = [
        ...history.slice(-10),
        { role: "user", content: text },
      ];
      if (id === "stell") {
        const result = await sendOwnerStellMessage(text, session);
        remember(result.session_id);
        save([...messages, { role: "assistant", content: result.reply }]);
        edit("");
        return;
      }
      const request = {
        service: id,
        ...(test
          ? { action: "models" }
          : { action: "chat", model: model.trim(), messages, ...(client && id==="deepseek" ? {balanceFallback} : {}) }),
      };
      let data;
      if (client) {
        data = await client.call(
          test && !persisted
            ? { service: id, action: "save", key: key.trim() }
            : request,
        );
        setKey("");
      } else {
        const res = await fetch("/owner-connections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...request, key: key.trim() }),
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok || data.error)
          throw Error(
            data.error || "Anahtarı, modeli ve oturumu kontrol edin.",
          );
      }
      if (test) {
        list(data.models);
        verify(true);
        change(true);
      } else {
        const answerSource = data.attempts?.at(-1) || label(id);
        setSources(old => {
          const next: Record<number,string> = {};
          const offset = Math.max(0,history.length-10);
          messages.forEach((_,i)=>{if(old[i+offset]) next[i]=old[i+offset]});
          next[messages.length] = answerSource;
          return next;
        });
        save([...messages, { role: "assistant", content: data.reply }]);
        edit("");
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : "İstek başarısız.");
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">{label(id)}</h2>
          {config ? (
            <a
              className="font-semibold text-blue-700"
              href={config[1]}
              target="_blank"
              rel="noreferrer"
            >
              API anahtarı al ↗
            </a>
          ) : (
            <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">
              Ek anahtar gerekmez
            </span>
          )}
        </div>
        {config ? (
          <>
            <p className="text-slate-600">
              {client
                ? "Sağlayıcınızdan aldığınız API anahtarını girin. Anahtar doğrulanınca kasaya şifreli kaydedilir."
                : "Geçici bağlantı. Kalıcı kayıt için önce kasayı açın."}{" "}
              İstekler StellCodex sunucusu üzerinden {label(id)} servisine
              gider.
            </p>
            {ready ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-700">
                    {verified
                      ? "Bağlantı doğrulandı"
                      : persisted
                        ? "Şifreli kayıt"
                        : "Anahtar doğrulandı"}
                  </span>
                  {persisted && (
                    <button className="text-blue-700" onClick={() => run(true)}>
                      Bağlantıyı test et
                    </button>
                  )}
                  <button
                    className="text-red-700"
                    onClick={async () => {
                      if (persisted) {
                        if (
                          !confirm(label(id) + " anahtarı kasadan silinsin mi?")
                        )
                          return;
                        wait(true);
                        try {
                          await client.call({ action: "remove", service: id });
                        } catch (e) {
                          warn(e.message);
                          return;
                        } finally {
                          wait(false);
                        }
                      }
                      setKey("");
                      change(false);
                      list([]);
                      edit("");
                      choose(config[2]);
                      reset();
                    }}
                  >
                    {persisted ? "Kasadan sil" : "Bağlantıyı kes"}
                  </button>
                </div>
                <label className="block font-semibold">
                  Sohbet modeli
                  <input
                    list={"models-" + id}
                    className={input}
                    value={model}
                    onChange={(e) => {
                      choose(e.target.value);
                      reset();
                    }}
                  />
                  <datalist id={"models-" + id}>
                    {models.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </label>
                <p className="text-xs text-slate-600">
                  Hesabınıza açık bir metin modeli seçin veya kimliğini yazın.
                  Kullanım sağlayıcınız tarafından ücretlendirilebilir.
                </p>
              </>
            ) : (
              <>
                <label className="block font-semibold">
                  API anahtarı
                  <input
                    value={key}
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={1024}
                    className={input}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder="Anahtarınızı buraya yapıştırın"
                  />
                </label>
                <button
                  className={button}
                  disabled={key.trim().length < 8}
                  onClick={() => run(true)}
                >
                  {client ? "Doğrula ve bağla" : "Bağlantıyı test et"}
                </button>
              </>
            )}
          </>
        ) : (
          <p>
            Mevcut Stell AI bağlantısıyla sohbet edin veya sosyal medya içeriği
            hazırlayın.
          </p>
        )}
      </div>
      {(!config || ready) && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-base font-bold">İçerik çalışma alanı</h3>
            <button
              className="font-semibold text-blue-700"
              onClick={() => {
                edit("");
                reset();
              }}
            >
              Yeni sohbet
            </button>
          </div>
          <label className="block font-semibold">
            Kullanım
            <select
              className={input}
              value={channel}
              onChange={(e) => {
                target(e.target.value);
                reset();
              }}
            >
              {channels.map((c) => (
                <option key={c} value={c}>
                  {c === channels[0] ? c : c + " taslağı"}
                </option>
              ))}
            </select>
          </label>
          {history.map((m, i) => (
            <div
              key={i}
              className={
                "whitespace-pre-wrap break-words rounded-lg p-3 " +
                (m.role === "user" ? "bg-blue-50" : "bg-slate-100")
              }
            >
              <strong className="mb-1 block">
                {m.role === "user" ? "Siz" : sources[i] || label(id)}
              </strong>
              {m.content}
            </div>
          ))}
          {history.length > 0 && (
            <button
              className="font-semibold text-blue-700"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(history.at(-1)!.content);
                  copy(true);
                } catch {
                  warn("Kopyalamak için metni seçin.");
                }
              }}
            >
              {copied ? "Kopyalandı" : "Son yanıtı kopyala"}
            </button>
          )}
          <label className="block font-semibold">
            Mesaj veya konu
            <textarea
              className={input}
              rows={4}
              maxLength={7500}
              placeholder="Konuyu, hedef kitleyi ve istediğiniz tonu yazın…"
              value={prompt}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          {client && id==="deepseek" && <label className="flex items-center gap-2 rounded-lg bg-blue-50 p-3">
            <input type="checkbox" checked={balanceFallback} onChange={e=>allowBackup(e.target.checked)}/>
            Bakiye yetersizse aynı profilde otomatik seçime açık diğer API’lere geç. Mesaj ve son 5 konuşma turu toplam en fazla 3 servise iletilebilir. Ücret oluşabilir.
          </label>}
          <p className="text-xs text-slate-600">
            Mesaj ve sohbet bağlamı seçilen servise gider. Sosyal medya
            taslakları otomatik paylaşılmaz.
          </p>
          <button
            className={button}
            disabled={!prompt.trim() || (!!config && !model.trim())}
            onClick={() => run(false)}
          >
            {channel === channels[0] ? "Gönder" : "Taslak oluştur"}
          </button>
        </div>
      )}
      {busy && <p role="status">Yanıt bekleniyor…</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">
          {error}
        </p>
      )}
    </fieldset>
  );
}
