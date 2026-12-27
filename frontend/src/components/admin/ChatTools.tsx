"use client";
import { useRef, useState } from "react";
import { runStudioCommand, sendOwnerStellMessage } from "@/lib/api/admin";
import { services } from "@/lib/admin/connections";
import type { Entry } from "@/lib/admin/routing";

const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:opacity-50";
export function save(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/octet-stream" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function Artifact({
  part,
  open,
}: {
  part: string;
  open: (text: string) => void;
}) {
  const [visible, toggle] = useState(false);
  const first = part.indexOf("\n"),
    lang = part.slice(3, first).trim().toLowerCase(),
    code = part.slice(first + 1, -3);
  const html = lang === "html" || /^\s*(<!doctype html|<html)/i.test(code);
  const ext =
    (
      {
        python: "py",
        javascript: "js",
        typescript: "ts",
        bash: "sh",
        markdown: "md",
      } as Record<string, string>
    )[lang] || (/^[a-z0-9]{1,10}$/.test(lang) ? lang : "txt");
  const policy =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'\">";
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-2">
        {html && (
          <button className={btn} onClick={() => toggle(!visible)}>
            {visible ? "Kodu göster" : "Site önizlemesi"}
          </button>
        )}
        <button
          className={btn}
          onClick={() => save(html ? "index.html" : "stell." + ext, code)}
        >
          Dosyayı indir
        </button>
        <button className={btn} onClick={() => open(code)}>
          Studio’ya ekle
        </button>
        <button
          className={btn}
          onClick={() => navigator.clipboard.writeText(code)}
        >
          Kodu kopyala
        </button>
      </div>
      {visible && html ? (
        <iframe
          title="Statik site önizlemesi"
          className="h-96 w-full bg-white"
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={policy + code}
        />
      ) : (
        <pre className="max-h-96 overflow-auto">{code}</pre>
      )}
    </>
  );
}
export function Checks({
  routes,
  vaultReady,
  checking,
  registeredCount,
  call,
  disabled,
  setBusy,
}: {
  routes: Entry[];
  vaultReady: boolean;
  checking: boolean;
  registeredCount: number;
  call: (body: object) => Promise<any>;
  disabled: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [results, set] = useState<string[]>([]),
    [running, start] = useState(false);
  const stop = useRef(false);
  async function test() {
    if (
      disabled ||
      !vaultReady ||
      running ||
      !confirm(
        "Kayıtlı her hesap ve model için kısa bir ücretli istek, otomatik seçim, AWS ve geçici terminal testleri çalışacak. Sohbet ve dosyalar gönderilmez. Devam edilsin mi?",
      )
    )
      return;
    set([]);
    start(true);
    setBusy(true);
    stop.current = false;
    const text = "Yalnızca STELL_OK yaz. Kod inceleme bağlantı testi.",
      messages = [{ role: "user", content: text }];
    async function check(label: string, fn: () => Promise<any>) {
      if (stop.current) return;
      const at = Date.now();
      let status = "";
      try {
        const v = await fn();
        if (typeof v.reply !== "string" || !v.reply.trim())
          throw Error("Yanıt boş");
        status =
          (v.reply.trim() === "STELL_OK"
            ? "Başarılı"
            : "Yanıt geldi, biçim farklı") +
          (v.attempts?.length ? " · " + v.attempts.join(" → ") : "");
      } catch (e) {
        status =
          "Başarısız · " + (e.message || "İstek reddedildi").slice(0, 200);
      }
      set((r) => [
        ...r,
        label + " · " + status + " · " + (Date.now() - at) + " ms",
      ]);
    }
    try {
      for (const e of routes)
        await check(
          services[e.service][0] + " / " + e.label + " / " + e.policy.model,
          () =>
            call({
              action: "chat",
              profile: e.profile,
              service: e.service,
              model: e.policy.model,
              messages,
            }),
        );
      if (routes.some((e) => e.policy.enabled))
        await check("Otomatik · Kodlama", () =>
          call({ action: "automatic", task: "code", messages }),
        );
      await check("Stell AI · AWS", () => sendOwnerStellMessage(text));
      await check("Studio", async () => {
        const r = await runStudioCommand("cat test.txt", {
          "test.txt": "STELL_OK",
        });
        if (r.code !== 0) throw Error("Çıkış " + r.code);
        return { reply: r.output };
      });
      await check("Shell", async () => {
        async function shell(body: object) {
          const res = await fetch("/stell-shell", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (!res.ok) throw Error("HTTP " + res.status);
          return res.json();
        }
        const { session } = await shell({ action: "start" });
        if (!session) throw Error("Oturum açılamadı");
        try {
          const r = await shell({
            action: "run",
            session,
            command: "printf STELL_OK",
          });
          if (r.code !== 0) throw Error("Çıkış " + r.code);
          return { reply: r.output };
        } finally {
          await shell({ action: "stop", session });
        }
      });
    } finally {
      start(false);
      setBusy(false);
    }
  }
  return (
    <details className="my-2">
      <summary className="cursor-pointer font-medium text-blue-700">
        Bağlantı testi · {checking ? "Kasa kontrol ediliyor" : vaultReady ? `${registeredCount} kayıtlı model${routes.length > registeredCount ? ` · ${routes.length - registeredCount} ek seçenek` : ""}` : "Kasa etkin değil"}
      </summary>
      <p className="py-2 text-xs">
        Her hesabın ayarlı modeli tek tek denenir. Kota ve ücret uygulanır.
        Üretim dosyaları kullanılmaz.
      </p>
      <button className={btn} disabled={disabled || running || !vaultReady} onClick={test}>
        Gerçek API testi
      </button>
      {running && (
        <button
          className={btn}
          onClick={() => {
            stop.current = true;
          }}
        >
          Bu istekten sonra dur
        </button>
      )}
      {!!results.length && (
        <button
          className={btn}
          onClick={() => save("stell-test.txt", results.join("\n"))}
        >
          Raporu indir
        </button>
      )}
      <ul aria-live="polite" className="max-h-56 overflow-auto text-xs">
        {results.map((line, i) => (
          <li className="border-b py-2" key={i}>
            {line}
          </li>
        ))}
      </ul>
    </details>
  );
}
