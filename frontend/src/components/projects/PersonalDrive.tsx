"use client";

import { DriveShare } from "./DriveShare";
import { format } from "../viewer/format";
import * as React from "react";
import { useRouter } from "next/navigation";
import { apiJson } from "@/lib/api/fetch";
import { uploadFile } from "@/lib/api/files";

type Item = {
  id: string;
  kind: "file" | "folder";
  name: string;
  parent: string;
  date: string;
  size?: number;
  model?: boolean;
  thumbnail?: boolean;
  trashed?: boolean;
  status?: string;
};
type Drive = { used: number; quota: number; items: Item[] };
const root = "default";
const link = (f: Item) => "/api/v1/files/" + encodeURIComponent(f.id);
const size = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(2) + " GB"
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + " MB"
      : n >= 1000
        ? Math.ceil(n / 1000) + " KB"
        : n + " B";
const date = (s: string) => (s ? new Date(s).toLocaleDateString("tr-TR") : "");
const btn =
  "inline-flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm hover:bg-blue-50 disabled:opacity-40";
function Folder({ small = false }: { small?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 80 64"
      width={small ? 22 : 76}
      className="shrink-0"
    >
      <path fill="#e99c24" d="M3 12Q3 5 10 5H29L38 13H70Q77 13 77 20V51H3Z" />
      <rect x="8" y="17" width="64" height="30" rx="3" fill="#fff7db" />
      <path d="M2 23H78L75 54Q75 59 69 59H11Q5 59 5 54Z" fill="#ffcb55" />
      <path d="M7 52H73V55H7Z" fill="#ffbd3c" />
    </svg>
  );
}
function ModelIcon({ item }: { item: Item }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [image, setImage] = React.useState("");
  const { id, name, model, thumbnail } = item;
  React.useEffect(() => {
    const c = new AbortController();
    const obs = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      obs.disconnect();
      import("./modelImage")
        .then((m) => m.modelImage(id, name, !!model, c.signal))
        .then((src) => {
          if (!c.signal.aborted) setImage(src);
        })
        .catch(() => {
          if (!c.signal.aborted && thumbnail)
            setImage("/api/v1/files/" + encodeURIComponent(id) + "/thumbnail");
        });
    });
    obs.observe(ref.current!);
    return () => {
      obs.disconnect();
      c.abort();
    };
  }, [id, name, model, thumbnail]);
  return (
    <span
      ref={ref}
      className="grid h-full w-full min-h-0 grid-rows-1 place-items-center"
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={name + " 3D önizleme"}
          className="h-full w-full object-contain"
          draggable={false}
          src={image}
        />
      ) : (
        <span className="rounded-lg border bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {name.split(".").pop()?.toUpperCase()}
        </span>
      )}
    </span>
  );
}
function Icon({
  item,
  small = false,
  detail = false,
}: {
  item: Item;
  small?: boolean;
  detail?: boolean;
}) {
  if (item.kind === "folder") return <Folder small={small} />;
  if (
    item.model ||
    (format(item.name) === "mesh" &&
      (detail ||
        (!/\.sld(prt|asm)$/i.test(item.name) &&
          (item.size ?? 0) < 8 * 1024 * 1024)))
  )
    return small ? (
      <span className="block size-8">
        <ModelIcon key={item.id} item={item} />
      </span>
    ) : (
      <ModelIcon key={item.id} item={item} />
    );
  if (item.thumbnail || /\.(png|jpe?g|gif|webp|bmp)$/i.test(item.name))
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt=""
        loading="lazy"
        draggable={false}
        className={
          small
            ? "size-7 object-contain"
            : "h-full w-full min-h-0 object-contain"
        }
        src={link(item) + (item.thumbnail ? "/thumbnail" : "/content")}
      />
    );
  const ext = item.name.split(".").pop()?.toUpperCase();
  return (
    <span
      className={
        (small ? "w-8 py-1 text-[9px]" : "w-20 py-5 text-xs") +
        " block truncate rounded-lg border border-slate-200 bg-slate-50 text-center font-semibold text-blue-700"
      }
    >
      {ext}
    </span>
  );
}
function Preview({ item }: { item: Item }) {
  const [body, setBody] = React.useState("");
  const text =
    /\.(txt|csv|md|json|nc|gcode|log|tsv)$/i.test(item.name) &&
    (item.size || 0) < 1e6;
  React.useEffect(() => {
    if (!text) return;
    const ac = new AbortController();
    void fetch(link(item) + "/content", { signal: ac.signal })
      .then((r) => (r.ok ? r.text() : ""))
      .then(setBody)
      .catch(() => {});
    return () => ac.abort();
  }, [item, text]);
  return (
    <div className="grid h-56 grid-rows-1 place-items-center overflow-auto rounded-lg border bg-white p-2">
      {text ? (
        <pre className="w-full self-start whitespace-pre-wrap break-all text-xs">
          {body}
        </pre>
      ) : (
        <Icon item={item} detail />
      )}
    </div>
  );
}
export function PersonalDrive({ folder = root }: { folder?: string }) {
  const router = useRouter();
  const [data, setData] = React.useState<Drive>();
  const [selected, setSelected] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [sharing, share] = React.useState<Item>();
  const [bin, setBin] = React.useState(false);
  const [list, setList] = React.useState(false);
  const [preview, setPreview] = React.useState(true);
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [drag, setDrag] = React.useState(false);
  const [menu, setMenu] = React.useState<{
    x: number;
    y: number;
    item?: Item;
  }>();
  const [form, setForm] = React.useState<{
    mode: "new" | "rename" | "move";
    item?: Item;
  }>();
  const [value, setValue] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  const lock = React.useRef(false);
  const serial = React.useRef(0);
  const refresh = React.useCallback(async () => {
    const n = ++serial.current;
    try {
      const d = await apiJson<Drive>("/drive");
      if (n === serial.current) setData(d);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Disk açılamadı.");
    }
  }, []);
  React.useEffect(() => {
    void refresh();
  }, [refresh]);
  React.useEffect(() => {
    const dismiss = () => setMenu(undefined);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dismiss();
        setForm(undefined);
        setSelected("");
      }
    };
    window.addEventListener("click", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("click", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const items = data?.items ?? [];
  const folders = items.filter((f) => f.kind === "folder" && !f.trashed);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path = (id: string) => {
    const result: Item[] = [];
    const seen = new Set<string>();
    while (byId.has(id) && !seen.has(id)) {
      seen.add(id);
      const f = byId.get(id)!;
      result.unshift(f);
      id = f.parent;
    }
    return result;
  };
  const trail = path(folder);
  const missing = !!data && folder !== root && !byId.has(folder);
  const visible = items
    .filter(
      (f) =>
        (bin ? f.trashed : !f.trashed && f.parent === folder) &&
        f.name
          .toLocaleLowerCase("tr")
          .includes(query.trim().toLocaleLowerCase("tr")),
    )
    .sort(
      (a, b) =>
        Number(a.kind === "file") - Number(b.kind === "file") ||
        a.name.localeCompare(b.name, "tr", { numeric: true }),
    );
  const active = visible.find((f) => f.id === selected);
  function go(id: string) {
    if (busy) return;
    setSelected("");
    setQuery("");
    setBin(false);
    setMenu(undefined);
    if (folder !== id)
      router.push(
        id === root ? "/projects" : "/projects/" + encodeURIComponent(id),
      );
  }
  function open(f: Item) {
    if (bin) return;
    if (f.kind === "folder") go(f.id);
    else if (format(f.name) || (f.model && f.status === "ready"))
      router.push("/files/" + encodeURIComponent(f.id) + "/viewer");
    else {
      setSelected(f.id);
      setPreview(true);
      if (
        !f.thumbnail &&
        !/\.(png|jpe?g|gif|webp|bmp|txt|csv|md|json|nc|gcode|log|tsv)$/i.test(
          f.name,
        )
      )
        download(f);
    }
  }
  function download(f: Item) {
    const a = document.createElement("a");
    a.href = link(f) + "/content";
    a.download = f.name;
    a.click();
  }
  async function change(payload: object) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setForm(undefined);
    try {
      const r = await apiJson<{ id: string; freed?: number }>(
        "ids" in payload ? "/drive/purge" : "/drive",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      await refresh();
      setSelected(r.id);
      if (r.freed !== undefined)
        setNotice("Kalıcı olarak silindi. " + size(r.freed) + " alan açıldı.");
      if ("trashed" in payload)
        setNotice(payload.trashed ? "Çöp kutusuna taşındı." : "Geri yüklendi.");
      setQuery("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "İşlem tamamlanamadı.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function edit(mode: "new" | "rename" | "move", item?: Item) {
    setValue(mode === "rename" ? item!.name : mode === "move" ? root : "");
    setForm({ mode, item });
  }
  async function upload(files: File[], target = folder) {
    if (lock.current || bin || missing || !files.length) return;
    lock.current = true;
    setBusy(true);
    setQuery("");
    setMenu(undefined);
    const errors: string[] = [];
    let last = "";
    try {
      for (const [i, file] of files.entries()) {
        const prefix = i + 1 + "/" + files.length + " · " + file.name;
        setNotice(prefix + " hazırlanıyor…");
        try {
          const result = await uploadFile(file, {
            projectId: target,
            onProgress: ({ progress }) =>
              setNotice(
                prefix +
                  (progress === 100 ? " kaydediliyor…" : " %" + progress),
              ),
          });
          last = result.file_id;
        } catch (e) {
          errors.push(
            file.name +
              " — " +
              (e instanceof Error ? e.message : "Yüklenemedi."),
          );
        }
      }
      await refresh();
      setSelected(last);
      setNotice(
        errors.length
          ? errors.join(" · ")
          : files.length +
              " dosya kaydedildi · " +
              (byId.get(target)?.name ?? "Diskim"),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function drop(e: React.DragEvent, target = folder) {
    e.preventDefault();
    e.stopPropagation();
    setDrag(false);
    if (bin || busy || missing) return;
    const id = e.dataTransfer.getData("application/x-stell-item");
    const item = items.find((f) => f.id === id);
    if (item) {
      if (item.id !== target && item.parent !== target)
        void change({ id, kind: item.kind, parent: target });
      return;
    }
    void upload(Array.from(e.dataTransfer.files), target);
  }
  function menuAt(e: React.MouseEvent, item?: Item) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setSelected(item?.id ?? "");
    setMenu({
      x: Math.max(4, Math.min(e.clientX, window.innerWidth - 234)),
      y: Math.max(4, Math.min(e.clientY, window.innerHeight - 320)),
      item,
    });
  }
  function trash(f: Item) {
    setMenu(undefined);
    if (
      f.kind === "folder" &&
      !window.confirm(
        "“" +
          f.name +
          "” klasörü, alt klasörleri ve dosyalarıyla birlikte çöp kutusuna taşınsın mı?",
      )
    )
      return;
    void change({ kind: f.kind, id: f.id, trashed: true });
  }
  const binIds = items.filter((f) => f.trashed).map((f) => f.id);
  function purge(f?: Item) {
    setMenu(undefined);
    if (!bin || busy || !binIds.length) return;
    const target = f
      ? "“" +
        f.name +
        "”" +
        (f.kind === "folder" ? " klasörü tüm içeriğiyle" : "")
      : "Çöp kutusundaki " +
        binIds.length +
        " öğenin tamamı (arama dışında kalanlar ve klasör içerikleri dahil)";
    if (
      window.confirm(
        target + " kalıcı olarak silinsin mi? Bu işlem geri alınamaz.",
      )
    )
      void change({ ids: f ? [f.id] : binIds, empty: !f });
  }
  function actions(f: Item) {
    const action = "rounded-md px-3 py-2 text-left text-sm hover:bg-blue-50";
    if (bin)
      return (
        <>
          <button
            className={btn}
            onClick={() =>
              void change({ kind: f.kind, id: f.id, trashed: false })
            }
          >
            Geri yükle
          </button>
          <button
            className={action + " text-red-700"}
            disabled={busy}
            onClick={() => purge(f)}
          >
            Kalıcı sil
          </button>
        </>
      );
    return (
      <>
        <button className={action} onClick={() => open(f)}>
          {f.model ? "3D aç" : "Aç"}
        </button>
        {f.kind === "file" && (
          <button className={action} onClick={() => download(f)}>
            İndir
          </button>
        )}
        {f.kind === "file" && (
          <button
            className={action}
            onClick={() => {
              setMenu(undefined);
              share(f);
            }}
          >
            Paylaş
          </button>
        )}
        <button className={action} onClick={() => edit("rename", f)}>
          Yeniden adlandır
        </button>
        <button className={action} onClick={() => edit("move", f)}>
          Taşı
        </button>
        {f.kind === "file" && (
          <>
            <button
              className={action}
              onClick={() => router.push("/files/" + encodeURIComponent(f.id))}
            >
              Dosya ayrıntıları
            </button>
          </>
        )}
        <button className={action + " text-red-700"} onClick={() => trash(f)}>
          Çöp kutusuna taşı
        </button>
      </>
    );
  }
  const tools = (
    <>
      <button
        className={btn}
        disabled={busy || missing || !data}
        onClick={() => edit("new")}
      >
        <Folder small />
        Yeni klasör
      </button>
      <button
        className={btn + " !border-blue-700 !bg-blue-700 !text-white"}
        disabled={busy || missing || !data}
        onClick={() => input.current?.click()}
      >
        ↑ Dosya yükle
      </button>
    </>
  );
  const back = () => {
    if (bin) {
      setBin(false);
      setSelected("");
      setQuery("");
    } else go(byId.get(folder)?.parent ?? root);
  };
  return (
    <div
      className="flex min-h-[530px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 md:h-[calc(100dvh-128px)]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => drop(e)}
    >
      <input
        hidden
        multiple
        type="file"
        ref={input}
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 p-3">
        <button
          aria-label="Üst klasör"
          className={btn}
          disabled={!bin && folder === root}
          onClick={back}
        >
          ↑
        </button>
        <nav className="flex min-w-40 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
          <button onClick={() => go(root)} onDrop={(e) => drop(e, root)}>
            Diskim (C:)
          </button>
          {bin
            ? " › Geri Dönüşüm Kutusu"
            : trail.map((f) => (
                <React.Fragment key={f.id}>
                  <span>›</span>
                  <button
                    onClick={() => go(f.id)}
                    onDrop={(e) => drop(e, f.id)}
                  >
                    {f.name}
                  </button>
                </React.Fragment>
              ))}
        </nav>
        <input
          type="search"
          aria-label="Klasörde ara"
          placeholder="Bu klasörde ara"
          className="min-w-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
        {!bin && tools}
        {bin && (
          <button
            className={btn + " text-red-700 disabled:opacity-50"}
            disabled={busy || !binIds.length}
            onClick={() => purge()}
          >
            Çöp kutusunu boşalt
          </button>
        )}
        <button className={btn} onClick={() => void refresh()}>
          Yenile
        </button>
        <div className="flex-1" />
        <button className={btn} onClick={() => setList(!list)}>
          {list ? "Simgeler" : "Liste"}
        </button>
        <button
          aria-pressed={preview}
          className={btn + " aria-pressed:bg-blue-50"}
          onClick={() => setPreview(!preview)}
        >
          Önizleme
        </button>
        <button
          className={btn}
          onClick={() => {
            setBin(!bin);
            setQuery("");
            setSelected("");
          }}
        >
          {bin ? "Klasöre dön" : "Çöp kutusu"}
        </button>
      </div>
      {notice && (
        <p
          role="status"
          className="break-words border-b bg-blue-50 px-4 py-2 text-sm"
        >
          {notice}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="hidden w-48 shrink-0 overflow-auto border-r border-slate-200 bg-slate-50 p-2 lg:block">
          <button
            onClick={() => go(root)}
            onDrop={(e) => drop(e, root)}
            className="w-full rounded-md px-3 py-2 text-left font-semibold hover:bg-blue-100"
          >
            Diskim (C:)
          </button>
          {folders
            .filter(
              (f) => f.parent === root || trail.some((t) => t.id === f.parent),
            )
            .sort((a, b) =>
              path(a.id)
                .map((t) => t.name)
                .join("/")
                .localeCompare(
                  path(b.id)
                    .map((t) => t.name)
                    .join("/"),
                  "tr",
                ),
            )
            .map((f) => (
              <button
                key={f.id}
                title={f.name}
                onClick={() => go(f.id)}
                onDrop={(e) => drop(e, f.id)}
                aria-current={!bin && folder === f.id ? "page" : undefined}
                style={{ paddingLeft: Math.min(path(f.id).length * 12, 64) }}
                className="flex w-full items-center gap-2 rounded-md py-2 text-sm hover:bg-blue-50 aria-[current=page]:bg-blue-100"
              >
                <Folder small />
                <span className="truncate">{f.name}</span>
              </button>
            ))}
        </aside>
        <main
          aria-label="Disk içeriği"
          className={
            "min-h-64 min-w-0 flex-1 overflow-auto p-3 " +
            (drag ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : "")
          }
          onDragOver={(e) => {
            e.preventDefault();
            if (!bin) setDrag(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node))
              setDrag(false);
          }}
          onContextMenu={(e) => menuAt(e)}
          onClick={() => setSelected("")}
        >
          {missing ? (
            <p>Klasör bulunamadı.</p>
          ) : !data ? (
            <p>Disk açılıyor…</p>
          ) : !visible.length ? (
            <p className="py-16 text-center text-sm text-slate-500">
              {query
                ? "Sonuç bulunamadı."
                : bin
                  ? "Çöp kutusu boş."
                  : "Dosyaları buraya bırakın veya yeni klasör oluşturun."}
            </p>
          ) : null}
          <div
            className={
              list
                ? "grid gap-1"
                : "grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2"
            }
          >
            {visible.map((f) => (
              <button
                key={f.id}
                title={f.name}
                draggable={!busy && !bin}
                onDragStart={(e) =>
                  e.dataTransfer.setData("application/x-stell-item", f.id)
                }
                onDrop={(e) => drop(e, f.kind === "folder" ? f.id : folder)}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelected(f.id);
                  setMenu(undefined);
                  if (
                    e.detail === 0 ||
                    (window.matchMedia("(pointer:coarse)").matches &&
                      f.kind === "folder")
                  )
                    open(f);
                }}
                onDoubleClick={() => open(f)}
                onContextMenu={(e) => menuAt(e, f)}
                onKeyDown={(e) => {
                  if (e.key === "Delete" && !bin && !e.repeat && !busy)
                    trash(f);
                  if (e.key === "F2" && !bin) edit("rename", f);
                }}
                aria-pressed={selected === f.id}
                className={
                  "flex min-w-0 items-center gap-2 rounded-lg border border-transparent p-2 hover:bg-blue-50 aria-pressed:border-blue-300 aria-pressed:bg-blue-100 " +
                  (list ? "text-left" : "flex-col")
                }
              >
                <span
                  className={
                    list
                      ? "grid w-9 place-items-center"
                      : "grid h-24 w-full grid-rows-1 place-items-center overflow-hidden"
                  }
                >
                  <Icon item={f} small={list} />
                </span>
                <span
                  className={
                    "min-w-0 break-all text-sm " +
                    (list ? "flex-1 truncate" : "line-clamp-2")
                  }
                >
                  {f.name}
                </span>
                {list && (
                  <>
                    <span className="text-xs text-slate-500">
                      {f.kind === "folder" ? "Klasör" : size(f.size ?? 0)}
                    </span>
                    <span className="hidden w-28 text-right text-xs text-slate-500 sm:block">
                      {date(f.date)}
                    </span>
                  </>
                )}
              </button>
            ))}
          </div>
        </main>
        {preview && !active && (
          <aside className="hidden shrink-0 flex-col justify-center gap-2 border-l border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-500 md:flex md:w-72">
            <strong className="text-slate-700">Önizleme</strong>
            <span>Bir öğeye tıklayın. Açmak için çift tıklayın.</span>
            <span className="mt-4 text-xs">
              Dosyaları açık klasöre sürükleyebilirsiniz.
            </span>
          </aside>
        )}
        {preview && active && (
          <aside className="shrink-0 overflow-auto border-l border-slate-200 bg-slate-50 p-4 md:w-72">
            <Preview key={active.id} item={active} />
            <h2 className="my-3 break-all text-sm font-semibold">
              {active.name}
            </h2>
            <p className="mb-3 text-xs text-slate-600">
              {active.kind === "folder"
                ? bin
                  ? "Klasör ve içeriği"
                  : items.filter((f) => f.parent === active.id && !f.trashed)
                      .length + " öğe"
                : size(active.size ?? 0)}{" "}
              · {date(active.date)}
            </p>
            <div className="grid">{actions(active)}</div>
          </aside>
        )}
      </div>
      {sharing && (
        <DriveShare
          id={sharing.id}
          name={sharing.name}
          close={() => share(undefined)}
        />
      )}
      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
        <span>{visible.length} öğe</span>
        {active && <span>1 seçili</span>}
        <div className="flex-1" />
        {data && (
          <>
            <progress
              className="h-2 w-32 accent-blue-600"
              value={data.used}
              max={data.quota}
            />
            <span>
              {size(data.used)} / {size(data.quota)} kişisel kota
            </span>
          </>
        )}
      </footer>
      {menu && (
        <div
          role="group"
          aria-label="Bağlam menüsü"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 grid max-h-[90vh] w-56 gap-1 overflow-auto rounded-xl border bg-white p-2 shadow-xl"
        >
          {menu.item ? (
            actions(menu.item)
          ) : bin ? (
            <button className={btn} onClick={back}>
              Klasöre dön
            </button>
          ) : (
            tools
          )}
        </div>
      )}
      {form && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/25 p-4">
          <form
            role="dialog"
            className="grid w-full max-w-sm gap-4 rounded-xl bg-white p-5 shadow-xl"
            onSubmit={(e) => {
              e.preventDefault();
              const f = form.item;
              void change({
                id: f?.id,
                kind: f?.kind ?? "folder",
                name: form.mode === "move" ? undefined : value,
                parent:
                  form.mode === "move"
                    ? value
                    : form.mode === "new"
                      ? folder
                      : undefined,
              });
            }}
          >
            <h2 className="font-semibold">
              {form.mode === "new"
                ? "Yeni klasör"
                : form.mode === "move"
                  ? "Hedef klasör"
                  : "Yeniden adlandır"}
            </h2>
            {form.mode === "move" ? (
              <select
                aria-label="Hedef"
                className={btn}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              >
                <option value={root}>Diskim (C:)</option>
                {folders
                  .filter(
                    (f) => !path(f.id).some((t) => t.id === form.item?.id),
                  )
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {path(f.id)
                        .map((t) => t.name)
                        .join(" / ")}
                    </option>
                  ))}
              </select>
            ) : (
              <input
                autoFocus
                required
                maxLength={255}
                aria-label="Ad"
                className={btn}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={btn}
                onClick={() => setForm(undefined)}
              >
                İptal
              </button>
              <button
                className={btn + " !bg-blue-700 !text-white"}
                type="submit"
              >
                Kaydet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
