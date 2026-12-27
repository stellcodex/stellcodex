"use client";
import { useEffect, useRef, useState } from "react";

type Entry = { command: string; output: string; code: number; cwd: string };
type FileRow = { name: string; size: number };
const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 enabled:hover:bg-slate-50 disabled:opacity-45";
async function request(data: Record<string, unknown>) {
  const res = await fetch("/stell-shell", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result)
    throw Error(result?.error || "İşlem başarısız. Oturumu kontrol edin.");
  return result;
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export default function StellShell({
  draft,
  review,
}: {
  draft?: import("./UnifiedChat").ToolDraft;
  review: (text: string) => void;
}) {
  useEffect(() => {
    if (draft?.tool === "shell" && draft.text) edit(draft.text);
  }, [draft]);
  const [session, setSession] = useState("");
  const [expires, setExpiry] = useState(0);
  const [seconds, tick] = useState(0);
  const [files, list] = useState<FileRow[]>([]);
  const [entries, log] = useState<Entry[]>([]);
  const [command, edit] = useState("");
  const [cwd, cd] = useState("");
  const [busy, wait] = useState("");
  const [error, warn] = useState("");
  const generation = useRef(0);
  const cursor = useRef(0);
  const panel = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  function close() {
    generation.current++;
    setSession("");
    setExpiry(0);
    list([]);
    cd("");
    wait("");
    tick(0);
  }
  useEffect(() => {
    if (!expires) return;
    const timer = setInterval(() => {
      const left = Math.ceil((expires - Date.now()) / 1000);
      if (left <= 0) {
        close();
        warn("Oturum süresi doldu. Geçici dosyalar silindi.");
      } else tick(left);
    }, 1000);
    return () => clearInterval(timer);
  }, [expires]);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = panel.current.scrollHeight;
  }, [entries, busy]);
  async function execute(action: string, extra: Record<string, string> = {}) {
    const current = generation.current;
    wait(action);
    warn("");
    try {
      const result = await request({
        action,
        ...(session ? { session } : {}),
        ...extra,
      });
      if (current !== generation.current) return;
      if (action === "stop") {
        close();
        return;
      }
      if (action === "download") {
        const bytes = Uint8Array.from(atob(result.data), (ch) =>
          ch.charCodeAt(0),
        );
        download(
          new Blob([bytes], { type: "application/octet-stream" }),
          extra.name.split("/").pop()!,
        );
        return;
      }
      if (action === "start") {
        setSession(result.session);
        setExpiry(result.expires);
        tick(Math.max(0, Math.ceil((result.expires - Date.now()) / 1000)));
      }
      if (action === "run") {
        const next = [
          ...entries,
          { cwd, command, output: result.output, code: result.code },
        ].slice(-100);
        log(next);
        cursor.current = next.length;
        edit("");
      }
      cd(result.cwd);
      list(result.files);
      if (action === "run" || action === "start")
        requestAnimationFrame(() => editor.current?.focus());
    } catch (e) {
      if (current === generation.current) warn(e.message);
    } finally {
      if (current === generation.current) wait("");
    }
  }
  async function upload(file: File) {
    if (file.size > 3000000) {
      warn("Dosya en fazla 3 MB olabilir.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      execute("upload", {
        name: file.name,
        data: String(reader.result).split(",")[1],
      });
    reader.onerror = () => warn("Dosya okunamadı.");
    reader.readAsDataURL(file);
  }
  const run = () => {
    if (command.trim() && session && !busy) void execute("run", { command });
  };
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="font-bold">Linux · Bash</h2>
          <p className="text-sm text-slate-600">
            Ağ kapalı · Geçici makine ·{" "}
            {session ? seconds + " sn kaldı" : "275 sn oturum"}
          </p>
        </div>
        {session ? (
          <button
            className={btn}
            disabled={busy === "stop"}
            onClick={() => {
              if (
                confirm(
                  "Makine durdurulacak ve geçici dosyalar silinecek. Devam edilsin mi?",
                )
              )
                void execute("stop");
            }}
          >
            Oturumu durdur
          </button>
        ) : (
          <button
            className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            disabled={!!busy}
            onClick={() => execute("start")}
          >
            {busy ? "Başlatılıyor…" : "Linux oturumu başlat"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">
          {error}
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 rounded-xl bg-[#0b1625] p-4 font-mono text-sm text-slate-100">
          <div className="mb-3 flex flex-wrap items-center justify-between border-b border-slate-700 pb-3">
            <strong className="text-emerald-300">StellShell</strong>
            <button
              disabled={!!busy}
              onClick={() => {
                log([]);
                cursor.current = 0;
              }}
              className="text-xs text-slate-300"
            >
              Geçmişi temizle
            </button>
          </div>
          <div
            ref={panel}
            role="log"
            className="h-[38vh] min-h-52 space-y-4 overflow-auto"
          >
            {!entries.length && (
              <div className="space-y-3 text-slate-300">
                <p>Komutu yazın veya aşağıdan bir örnek seçin.</p>
                {["pwd", "ls -lah", "uname -a", "node --version", "df -h"].map(
                  (c) => (
                    <button
                      key={c}
                      className="mr-2 rounded border border-slate-600 px-2 py-1"
                      disabled={!!busy}
                      onClick={() => edit(c)}
                    >
                      {c}
                    </button>
                  ),
                )}
              </div>
            )}
            {entries.map((e, i) => (
              <div key={i}>
                <button
                  className="whitespace-pre-wrap break-all text-left text-emerald-300"
                  disabled={!!busy}
                  onClick={() => edit(e.command)}
                >
                  {e.cwd} $ {e.command}
                </button>
                <pre className="whitespace-pre-wrap break-all">{e.output}</pre>
                <button
                  className={btn}
                  onClick={() => review(e.command + "\n" + e.output)}
                >
                  Sohbet taslağına ekle
                </button>
                <span className={e.code ? "text-red-300" : "text-slate-400"}>
                  Çıkış {e.code}
                </span>
              </div>
            ))}
            {busy && <p role="status">İşlem sürüyor…</p>}
          </div>
          <p className="mt-2 break-all text-emerald-300">{cwd || "stell"} $</p>
          <textarea
            ref={editor}
            aria-label="Bash komutu"
            placeholder="Komut yazın…"
            className="mt-2 w-full rounded-lg bg-slate-800 p-3"
            disabled={!!busy}
            maxLength={8192}
            value={command}
            onChange={(e) => {
              edit(e.target.value);
              cursor.current = entries.length;
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                run();
              }
              if (
                !command.includes("\n") &&
                ["ArrowUp", "ArrowDown"].includes(e.key) &&
                entries.length
              ) {
                e.preventDefault();
                cursor.current = Math.min(
                  entries.length,
                  Math.max(0, cursor.current + (e.key === "ArrowUp" ? -1 : 1)),
                );
                edit(entries[cursor.current]?.command ?? "");
              }
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              ↑ ↓ geçmiş · Shift + Enter yeni satır
            </span>
            <button
              className="rounded-lg bg-emerald-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-40"
              disabled={!session || !!busy || !command.trim()}
              onClick={run}
            >
              Çalıştır
            </button>
          </div>
        </div>
        <aside className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <h3 className="font-bold">Dosyalar · workspace</h3>
          <input
            aria-label="Dosya yükle"
            className="w-full text-xs file:mr-2 file:rounded-lg file:bg-blue-50 file:p-2 file:text-blue-800"
            type="file"
            disabled={!session || !!busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
          <p className="text-xs text-slate-600">
            En fazla 3 MB. İndirmek için dosya adına basın. İlk 200 dosya
            gösterilir.
          </p>
          <button
            className={btn}
            disabled={!session || !!busy}
            onClick={() => execute("list")}
          >
            Listeyi yenile
          </button>
          <div className="max-h-60 overflow-auto">
            {files.map((f) => (
              <button
                key={f.name}
                disabled={!!busy}
                className="block w-full break-all border-b py-2 text-left text-blue-700"
                onClick={() => execute("download", { name: f.name })}
              >
                ↓ {f.name} · {f.size} B
              </button>
            ))}
          </div>
          <h3 className="font-bold">Komut geçmişi · {entries.length}</h3>
          <button
            className={btn}
            disabled={!entries.length}
            onClick={() =>
              download(
                new Blob([entries.map((e) => e.command).join("\n")]),
                "stellshell.txt",
              )
            }
          >
            Komutları indir
          </button>
          <p className="text-xs text-slate-600">
            Son 100 komut yalnızca bu sekmede tutulur. Gizli anahtar girmeyin.
          </p>
        </aside>
      </div>
      <p className="text-sm text-slate-600">
        Oturum bitmeden dosyalarınızı indirin. Her komut ayrı Bash işleminde
        çalışır. Dosyalar ve çalışma dizini oturum boyunca korunur. Etkileşimli
        giriş yoktur. Komut bitince ilk 64 KiB gösterilir.
      </p>
    </section>
  );
}
