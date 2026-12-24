"use client";
import ConnectionVault, { type VaultClient } from "./ConnectionVault";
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

export default function Connections() {
  return (
    <ConnectionVault>
      {(client) => <Providers client={client} />}
    </ConnectionVault>
  );
}
function Providers({ client }: { client?: VaultClient }) {
  const [selected, select] = useState<Provider>("stell");
  const [connected, set] = useState<Partial<Record<Provider, boolean>>>({});
  const all: Provider[] = ["stell", ...ids];
  return (
    <section className="grid gap-4 text-sm lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <h2 className="px-2 py-3 text-base font-bold">Yapay zekâ servisleri</h2>
        <div className="grid grid-cols-2 gap-1 lg:grid-cols-1">
          {all.map((id) => (
            <button
              key={id}
              aria-pressed={id === selected}
              onClick={() => select(id)}
              className={
                "flex items-center gap-2 rounded-lg p-2 text-left " +
                (id === selected
                  ? "bg-blue-50 text-blue-800 ring-1 ring-blue-200"
                  : "hover:bg-slate-50")
              }
            >
              <span
                aria-hidden
                className={
                  "grid h-8 w-8 shrink-0 place-items-center rounded-lg font-bold " +
                  (id === selected ? "bg-blue-700 text-white" : "bg-slate-100")
                }
              >
                {label(id).slice(0, 2)}
              </span>
              <span className="min-w-0 break-words font-semibold">
                {label(id)}
                <span
                  className={
                    "block text-xs font-normal " +
                    (connected[id] || client?.info.saved.some((x) => x === id)
                      ? "text-emerald-700"
                      : "text-slate-500")
                  }
                >
                  {id === "stell"
                    ? "Yerleşik"
                    : connected[id] || client?.info.saved.some((x) => x === id)
                      ? "Bağlı"
                      : "Bağla"}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        {all.map((id) => (
          <div key={id} hidden={selected !== id}>
            <ProviderPanel
              client={client}
              id={id}
              ready={
                !!(connected[id] || client?.info.saved.some((x) => x === id))
              }
              change={(value) => set((old) => ({ ...old, [id]: value }))}
            />
          </div>
        ))}
      </div>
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
  const [history, save] = useState<Message[]>([]);
  const [session, remember] = useState<string>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [copied, copy] = useState(false);
  function reset() {
    save([]);
    remember(undefined);
    warn("");
    copy(false);
  }
  async function run(test: boolean) {
    wait(true);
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
          : { action: "chat", model: model.trim(), messages }),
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
        change(true);
      } else {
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
                ? "Anahtar doğrulandıktan sonra özel depoda şifreli saklanır."
                : "Geçici bağlantı. Kalıcı kayıt için önce kasayı açın."}{" "}
              İstekler StellCodex sunucusu üzerinden {label(id)} servisine
              gider.
            </p>
            {ready ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-700">
                    {persisted ? "Şifreli kayıt" : "Anahtar doğrulandı"}
                  </span>
                  {persisted && (
                    <button className="text-blue-700" onClick={() => run(true)}>
                      Modelleri yenile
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
                  {client ? "Doğrula ve şifreli kaydet" : "Bağlantıyı test et"}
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
                {m.role === "user" ? "Siz" : label(id)}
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
