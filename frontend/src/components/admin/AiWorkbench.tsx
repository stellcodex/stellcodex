"use client";
import { useState, useEffect } from "react";
import type { VaultClient } from "./ConnectionVault";
const modes = {
  read: "Belge ve görsel analizi",
  web: "Kaynaklı web araştırması",
  agent: "Araştırma ve Python ajanı",
  draw: "Görsel üret",
  video: "Video üret",
};
const field = "w-full rounded-lg border border-slate-300 bg-white p-2";
const button =
  "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
export function Voice({
  edit,
  reply,
}: {
  edit: (s: string) => void;
  reply?: string;
}) {
  const [note, set] = useState("");
  return (
    <div className="flex flex-wrap gap-3 text-blue-700">
      <button
        type="button"
        onClick={() => {
          const Speech =
            (window as any).SpeechRecognition ||
            (window as any).webkitSpeechRecognition;
          if (!Speech) return set("Tarayıcı dikteyi desteklemiyor.");
          const mic = new Speech();
          mic.lang = "tr-TR";
          mic.onresult = (e: any) =>
            edit(e.results[0][0].transcript.slice(0, 32000));
          mic.onerror = () =>
            set("Mikrofon veya konuşma hizmeti kullanılamıyor.");
          mic.onend = () => set((x) => (x === "Dinleniyor…" ? "" : x));
          try {
            mic.start();
            set("Dinleniyor…");
          } catch {
            set("Dikte başlatılamadı.");
          }
        }}
      >
        Mikrofonla yaz
      </button>
      {reply && (
        <button
          type="button"
          onClick={() => {
            if (!window.speechSynthesis)
              return set("Sesli okuma desteklenmiyor.");
            if (speechSynthesis.speaking) {
              speechSynthesis.cancel();
              return;
            }
            const voice = new SpeechSynthesisUtterance(reply);
            voice.lang = "tr-TR";
            speechSynthesis.speak(voice);
          }}
        >
          Son yanıtı oku / durdur
        </button>
      )}
      <small>Tarayıcınız konuşma için harici hizmet kullanabilir. {note}</small>
    </div>
  );
}
export default function AiWorkbench({ client }: { client: VaultClient }) {
  const [mode, change] = useState<keyof typeof modes>("read"),
    [account, select] = useState(""),
    [prompt, edit] = useState(""),
    [file, attach] = useState<File>(),
    [busy, wait] = useState(false),
    [note, show] = useState(""),
    [job, setJob] = useState(""),
    [asset, setAsset] = useState(""),
    [video, play] = useState(""),
    [result, set] = useState<Awaited<ReturnType<VaultClient["call"]>>>();
  const movie = mode === "video";
  const choices = client.info.routes.filter(
    (e) => e.service === (movie ? "gemini" : "openai"),
  );
  const target =
    choices.find((e) => e.profile === account)?.profile ?? choices[0]?.profile;
  useEffect(
    () => () => {
      if (video) URL.revokeObjectURL(video);
    },
    [video],
  );
  function reset() {
    set(undefined);
    setJob("");
    setAsset("");
    play("");
    show("");
    attach(undefined);
  }
  async function run(action: string) {
    wait(true);
    show("İşleniyor…");
    try {
      let input: string | undefined;
      if (file && !movie) {
        if (file.size > 2097152) throw Error("En fazla 2 MB yükleyin.");
        if (
          file.type.startsWith("text/") ||
          /\.(txt|csv|md|json)$/i.test(file.name)
        ) {
          const text = await file.text();
          if (text.length + prompt.length > 31990)
            throw Error("Metin ve talimat toplam 32.000 karakteri aşamaz.");
          input = prompt + "\n\n" + text;
        } else
          input = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(Error("Dosya okunamadı."));
            reader.readAsDataURL(file);
          });
      }
      const tool =
        action === "poll"
          ? { mode: action, job }
          : action === "download"
            ? { mode: action, asset }
            : {
                mode,
                prompt: input && !input.startsWith("data:") ? input : prompt,
                file: input?.startsWith("data:") ? input : undefined,
              };
      const r = await client.call({ action: "tool", target, tool });
      if (r.video) play(URL.createObjectURL(r.video));
      else if (r.asset) setAsset(r.asset);
      else if (r.job) setJob(r.job);
      else if (action !== "poll") set(r);
      show(r.notice || "");
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="rounded-xl border border-blue-200 bg-blue-50 p-4">
      <summary className="cursor-pointer font-bold text-blue-900">
        Dosya, web, ajan, görsel ve video araçları
      </summary>
      <fieldset disabled={busy} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <select
            aria-label="Araç"
            className={field}
            value={mode}
            onChange={(e) => {
              reset();
              change(e.target.value as keyof typeof modes);
              select("");
            }}
          >
            {Object.entries(modes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="Araç hesabı"
            className={field}
            value={target || ""}
            onChange={(e) => {
              reset();
              select(e.target.value);
            }}
          >
            {choices.map((e) => (
              <option key={e.profile} value={e.profile}>
                {movie ? "Gemini" : "OpenAI"} · {e.label}
              </option>
            ))}
          </select>
        </div>
        {!target && <p>Önce {movie ? "Gemini" : "OpenAI"} hesabı bağlayın.</p>}
        <textarea
          rows={3}
          className={field}
          maxLength={32000}
          placeholder="Araç için talimatınızı yazın"
          value={prompt}
          onChange={(e) => edit(e.target.value)}
        />
        {!movie && (
          <input
            key={mode + target}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.md,.json"
            onChange={(e) => attach(e.target.files?.[0])}
          />
        )}
        <p className="text-xs">
          {movie
            ? "Veo 3.1 Fast · 4 sn"
            : "GPT-4.1 mini · PDF, görsel veya metin, en fazla 2 MB"}{" "}
          · Yalnızca bu talimat ve ek seçilen hesaba gönderilir. Web ve ajan
          araçları dış kaynaklara sorgu gönderebilir. Ajan kodu sağlayıcının
          ortamında çalıştırır. Araç ve medya ücretleri tahmine dahil değildir.
          Sonuçları sekmeyi kapatmadan indirin.
        </p>
        {job ? (
          <>
            <p className="break-all">{job}</p>
            <button
              className={button}
              onClick={() => run(asset ? "download" : "poll")}
            >
              {asset ? "Videoyu getir" : "Durumu kontrol et"}
            </button>{" "}
            <button onClick={reset}>Yeni işlem</button>
          </>
        ) : (
          <button
            disabled={!target || !prompt.trim()}
            className={button}
            onClick={() => run(mode)}
          >
            Çalıştır · ücret oluşabilir
          </button>
        )}
        <p role="status">{note}</p>
        {video && (
          <>
            <video controls className="max-w-full" src={video} />
            <a download="stell.mp4" href={video}>
              Videoyu indir
            </a>
          </>
        )}
        {result?.reply && (
          <p className="whitespace-pre-wrap break-words">{result.reply}</p>
        )}
        {result?.sources?.map((url, i) => (
          <a
            key={i}
            href={url}
            className="block break-all text-blue-700 underline"
            rel="noreferrer"
            target="_blank"
          >
            {url}
          </a>
        ))}
        {result?.image && (
          <a
            download="stell.jpg"
            href={"data:image/jpeg;base64," + result.image}
          >
            <img
              alt="Üretilen görsel"
              className="max-w-full"
              src={"data:image/jpeg;base64," + result.image}
            />
            Görseli indir
          </a>
        )}
      </fieldset>
    </details>
  );
}
