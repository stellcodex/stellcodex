"use client";
import * as React from "react";
import { format } from "./format";
import { apiJson } from "@/lib/api/fetch";
import { uploadFile } from "@/lib/api/files";

type Entry = { name: string; bytes: Uint8Array<ArrayBuffer> };
type Cell = { label: string; value: string; update?: (s: string) => void };
type Sheet = { name: string; rows: Cell[][] };
const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-blue-50 disabled:opacity-40";
export function downloadCopy(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function run<T>(
  buffer: ArrayBuffer,
  office: boolean,
  changes?: Record<string, string>,
  filename?: string,
) {
  return new Promise<T>((resolve, reject) => {
    const w = new Worker("/readers/archive.js");
    const stop = () => {
      clearTimeout(timer);
      w.terminate();
    };
    const timer = setTimeout(() => {
      stop();
      reject(Error());
    }, 25000);
    w.onerror = () => {
      stop();
      reject(Error());
    };
    w.onmessage = (e) => {
      stop();
      if (e.data) resolve(e.data);
      else reject(Error());
    };
    w.postMessage({ buffer, office, changes, filename });
  });
}
function officeSheets(entries: Entry[]) {
  const docs = new Map<string, Document>();
  const tags = (node: Document | Element, tag: string) =>
    Array.from(node.getElementsByTagNameNS("*", tag));
  for (const e of entries) {
    const xml = new TextDecoder().decode(e.bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml) || xml.length > 8000000) throw Error();
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (tags(doc, "parsererror").length) throw Error();
    docs.set(e.name, doc);
  }
  const shared = docs.get("xl/sharedStrings.xml"),
    strings = shared ? tags(shared, "si").map((n) => n.textContent ?? "") : [];
  const sheets: Sheet[] = [];
  const editable = (n: Element, label = ""): Cell => ({
    label,
    value: n.textContent || "",
    update: (s) => {
      n.textContent = s;
    },
  });
  for (const [path, doc] of [...docs].sort(([a], [b]) =>
    a.localeCompare(b, "en", { numeric: true }),
  )) {
    if (path.includes("worksheets/")) {
      const rows = tags(doc, "row").map((r) =>
        tags(r, "c").map((c) => {
          const label = c.getAttribute("r") || "",
            v = tags(c, "v")[0]?.textContent || "",
            t = c.getAttribute("t");
          const value =
            t === "s"
              ? (strings[Number(v)] ?? "")
              : t === "inlineStr"
                ? c.textContent || ""
                : v;
          if (tags(c, "f").length)
            return { label, value: value || "=" + tags(c, "f")[0].textContent };
          return {
            label,
            value,
            update: (s: string) => {
              const ns = c.namespaceURI,
                inline = doc.createElementNS(ns, "is"),
                text = doc.createElementNS(ns, "t");
              text.textContent = s;
              inline.append(text);
              c.setAttribute("t", "inlineStr");
              c.replaceChildren(inline);
            },
          };
        }),
      );
      sheets.push({
        name: "Sayfa " + (sheets.length + 1) + " · " + path.split("/").pop(),
        rows,
      });
    } else if (path === "content.xml") {
      sheets.push({
        name: "Belge metni",
        rows: tags(doc, "p").map((n) => [
          { label: "", value: n.textContent || "" },
        ]),
      });
    } else if (path.startsWith("ppt/") || path.startsWith("word/")) {
      sheets.push({
        name: path.startsWith("ppt/")
          ? "Slayt " + (sheets.length + 1)
          : "Belge",
        rows: tags(doc, "p")
          .map((p) => tags(p, "t").map((n) => editable(n)))
          .filter((r) => r.length),
      });
    }
  }
  if (
    !sheets.length ||
    sheets.reduce((a, b) => a + b.rows.length + b.rows.flat().length, 0) > 30000
  )
    throw Error();
  return {
    sheets,
    serialize: () =>
      Object.fromEntries(
        [...docs].map(([k, v]) => [
          k,
          new XMLSerializer().serializeToString(v),
        ]),
      ),
  };
}
function ArchivePreview({ entry, close }: { entry: Entry; close: () => void }) {
  const [url, setUrl] = React.useState("");
  React.useEffect(() => {
    const url = URL.createObjectURL(new Blob([entry.bytes]));
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [entry]);
  return (
    <div
      role="dialog"
      aria-label="Arşiv önizleme"
      className="fixed inset-2 z-50 flex flex-col gap-3 rounded-xl border bg-white p-5 shadow-lg md:inset-12"
    >
      <div className="flex items-center justify-between gap-3">
        <strong className="truncate">{entry.name}</strong>
        <button className={btn} onClick={close}>
          Kapat
        </button>
      </div>
      {format(entry.name) === "text" ? (
        <pre className="overflow-auto whitespace-pre-wrap break-all">
          {new TextDecoder().decode(entry.bytes.subarray(0, 250000))}
          {entry.bytes.length > 250000 ? "…" : ""}
        </pre>
      ) : (
        url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={entry.name}
            className="min-h-0 flex-1 object-contain"
          />
        )
      )}
    </div>
  );
}
export function FileTools({
  id,
  name,
  mode,
  shared,
}: {
  id: string;
  name: string;
  mode: string;
  shared?: string;
}) {
  const [preview, show] = React.useState<Entry>();
  const [entries, setEntries] = React.useState<Entry[]>([]),
    [message, msg] = React.useState("Hazırlanıyor…"),
    [page, setPage] = React.useState(0),
    [url, setUrl] = React.useState(""),
    [busy, lock] = React.useState(false);
  const [book, setBook] = React.useState<ReturnType<typeof officeSheets>>();
  const source = React.useRef<ArrayBuffer>(new ArrayBuffer(0)),
    text = React.useRef("");
  const local = shared?.startsWith("blob:");
  const ext = name.split(".").pop()!.toLowerCase();
  React.useEffect(() => {
    let active = true,
      local = "";
    async function load() {
      const r = await fetch(
        shared || "/api/v1/files/" + encodeURIComponent(id) + "/content",
      );
      if (!r.ok) throw Error();
      const b = await r.arrayBuffer();
      if (!active) return;
      source.current = b;
      if (mode === "archive" || mode === "office") {
        const data = await run<Entry[]>(b, mode === "office", undefined, name);
        if (!active) return;
        if (mode === "archive") setEntries(data);
        else setBook(officeSheets(data));
      } else if (mode === "text") {
        if (b.byteLength > 3000000) throw Error();
        text.current = new TextDecoder().decode(b);
        setUrl("text");
      } else {
        const mime =
          (
            {
              m4v: "mp4",
              mov: "quicktime",
              ogv: "ogg",
              mp3: "mpeg",
              m4a: "mp4",
              mkv: "x-matroska",
            } as Record<string, string>
          )[ext] || ext;
        local = URL.createObjectURL(new Blob([b], { type: mode + "/" + mime }));
        setUrl(local);
      }
      msg("");
    }
    load().catch(() => {
      if (active)
        msg(
          "Dosya açılamadı. Biçim, şifreleme, boyut veya güvenlik sınırını kontrol edin.",
        );
    });
    return () => {
      active = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [ext, id, mode, name, shared]);
  async function save(list?: Entry[]) {
    lock(true);
    msg("Kaydediliyor…");
    let saved = 0;
    try {
      if (local) {
        const bytes = book
          ? await run<Uint8Array<ArrayBuffer>>(
              source.current,
              true,
              book.serialize(),
            )
          : text.current;
        downloadCopy(new Blob([bytes]), "Kopya - " + name);
        msg("Kopya indirildi.");
        return;
      }
      const disk = await apiJson<{
        items: { id: string; parent: string; trashed: boolean }[];
      }>("/drive");
      const parent = disk.items.find((i) => i.id === id && !i.trashed)?.parent;
      if (!parent) throw Error("Kaynak klasör bulunamadı.");
      const create = async (name: string, parent: string) =>
        (
          await apiJson<{ id: string }>("/drive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "folder", name, parent }),
          })
        ).id;
      if (list) {
        const dirs = new Map<string, string>();
        const root =
          list === entries
            ? await create(
                name + " - " + Date.now().toString().slice(-6),
                parent,
              )
            : parent;
        for (const e of list) {
          const parts = e.name.split("/"),
            filename = parts.pop()!;
          let target = root,
            path = "";
          if (list === entries)
            for (const p of parts) {
              path += "/" + p;
              if (!dirs.has(path)) dirs.set(path, await create(p, target));
              target = dirs.get(path)!;
            }
          await uploadFile(new File([e.bytes], filename), {
            projectId: target,
          });
          saved++;
          msg(saved + " / " + list.length);
        }
      } else {
        const data = book
          ? await run<Uint8Array<ArrayBuffer>>(
              source.current,
              true,
              book.serialize(),
            )
          : text.current;
        await uploadFile(new File([data], "Kopya - " + name), {
          projectId: parent,
        });
        saved++;
      }
      msg(saved + " dosya kaynak klasöre kaydedildi.");
    } catch (e) {
      msg(
        saved +
          " dosya kaydedildi. " +
          (e instanceof Error ? e.message : "İşlem durdu."),
      );
    } finally {
      lock(false);
    }
  }
  const sheet = book?.sheets[page];
  return (
    <section className="flex h-full min-h-96 flex-col rounded-xl border bg-slate-50 text-slate-900">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white p-3">
        <button className={btn} onClick={() => history.back()}>
          ← Geri
        </button>
        <strong className="flex-1 truncate">{name}</strong>
        {(book || url === "text") && (
          <button
            className={btn}
            disabled={busy}
            onClick={async () => {
              lock(true);
              msg("PDF hazırlanıyor…");
              try {
                const { textPdf } = await import("./convert");
                const content = book
                  ? book.sheets
                      .map((s) =>
                        s.rows
                          .map((r) =>
                            r
                              .map((c) => c.value)
                              .join(ext === "xlsx" ? "   " : ""),
                          )
                          .join("\n"),
                      )
                      .join("\n\n")
                  : text.current;
                downloadCopy(
                  await textPdf(content),
                  name.replace(/\.[^.]+$/, "") + ".pdf",
                );
                msg("Metin PDF olarak indirildi. Özgün sayfa düzeni korunmaz.");
              } catch {
                msg("PDF oluşturulamadı. Metin sınırı 200.000 karakter.");
              } finally {
                lock(false);
              }
            }}
          >
            Metni PDF indir
          </button>
        )}
        {!shared && entries.length > 0 && (
          <button
            className={btn}
            disabled={busy}
            onClick={() => void save(entries)}
          >
            Tümünü yeni klasöre çıkar
          </button>
        )}
        {(!shared || local) &&
          ((book && !ext.startsWith("od")) || url === "text") && (
            <button disabled={busy} className={btn} onClick={() => void save()}>
              {local ? "Kopyayı indir" : "Kopya kaydet"}
            </button>
          )}
      </header>
      {message && (
        <p role="status" className="p-3 text-sm">
          {message}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {preview && (
          <ArchivePreview entry={preview} close={() => show(undefined)} />
        )}
        {entries.map((e) => (
          <div
            key={e.name}
            className="flex items-center gap-3 border-b bg-white p-2 text-sm"
          >
            <span className="flex-1 break-all">{e.name}</span>
            {e.bytes.length.toLocaleString("tr")} B
            {["text", "image"].includes(format(e.name) || "") && (
              <button className={btn} onClick={() => show(e)}>
                Önizle
              </button>
            )}
            <button
              className={btn}
              disabled={busy}
              style={
                shared &&
                (!local ||
                  !(
                    format(e.name) ||
                    /\.(step|stp|stl|obj|igs|iges)$/i.test(e.name)
                  ))
                  ? { display: "none" }
                  : undefined
              }
              onClick={() =>
                local
                  ? downloadCopy(new Blob([e.bytes]), e.name.split("/").pop()!)
                  : void save([e])
              }
            >
              Çıkar
            </button>
          </div>
        ))}
        {sheet && book && (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <select
                className={btn}
                onChange={(e) => setPage(Number(e.target.value))}
              >
                {book.sheets.map((s, i) => (
                  <option key={i} value={i}>
                    {s.name}
                  </option>
                ))}
              </select>
              <small>
                Metin görünümü ·{" "}
                {(shared && !local) || ext.startsWith("od")
                  ? "Salt okunur"
                  : ext === "xlsx"
                    ? "Değişen hücreler metin olur. Formüller hesaplanmaz."
                    : "Metne tıklayarak düzenleyin."}
              </small>
            </div>
            <article
              key={page}
              className="mx-auto w-fit min-w-[75%] bg-white p-6 shadow"
            >
              {sheet.rows.map((row, i) => (
                <div key={i} className={ext === "xlsx" ? "flex" : "my-2"}>
                  {row.map((c, j) => (
                    <span
                      key={j}
                      className={
                        c.label
                          ? "inline-flex w-44 shrink-0 flex-col border p-1"
                          : "whitespace-pre-wrap"
                      }
                    >
                      <small className="text-slate-500">{c.label}</small>
                      <span
                        className="min-h-6 break-words focus:bg-blue-50"
                        contentEditable={
                          (!shared || local) && c.update
                            ? "plaintext-only"
                            : false
                        }
                        suppressContentEditableWarning
                        onInput={(e) => {
                          c.value = e.currentTarget.textContent || "";
                          c.update?.(c.value);
                        }}
                      >
                        {c.value}
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </article>
          </>
        )}
        {url === "text" ? (
          <textarea
            readOnly={!!shared && !local}
            className="h-full w-full bg-white p-5 font-mono"
            defaultValue={text.current}
            onChange={(e) => (text.current = e.target.value)}
          />
        ) : (
          url &&
          React.createElement(mode, {
            src: url,
            controls: true,
            className: "h-full max-h-[72vh] w-full",
            onError: () =>
              msg("Tarayıcı bu ses veya video kodlamasını desteklemiyor."),
          })
        )}
      </div>
    </section>
  );
}

export async function documentText(bytes: ArrayBuffer, name: string) {
  const book = officeSheets(await run<Entry[]>(bytes, true, undefined, name));
  return book.sheets
    .map((s) =>
      s.rows
        .map((r) =>
          r.map((c) => c.value).join(/\.(xlsx|ods)$/i.test(name) ? "   " : ""),
        )
        .join("\n"),
    )
    .join("\n\n");
}
