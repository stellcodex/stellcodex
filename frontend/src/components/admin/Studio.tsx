"use client";
import { useEffect, useState } from "react";
import { RepoAgent } from "./RepoAgent";
import { TestDraft } from "./TestDraft";
import { CloudDraft } from "./CloudDraft";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { json } from "@codemirror/lang-json";
import { createTwoFilesPatch } from "diff";
import { zipSync, strToU8 } from "fflate";
import { runStudioCommand } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/fetch";

const repo = "stellcodex/stellcodex";
const button =
  "rounded-md border border-slate-600 px-3 py-2 hover:bg-slate-700 disabled:opacity-50";
const input = "min-w-0 flex-1 rounded-md bg-slate-800 p-2 text-white";
import { get, set as save } from "idb-keyval";
import type { Doc } from "./studioGit";
import { StudioPublish } from "./StudioPublish";
function valid(path: string) {
  return (
    path.length <= 512 &&
    path
      .split("/")
      .every(
        (part) =>
          part &&
          ![".", "..", "__proto__", "constructor", "prototype"].includes(part),
      ) &&
    !/[\\\0\r\n]/.test(path)
  );
}
function patch(path: string, base: string | null, text: string) {
  return createTwoFilesPatch(
    base === null ? "/dev/null" : "a/" + path,
    "b/" + path,
    base ?? "",
    text,
  );
}
function language(name: string) {
  if (name.endsWith(".py")) return [python()];
  if (name.endsWith(".json")) return [json()];
  return /\.[jt]sx?$/.test(name)
    ? [
        javascript({
          typescript: /\.tsx?$/.test(name),
          jsx: name.endsWith("x"),
        }),
      ]
    : [];
}
function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Studio({
  ownerId,
  draft,
  chat,
  review,
}: {
  ownerId: string;
  draft?: import("./UnifiedChat").ToolDraft;
  chat: ReturnType<typeof import("./UnifiedChat").useConversation>;
  review: (text: string) => void;
}) {
  const storage = "studio:v1:" + ownerId;
  const [ready, finish] = useState(false);
  const [stored, status] = useState("Açılıyor…");
  const [test, check] = useState("");

  const [docs, set] = useState<Record<string, Doc>>({});
  const [name, select] = useState("");
  const [tree, list] = useState<string[]>([]);
  const [sha, pin] = useState("");
  const [query, filter] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [command, cmd] = useState("");
  const [log, write] = useState("");
  const [question, ask] = useState("");
  const [answer, reply] = useState("");
  const [proposal, suggest] = useState<{
    name: string;
    old: string;
    text: string;
  }>();
  const [tab, show] = useState("Terminal");
  const [explorer, toggle] = useState(true);
  useEffect(() => {
    let active = true;
    get<{
      docs: Record<string, Doc>;
      name: string;
      sha: string;
      tree: string[];
    }>(storage)
      .then((saved) => {
        if (!active) return;
        if (saved) {
          set(saved.docs);
          select(saved.name);
          pin(saved.sha);
          list(saved.tree);
        }
        finish(true);
      })
      .catch(() => {
        if (active) {
          status("Yerel kayıt kullanılamıyor");
          finish(true);
        }
      });
    return () => {
      active = false;
    };
  }, [storage]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    save(storage, { docs, name, sha, tree })
      .then(() => {
        if (active) status("Bu tarayıcıda kayıtlı");
      })
      .catch(() => {
        if (active) status("Kayıt başarısız · ZIP indirin");
      });
    return () => {
      active = false;
    };
  }, [ready, storage, docs, name, sha, tree]);
  const keys = Object.keys(docs);
  const doc = docs[name];
  const changes = keys.filter((k) => docs[k].base !== docs[k].text);
  const diff = () =>
    changes.map((k) => patch(k, docs[k].base, docs[k].text)).join("");
  const files = Object.fromEntries(keys.map((k) => [k, docs[k].text]));
  useEffect(() => {
    if (!changes.length) return;
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [changes.length]);
  async function task(fn: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(
        e instanceof ApiError && e.status === 503
          ? "Stell AI yanıt vermiyor (503). Daha kısa bir istekle tekrar deneyin."
          : e instanceof ApiError
            ? "İstek başarısız (" + e.status + ")"
            : e instanceof Error
              ? e.message
              : "İşlem başarısız.",
      );
    } finally {
      wait(false);
    }
  }
  function add(
    path: string,
    base: string | null,
    text: string,
    remote = false,
  ) {
    if (
      !valid(path) ||
      Object.hasOwn(docs, path) ||
      keys.length >= 100 ||
      text.length > 500000
    )
      throw Error("Dosya yolu geçersiz, zaten açık veya boyut sınırı aşıldı.");
    set((d) => ({ ...d, [path]: { base, text, remote } }));
    select(path);
    filter("");
    if (innerWidth < 768) toggle(false);
  }
  useEffect(() => {
    if (!draft || draft.tool === "shell") return;
    if (draft.tool === "artifact") {
      if (!ready) return;
      const path = window.prompt(
        "Yeni Studio dosyası",
        /^\s*(<!doctype html|<html)/i.test(draft.text)
          ? "index.html"
          : "stell.txt",
      );
      if (path)
        try {
          add(path, null, draft.text);
          show("Değişiklikler");
        } catch (e) {
          warn(e.message);
        }
      return;
    }
    show(
      {
        studio: "Stell AI",
        test: "Terminal",
        repo: "Depo ajanı",
        changes: "Değişiklikler",
        pr: "GitHub PR",
      }[draft.tool],
    );
    if (draft.tool === "studio" && draft.text) ask(draft.text);
    if (draft.tool === "test" && draft.text) cmd(draft.text);
  }, [draft, ready]);
  function edit(text: string) {
    set((d) => ({ ...d, [name]: { ...d[name], text } }));
  }
  async function load() {
    const r = await fetch(
      "https://api.github.com/repos/" + repo + "/git/trees/main?recursive=1",
      { credentials: "omit" },
    );
    if (!r.ok) throw Error("GitHub dosya listesi alınamadı (" + r.status + ")");
    const data = await r.json();
    pin(data.sha);
    list(
      data.tree
        .filter(
          (x: { type: string; size: number; path: string }) =>
            x.type === "blob" && x.size <= 500000 && valid(x.path),
        )
        .map((x: { path: string }) => x.path),
    );
  }
  async function open(path: string) {
    const r = await fetch(
      "https://raw.githubusercontent.com/" +
        repo +
        "/" +
        sha +
        "/" +
        path.split("/").map(encodeURIComponent).join("/"),
      { credentials: "omit" },
    );
    if (!r.ok) throw Error("Dosya okunamadı.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await r.arrayBuffer(),
    );
    if (text.includes("\0"))
      throw Error("Yalnızca metin dosyaları açılabilir.");
    add(path, text, text, true);
  }
  async function run() {
    const result = await runStudioCommand(command, files, sha);
    write((old) =>
      (
        old +
        "$ " +
        command +
        "\n" +
        result.output +
        "\nÇıkış: " +
        result.code +
        "\n"
      ).slice(-100000),
    );
    cmd("");
  }
  async function ai() {
    const prompt =
      "STUDIO_V1\n" +
      JSON.stringify({ file: name, source: doc.text, task: question });
    if (prompt.length > 8000)
      throw Error("Görev bağlamı 8000 karakteri aşıyor.");
    const result = await chat.studioSend(prompt);
    reply(result.reply);
    ask("");
    const blocks = [
      ...result.reply.matchAll(/^`{3}[^\n]*\n([\s\S]*?)^`{3}\s*$/gm),
    ];
    suggest(
      blocks.length === 1
        ? { name, old: doc.text, text: blocks[0][1] }
        : undefined,
    );
  }
  async function agent() {
    if (
      !confirm(
        "Etkin dosya ve test çıktısı Stell AI’a gönderilecek. Belirttiğiniz komut en fazla üç kez açık dosyaların izole kopyasında çalışacak. Devam edilsin mi?",
      )
    )
      return;
    suggest(undefined);
    reply("");
    let candidate = doc.text,
      feedback = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      const prompt =
        "STUDIO_V1\n" +
        JSON.stringify({
          file: name,
          source: candidate,
          task: question,
          agent: true,
          test: test + "\n" + feedback,
        });
      if (prompt.length > 8000)
        throw Error("Görev bağlamı 8000 karakteri aşıyor.");
      const result = await chat.studioSend(prompt);
      const match = [
        ...result.reply.matchAll(/^`{3}[^\n]*\n([\s\S]*?)^`{3}\s*$/gm),
      ];
      if (match.length !== 1) {
        reply(result.reply);
        throw Error("Tek bir tam kod bloğu alınamadı. Dosya değiştirilmedi.");
      }
      candidate = match[0][1];
      reply("Deneme " + attempt + " · Test çalışıyor…");
      const run = await runStudioCommand(
        test,
        { ...files, [name]: candidate },
        sha,
      );
      feedback = "Çıkış " + run.code + "\n" + run.output.slice(-1200);
      write((old) =>
        (old + "\nAjan · " + attempt + " · " + feedback + "\n").slice(-100000),
      );
      reply(feedback);
      if (run.code === 0) {
        suggest({ name, old: doc.text, text: candidate });
        return;
      }
    }
    throw Error("Üç denemede test geçmedi. Dosya değiştirilmedi.");
  }
  if (!ready) return <p>{stored}</p>;
  return (
    <section className="overflow-hidden rounded-xl bg-[#101927] text-sm text-slate-100 shadow-lg">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-700 p-3">
        <button
          className={button}
          aria-expanded={explorer}
          onClick={() => toggle(!explorer)}
        >
          Dosyalar
        </button>
        <button
          className={button}
          disabled={busy || (!!sha && keys.length > 0)}
          onClick={() => task(load)}
        >
          GitHub · {sha ? sha.slice(0, 7) : "main dalını aç"}
        </button>
        <a
          className="mr-auto text-blue-300 underline"
          target="_blank"
          rel="noreferrer"
          href={"https://codespaces.new/" + repo}
        >
          Codespaces ↗
        </a>
        <button
          className={button}
          disabled={!changes.length}
          onClick={() => download("studio.patch", strToU8(diff()))}
        >
          Yamayı indir
        </button>
        <button
          className="rounded-md bg-blue-600 px-3 py-2 disabled:opacity-50"
          disabled={!keys.length}
          onClick={() =>
            download(
              "studio.zip",
              zipSync(
                Object.fromEntries(keys.map((k) => [k, strToU8(files[k])])),
              ),
            )
          }
        >
          ZIP kaydet
        </button>
      </div>
      <div className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs text-slate-300">
        <span role="status">
          {stored} · {keys.length} dosya
        </span>
        <button
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Bu tarayıcıdaki çalışma dosyaları ve değişiklikler silinsin mi?",
              )
            ) {
              set({});
              select("");
              pin("");
              list([]);
              write("");
              suggest(undefined);
              reply("");

              cmd("");
              ask("");
              check("");
              show("Terminal");
            }
          }}
        >
          Çalışmayı temizle
        </button>
      </div>
      <TestDraft />
      <CloudDraft
        draft={{ docs, name, sha, tree }}
        disabled={busy}
        restore={(d) => {
          set(d.docs);
          select(d.name);
          list(d.tree);
          pin(d.sha);
          suggest(undefined);
          reply("");
          show("Terminal");
          filter("");
          write("");
          ask("");
          cmd("");
          check("");
          warn("");
        }}
      />
      {busy && (
        <p role="status" className="p-3">
          İşlem sürüyor…
        </p>
      )}
      {error && (
        <p role="alert" className="p-3 text-amber-300">
          {error}
        </p>
      )}
      <div className="md:flex">
        {explorer && (
          <div className="max-h-72 overflow-auto border-r border-slate-700 p-3 md:max-h-[75vh] md:w-60 md:shrink-0">
            <form
              className="mb-3 flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => add(query.trim(), null, ""));
              }}
            >
              <input
                className={input}
                placeholder="Ara veya yeni dosya yolu"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
              <button
                disabled={busy || !query.trim() || tree.includes(query.trim())}
                className={button}
                aria-label="Dosya oluştur"
              >
                +
              </button>
            </form>
            <label className="block cursor-pointer text-blue-300">
              Yerel dosya aç
              <input
                type="file"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f)
                    void task(async () => {
                      if (f.size > 500000) throw Error("Dosya çok büyük.");
                      const t = new TextDecoder("utf8", { fatal: true }).decode(
                        await f.arrayBuffer(),
                      );
                      add(f.name, t, t);
                    });
                }}
              />
            </label>
            {[...keys, ...tree.filter((k) => !Object.hasOwn(docs, k))]
              .filter((k) => k.toLowerCase().includes(query.toLowerCase()))
              .map((k) => (
                <button
                  key={k}
                  disabled={busy}
                  className={
                    "block w-full break-all rounded p-2 text-left hover:bg-slate-700 " +
                    (name === k ? "bg-blue-900" : "")
                  }
                  onClick={() =>
                    Object.hasOwn(docs, k) ? select(k) : task(() => open(k))
                  }
                >
                  {changes.includes(k)
                    ? "● "
                    : Object.hasOwn(docs, k)
                      ? "✓ "
                      : ""}
                  {k}
                </button>
              ))}
          </div>
        )}
        <div className="min-w-0 flex-1">
          {doc ? (
            <>
              <div className="flex flex-wrap items-center gap-2 p-2">
                <strong className="mr-auto break-all">{name}</strong>
                <button
                  className={button}
                  onClick={() =>
                    download(name.split("/").pop()!, strToU8(doc.text))
                  }
                >
                  İndir
                </button>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    if (
                      changes.includes(name) &&
                      !confirm("Değişiklikler silinsin mi?")
                    )
                      return;
                    const next = { ...docs };
                    delete next[name];
                    set(next);
                    select(Object.keys(next)[0] ?? "");
                  }}
                >
                  Kapat
                </button>
              </div>
              <CodeMirror
                key={name}
                theme="dark"
                height="42vh"
                value={doc.text}
                extensions={language(name)}
                onChange={edit}
              />
            </>
          ) : (
            <div className="grid min-h-52 place-content-center p-6">
              <h2 className="mb-2 text-xl font-bold">Çalışmaya başla</h2>
              <p>
                GitHub’dan bir dosya aç veya dosya yolunu yazıp + düğmesine bas.
              </p>
              <p className="mt-2 text-slate-300">
                Dosyalar otomatik olarak bu cihazda saklanır. Kalıcı bir kopya
                için Sunucuya kaydet düğmesini kullanın. Gizli bilgi içeren
                dosyaları açmayın.
              </p>
            </div>
          )}
          <div className="flex flex-wrap border-y border-slate-700">
            {[
              "Terminal",
              "Stell AI",
              "Depo ajanı",
              "Değişiklikler",
              "GitHub PR",
            ].map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                className={
                  "p-3 " +
                  (tab === t ? "border-b-2 border-blue-400 text-blue-300" : "")
                }
                onClick={() => show(t)}
              >
                {t}
                {t === "Değişiklikler" ? " · " + changes.length : ""}
              </button>
            ))}
          </div>
          <div className="space-y-3 p-3">
            {tab === "Depo ajanı" ? (
              <RepoAgent
                chat={chat}
                draft={draft}
                key={sha}
                docs={docs}
                sha={sha}
                apply={(next) => {
                  set((d) => ({ ...d, ...next }));
                  select(Object.keys(next)[0]);
                  show("Değişiklikler");
                }}
              />
            ) : tab === "GitHub PR" ? (
              <StudioPublish
                sha={sha}
                docs={Object.fromEntries(changes.map((k) => [k, docs[k]]))}
              />
            ) : tab === "Terminal" ? (
              <>
                <p className="text-xs text-slate-300">
                  {sha ? "Depo ve açık dosyalar" : "Açık dosyalar"} geçici, ağ
                  erişimi kapalı bir makinede çalışır. Makine ömrü en fazla 275
                  sn. İlk 64 KiB gösterilir. Komutun yazdığı dosyalar saklanmaz.
                </p>
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-emerald-300">
                  {log}
                </pre>
                {log && (
                  <button
                    type="button"
                    className="text-blue-300"
                    onClick={() => review(log)}
                  >
                    Sohbet taslağına ekle
                  </button>
                )}
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void task(run);
                  }}
                >
                  <input
                    className={input + " font-mono"}
                    placeholder="Örn. ls -la"
                    value={command}
                    onChange={(e) => cmd(e.target.value)}
                  />
                  <button className={button} disabled={busy || !command.trim()}>
                    Çalıştır
                  </button>
                </form>
              </>
            ) : tab === "Stell AI" ? (
              <>
                <p>
                  Etkin dosya ve test çıktısı sohbetinize eklenir ve{" "}
                  {chat.target} seçimiyle işlenir. Gizli bilgi paylaşmayın.
                </p>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void task(ai);
                  }}
                >
                  <textarea
                    className={input}
                    placeholder="Kodu incele veya bir değişiklik öner…"
                    value={question}
                    onChange={(e) => ask(e.target.value)}
                  />
                  <button
                    className={button}
                    disabled={busy || !doc || !question.trim()}
                  >
                    Gönder
                  </button>
                </form>
                <div className="flex flex-wrap gap-2">
                  <input
                    className={input}
                    value={test}
                    onChange={(e) => check(e.target.value)}
                    placeholder="Test komutu · ör. python3 -m unittest"
                  />
                  <button
                    className={button}
                    disabled={busy || !doc || !question.trim() || !test.trim()}
                    onClick={() => task(agent)}
                  >
                    Ajanla düzelt ve test et
                  </button>
                </div>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all">
                  {answer}
                </pre>
                {proposal && (
                  <>
                    <pre className="max-h-64 overflow-auto">
                      {patch(proposal.name, proposal.old, proposal.text)}
                    </pre>
                    <button
                      className={button}
                      disabled={
                        name !== proposal.name || doc?.text !== proposal.old
                      }
                      onClick={() => {
                        edit(proposal.text);
                        suggest(undefined);
                        show("Değişiklikler");
                      }}
                    >
                      Dosyanın tamamını öneriyle değiştir
                    </button>
                  </>
                )}
              </>
            ) : (
              <pre className="max-h-80 overflow-auto">
                {diff() || "Bekleyen değişiklik yok."}
              </pre>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
