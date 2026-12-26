import { useState, useEffect } from "react";
import { unzipSync } from "fflate";
import { createTwoFilesPatch } from "diff";
import { runStudioCommand } from "@/lib/api/admin";
import type { Doc } from "./studioGit";

type Docs = Record<string, Doc>;
const btn =
  "rounded border border-slate-600 px-3 py-2 disabled:opacity-50 hover:bg-slate-700";
const field = "w-full rounded bg-slate-800 p-2";
function safe(path: string) {
  return (
    !/(^|\/)(\.env($|\.)|\.git\/)|\.(key|pem|p12)$/i.test(path) &&
    path
      .split("/")
      .every(
        (s) =>
          s &&
          ![".", "..", "__proto__", "constructor", "prototype"].includes(s),
      ) &&
    !/[\\\0\r\n]/.test(path)
  );
}
export function RepoAgent({
  chat,
  draft,
  docs,
  sha,
  apply,
}: {
  draft?: import("./UnifiedChat").ToolDraft;
  chat: ReturnType<typeof import("./UnifiedChat").useConversation>;
  docs: Docs;
  sha: string;
  apply: (d: Docs) => void;
}) {
  const [index, setIndex] = useState<Map<string, string>>();
  const [query, search] = useState("");
  const [task, ask] = useState("");
  useEffect(() => {
    if (draft?.tool === "repo" && draft.text) ask(draft.text);
  }, [draft]);
  const [test, command] = useState("");
  const [paths, choose] = useState<string[]>([]);
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  const [proposal, offer] = useState<{ base: Docs; next: Docs }>();
  const all = new Map(index);
  for (const [p, d] of Object.entries(docs)) if (safe(p)) all.set(p, d.text);
  const needle = query.trim().toLowerCase();
  const matches = Array.from(all).filter(
    ([p, t]) =>
      !needle ||
      p.toLowerCase().includes(needle) ||
      t.toLowerCase().includes(needle),
  );
  async function job(fn: () => Promise<void>) {
    wait(true);
    offer(undefined);
    try {
      await fn();
    } catch (e) {
      report(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      wait(false);
    }
  }
  async function scan() {
    report("Sabitlenmiş sürüm indiriliyor…");
    const r = await fetch("/studio-archive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sha }),
    });
    if (!r.ok) throw Error("Depo alınamadı · " + r.status);
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()), {
      filter: (x) => x.originalSize <= 500000 && !x.name.endsWith("/"),
    });
    const result = new Map<string, string>();
    for (const [raw, bytes] of Object.entries(files)) {
      const p = raw.slice(raw.indexOf("/") + 1);
      if (!safe(p) || bytes.includes(0)) continue;
      try {
        result.set(p, new TextDecoder("utf8", { fatal: true }).decode(bytes));
      } catch {
        continue;
      }
    }
    setIndex(result);
    report(result.size + " metin dosyası tarandı.");
  }
  function find() {
    const words: string[] = task.toLowerCase().match(/[\wçğıöşü.-]{3,}/g) ?? [];
    const ranked = Array.from(all, ([path, text]) => {
      const lower = text.toLowerCase();
      return {
        path,
        score: words.reduce(
          (n, w) =>
            n +
            (path.toLowerCase().includes(w) ? 8 : lower.includes(w) ? 1 : 0),
          0,
        ),
      };
    })
      .filter((x) => x.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    choose(ranked.map((x) => x.path));
    offer(undefined);
    report("Önerilen dosyaları gözden geçirin. Seçimi değiştirebilirsiniz.");
  }
  async function generate() {
    if (
      !confirm(
        "Seçili dosyaların içeriği veya ilgili bölümleri sohbete eklenip " +
          chat.target +
          " üzerinden gönderilsin ve test komutu izole kopyada çalıştırılsın mı?",
      )
    )
      return;
    const next: Docs = {};
    const base = docs;
    const selected = paths.filter((p) => all.has(p));
    if (!selected.length) throw Error("Dosya seçin.");
    if (new Set([...Object.keys(docs), ...selected]).size > 100)
      throw Error("En fazla 100 açık dosya.");
    for (const path of selected) {
      const source = all.get(path)!;
      report(path + " düzenleniyor…");
      const hit = needle ? source.toLowerCase().indexOf(needle) : -1;
      if (source.length > 5000 && hit < 0)
        throw Error(path + " için içerikte geçen bir arama terimi girin.");
      const start =
        source.length <= 5000
          ? 0
          : source.lastIndexOf("\n", Math.max(0, hit - 1800)) + 1;
      const end =
        source.length <= 5000
          ? source.length
          : source.indexOf("\n", hit + 1800);
      const stop = end < 0 ? source.length : end + 1;
      const part = source.slice(start, stop);
      const other = selected
        .filter((p) => p !== path)
        .map((p) => p + "\n" + (next[p]?.text ?? all.get(p)!).slice(0, 450))
        .join("\n")
        .slice(0, 1100);
      const prompt =
        "STUDIO_V1\n" +
        JSON.stringify({
          file: path,
          source: part,
          task:
            task +
            "\nUpdate ONLY " +
            path +
            (part === source
              ? ""
              : " (return only the supplied excerpt, preserving indentation)") +
            ". Return a single fenced code block. Other files for context:\n" +
            other,
          agent: true,
          test,
        });
      if (prompt.length > 8000)
        throw Error(
          path +
            " bağlamı 8000 karakteri aştı. Daha kısa bir görev veya bölüm seçin.",
        );
      const { reply } = await chat.studioSend(prompt);
      const blocks = [...reply.matchAll(/^`{3}[^\n]*\n([\s\S]*?)^`{3}\s*$/gm)];
      if (blocks.length !== 1 || !blocks[0][1].trim())
        throw Error(
          path + " için geçerli kod gelmedi. Değişiklik uygulanmadı.",
        );
      const text = source.slice(0, start) + blocks[0][1] + source.slice(stop);
      if (text !== source)
        next[path] = {
          ...(docs[path] ?? { base: source, remote: true }),
          text,
        };
    }
    if (!Object.keys(next).length) throw Error("Model değişiklik önermedi.");
    report("Dosyalar birlikte test ediliyor…");
    const run = await runStudioCommand(
      test,
      Object.fromEntries(
        Object.entries({ ...docs, ...next }).map(([p, d]) => [p, d.text]),
      ),
      sha,
    );
    report("Çıkış " + run.code + "\n" + run.output);
    if (run.code === 0) offer({ base, next });
  }
  return (
    <div className="space-y-3">
      <p>
        GitHub sürümü ve açık dosyalar birlikte aranır. Seçili dosyalar sohbet
        üzerinden {chat.target} seçimiyle işlenir. Büyük dosyalarda ilk
        eşleşmenin çevresi düzenlenir.
      </p>
      <button className={btn} disabled={!sha || busy} onClick={() => job(scan)}>
        {sha
          ? "Depoyu tara · " + sha.slice(0, 7)
          : "Önce GitHub ana dalını açın"}
      </button>
      <textarea
        className={field}
        placeholder="Birden fazla dosya için görev"
        disabled={busy}
        value={task}
        onChange={(e) => {
          ask(e.target.value);
          offer(undefined);
        }}
      />
      <button className={btn} disabled={busy || !task.trim()} onClick={find}>
        Göreve göre dosya öner
      </button>
      <input
        className={field}
        placeholder="Dosya adı veya içerik ara"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <p>
        {matches.length} eşleşme · {paths.length} seçili
      </p>
      <div className="max-h-44 overflow-auto">
        {matches.map(([p]) => (
          <label key={p} className="block cursor-pointer break-all p-1">
            <input
              type="checkbox"
              disabled={busy}
              checked={paths.includes(p)}
              onChange={(e) => {
                choose(
                  e.target.checked
                    ? [...paths, p]
                    : paths.filter((k) => k !== p),
                );
                offer(undefined);
              }}
            />{" "}
            {p}
          </label>
        ))}
      </div>
      <p className="break-all">{paths.join(" · ")}</p>
      <input
        className={field}
        disabled={busy}
        placeholder="Birlikte çalıştırılacak test komutu"
        value={test}
        onChange={(e) => {
          command(e.target.value);
          offer(undefined);
        }}
      />
      <button
        className={btn}
        disabled={busy || !paths.length || !task.trim() || !test.trim()}
        onClick={() => job(generate)}
      >
        Düzenle ve birlikte test et
      </button>
      <pre role="status" className="max-h-40 overflow-auto whitespace-pre-wrap">
        {message}
      </pre>
      {proposal && (
        <>
          {Object.entries(proposal.next).map(([path, d]) => (
            <pre key={path} className="max-h-60 overflow-auto">
              {createTwoFilesPatch(
                path,
                path,
                proposal.base[path]?.text ?? d.base ?? "",
                d.text,
              )}
            </pre>
          ))}
          <button
            disabled={docs !== proposal.base || busy}
            className={btn}
            onClick={() => {
              apply(proposal.next);
              offer(undefined);
            }}
          >
            Tüm değişiklikleri uygula
          </button>
        </>
      )}
    </div>
  );
}
