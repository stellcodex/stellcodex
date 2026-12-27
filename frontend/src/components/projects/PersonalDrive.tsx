"use client";

import { BatchConvert } from "../viewer/BatchConvert";
import { targets } from "../viewer/batchTypes";
import "./driveTheme.css";
import { OrganizeDialog } from "./OrganizeDialog";
import { DriveDialog, type Tags } from "./DriveDialog";
import { quickAccess } from "./quickAccess";
import Link from "next/link";
import { DriveShare } from "./DriveShare";
import { format } from "../viewer/format";
import { BatchShare } from "./BatchShare";
import * as React from "react";
import { useRouter } from "next/navigation";
import { apiJson } from "@/lib/api/fetch";
import { uploadFile } from "@/lib/api/files";
import { readDriveIndex, canUploadTo, unconfirmedFiles } from "./driveTools";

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
function extension(f: Item) {
  return f.kind === "folder"
    ? ""
    : /\.([^.]+)$/.exec(f.name)?.[1].toLowerCase() || "—";
}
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
function waitingForStep(item: Item) {
  return item.kind === "file" && /\.ste?p$/i.test(item.name) &&
    (item.status === "queued" || item.status === "running");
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
  if (waitingForStep(item)) return <span className="text-xs text-teal-700">3B hazırlanıyor…</span>;
  if (item.status === "failed" && /\.ste?p$/i.test(item.name))
    return <span className="text-xs text-amber-800">Önizleme yok</span>;
  if (item.model && item.thumbnail)
    return <img alt={item.name + " 3B önizleme"} loading="lazy" decoding="async"
      className="max-h-full max-w-full object-contain" src={link(item) + "/thumbnail"} />;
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
  const ext = extension(item).toUpperCase();
  const tone =
    format(item.name) === "archive"
      ? "bg-amber-50 text-amber-900 border-amber-300"
      : ext === "PDF"
        ? "bg-red-50 text-red-700 border-red-200"
        : ext === "XLSX"
          ? "bg-green-50 text-green-800 border-green-200"
          : ext === "PPTX"
            ? "bg-orange-50 text-orange-800 border-orange-200"
            : format(item.name) === "video"
              ? "bg-violet-50 text-violet-700 border-violet-200"
              : "bg-blue-50 text-blue-800 border-blue-200";
  return (
    <span
      className={
        (small ? "w-8 py-1 text-[9px]" : "w-20 py-5 text-xs") +
        " block truncate rounded-lg border text-center font-semibold " +
        tone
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
  const [theme, setTheme] = React.useState("light");
  const [dark, night] = React.useState(false);
  const [tags, setTags] = React.useState<Tags>({});
  const [tool, setTool] = React.useState<{ rows: Item[]; compare: boolean }>();
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => night(media.matches);
    sync();
    media.addEventListener("change", sync);
    void quickAccess("sc-drive-theme")
      .then(([v]) => setTheme(v || "light"))
      .catch(() => {});
    void quickAccess("sc-drive-tags")
      .then(([json]) => {
        const saved = JSON.parse(json || "{}");
        if (
          saved &&
          typeof saved === "object" &&
          Object.values(saved).every(
            (v) => Array.isArray(v) && v.every((t) => typeof t === "string"),
          )
        )
          setTags(saved);
      })
      .catch(() => {});
    return () => media.removeEventListener("change", sync);
  }, []);
  const [organize, arrange] = React.useState<Item[]>();
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    void quickAccess("sc-notes")
      .then(([json]) => {
        const parsed = JSON.parse(json || "{}");
        if (
          parsed &&
          typeof parsed === "object" &&
          Object.values(parsed).every((x) => typeof x === "string")
        )
          setNotes(parsed);
      })
      .catch(() => {});
  }, []);
  const [convertRows, convertFiles] = React.useState<Item[]>();
  function toolsFor(rows: Item[]) {
    return (
      <>
        {rows.length > 0 &&
          rows.every(
            (f) => f.kind === "file" && targets(f.name).length > 0,
          ) && (
            <button
              className={btn}
              disabled={busy}
              onClick={() => {
                setMenu(undefined);
                convertFiles(rows);
              }}
            >
              Dönüştür
            </button>
          )}
        <button
          className={btn}
          disabled={busy || !rows.length}
          onClick={() => {
            setMenu(undefined);
            setTool({ rows, compare: false });
          }}
        >
          {rows.length === 1 ? "Etiketler ve açıklama" : "Etiketler"}
        </button>
        {rows.length > 0 && multi && rows.every((f) => f.kind === "file") && (
          <button
            className={btn}
            disabled={busy}
            onClick={() => {
              setMenu(undefined);
              arrange(rows);
            }}
          >
            Toplu düzenle
          </button>
        )}
        {rows.length > 1 && rows.every((f) => f.kind === "file") && (
          <button
            disabled={busy}
            className={btn}
            onClick={() => {
              setMenu(undefined);
              setTool({ rows, compare: true });
            }}
          >
            İçeriği karşılaştır
          </button>
        )}
      </>
    );
  }
  const [data, setData] = React.useState<Drive>();
  const [loadError, setLoadError] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(true);
  const [selected, setSelected] = React.useState("");
  const [ext, filter] = React.useState("");
  const [all, scope] = React.useState(false);
  const [quick, view] = React.useState("");
  const [favorites, star] = React.useState<string[]>([]);
  const [recent, record] = React.useState<string[]>([]);
  const [clip, hold] = React.useState<{ ids: string[]; cut: boolean }>();
  const [undo, reverse] = React.useState<{ id: string; kind: string }>();
  const [level, compress] = React.useState<0 | 6 | 9>(6);
  const touch = React.useRef<number | undefined>(undefined);
  const suppress = React.useRef(0);
  React.useEffect(() => {
    try {
      void quickAccess("sc-favorites")
        .then(star)
        .catch(() => {});
      void quickAccess("sc-recent")
        .then(record)
        .catch(() => {});
      const saved = JSON.parse(sessionStorage.getItem("sc-clip") || "null");
      if (Array.isArray(saved?.ids) && typeof saved.cut === "boolean")
        hold(saved);
    } catch {}
    return () => window.clearTimeout(touch.current);
  }, []);
  function remember(f: Item, fav = false) {
    const key = fav ? "sc-favorites" : "sc-recent";
    const ids = fav ? favorites : recent;
    const rest = ids.filter((x) => x !== f.id);
    const next =
      fav && ids.includes(f.id)
        ? rest
        : [f.id, ...rest].slice(0, fav ? 500 : 30);
    if (fav) star(next);
    else record(next);
    void quickAccess(key, next).catch(() =>
      setNotice("Bu tarayıcı hızlı erişimi saklayamadı."),
    );
  }
  const [sort, order] = React.useState("name");
  const [multi, selectMode] = React.useState(false);
  const [checked, check] = React.useState<string[]>([]);
  const anchor = React.useRef("");
  function clear() {
    check([]);
    selectMode(false);
    anchor.current = "";
  }
  const [query, setQuery] = React.useState("");
  const [incoming, receive] = React.useState<File[]>([]);
  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/drive-share.js").catch(() => {});
    const key = location.hash.split("#receive=")[1];
    if (!key) return;
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    const worker = navigator.serviceWorker.controller;
    const fail = () =>
      setNotice(
        "Dosya aktarımı tamamlanamadı. Tekrar paylaşın veya Dosya yükle ile İndirilenler’i açın.",
      );
    if (!worker || key === "error") {
      fail();
      return;
    }
    const channel = new MessageChannel();
    const timer = setTimeout(fail, 10000);
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      channel.port1.close();
      if (e.data.length) receive(e.data);
      else fail();
    };
    worker.postMessage({ type: "drive-receive", key }, [channel.port2]);
  }, []);
  const [batch, setBatch] = React.useState<Item[]>();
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
  const request = React.useRef<AbortController | null>(null);
  const refresh = React.useCallback(async () => {
    const n = ++serial.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(true);
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30_000);
    try {
      const d = readDriveIndex(await apiJson<unknown>("/drive", { signal: controller.signal }));
      if (n === serial.current && !controller.signal.aborted) {
        setData(d);
        setLoadError(false);
      }
    } catch {
      if (n === serial.current && (!controller.signal.aborted || timedOut)) {
        // Do not present a failed/stale snapshot as an empty or editable disk.
        setData(undefined);
        setLoadError(true);
        setMenu(undefined);
        setForm(undefined);
        setSelected("");
        check([]);
        selectMode(false);
        anchor.current = "";
      }
    } finally {
      window.clearTimeout(timer);
      if (n === serial.current && (!controller.signal.aborted || timedOut)) {
        request.current = null;
        setRefreshing(false);
      }
    }
  }, []);
  React.useEffect(() => {
    void refresh();
    return () => {
      ++serial.current;
      request.current?.abort();
    };
  }, [refresh]);
  React.useEffect(() => {
    const dismiss = () => setMenu(undefined);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clear();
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
  const pending = items.some((item) => !item.trashed && waitingForStep(item));
  React.useEffect(() => {
    if (!pending) {
      setNotice(old => old.includes("3B önizleme arka planda") || old.startsWith("Dosya kaydedildi. 3B önizleme sunucuda") ? "" : old);
      return;
    }
    const check = () => {
      if (!document.hidden && !request.current && !lock.current) void refresh();
    };
    const timer = window.setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [pending, refresh]);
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
  const across =
    !bin && (!!quick || all || (folder === root && !!(query.trim() || ext)));
  const extensions = Array.from(
    new Set(
      items
        .filter((f) => f.kind === "file" && !!f.trashed === bin)
        .map(extension),
    ),
  ).sort();
  const availableTags = Array.from(
    new Set(items.filter((f) => !f.trashed).flatMap((f) => tags[f.id] || [])),
  ).sort((a, b) => a.localeCompare(b, "tr"));
  const counts = new Map<number, number>();
  if (quick === "similar")
    for (const f of items)
      if (!f.trashed && f.kind === "file" && f.size)
        counts.set(f.size, (counts.get(f.size) || 0) + 1);
  const visible = items
    .filter(
      (f) =>
        (bin ? f.trashed : !f.trashed && (across || f.parent === folder)) &&
        (!quick ||
          (quick.startsWith("tag:")
            ? tags[f.id]?.includes(quick.slice(4))
            : quick === "similar"
              ? f.kind === "file" && (counts.get(f.size || 0) || 0) > 1
              : (quick === "fav" ? favorites : recent).includes(f.id))) &&
        (!ext ||
          extension(f) === ext ||
          (ext === ":archives" &&
            format(f.name) === "archive" &&
            f.kind === "file")) &&
        (f.name + " " + (notes[f.id] || ""))
          .toLocaleLowerCase("tr")
          .includes(query.trim().toLocaleLowerCase("tr")),
    )
    .sort(
      (a, b) =>
        (quick === "recent"
          ? recent.indexOf(a.id) - recent.indexOf(b.id)
          : 0) ||
        Number(a.kind === "file") - Number(b.kind === "file") ||
        (sort === "type"
          ? extension(a).localeCompare(extension(b))
          : sort === "size"
            ? (b.size || 0) - (a.size || 0)
            : sort === "date"
              ? b.date.localeCompare(a.date)
              : 0) ||
        a.name.localeCompare(b.name, "tr", { numeric: true }),
    );
  const picked = visible.filter((f) => checked.includes(f.id));
  function choose(f: Item, e: React.MouseEvent) {
    const i = visible.findIndex((x) => x.id === (anchor.current || selected));
    const j = visible.indexOf(f);
    if (e.shiftKey && i >= 0) {
      const ids = visible
        .slice(Math.min(i, j), Math.max(i, j) + 1)
        .map((x) => x.id);
      check(
        e.ctrlKey || e.metaKey
          ? Array.from(new Set([...checked, ...ids]))
          : ids,
      );
    } else {
      const ids = multi ? checked : selected ? [selected] : [];
      check(
        ids.includes(f.id) ? ids.filter((id) => id !== f.id) : [...ids, f.id],
      );
      anchor.current = f.id;
    }
    selectMode(true);
    setSelected("");
    setMenu(undefined);
  }
  const clipboard = items.filter((f) => !f.trashed && clip?.ids.includes(f.id));
  function copy(rows: Item[], cut: boolean) {
    if (!rows.length || bin) return;
    const next = { ids: rows.map((f) => f.id), cut };
    hold(next);
    setMenu(undefined);
    try {
      sessionStorage.setItem("sc-clip", JSON.stringify(next));
    } catch {}
    setNotice(rows.length + " öğe seçildi. Hedef klasörde Yapıştır’a basın.");
  }
  function forget() {
    hold(undefined);
    try {
      sessionStorage.removeItem("sc-clip");
    } catch {}
  }
  async function paste() {
    if (lock.current || !clipboard.length || bin || missing || !canUploadTo(data, folder)) return;
    setMenu(undefined);
    if (path(folder).some((f) => clipboard.includes(f))) {
      setNotice("Hedef kaynak klasörün içinde olamaz.");
      return;
    }
    const subset = clipboard.filter(
      (f) => !path(f.parent).some((p) => clipboard.includes(p)),
    );
    if (clip?.cut) {
      if (subset.some((f) => f.parent === folder)) {
        setNotice("Öğelerden biri zaten burada.");
        return;
      }
      lock.current = true;
      setBusy(true);
      let n = 0;
      try {
        for (const f of subset) {
          await apiJson("/drive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: f.kind, id: f.id, parent: folder }),
          });
          n++;
        }
        forget();
        setNotice(n + " öğe taşındı.");
        clear();
      } catch {
        setNotice(n + " öğe taşındı. İşlem durdu.");
      } finally {
        await refresh();
        setBusy(false);
        lock.current = false;
      }
      return;
    }
    if (
      clipboard.some((f) => f.kind === "folder") ||
      clipboard.reduce((n, f) => n + (f.size || 0), 0) > 50000000
    ) {
      setNotice("Kopyalama için en fazla 50 MB dosya seçin.");
      return;
    }
    lock.current = true;
    setBusy(true);
    const files: File[] = [];
    try {
      const names = new Set(
        items.filter((f) => f.parent === folder).map((f) => f.name),
      );
      for (const f of clipboard) {
        let name = f.name;
        for (let i = 1; names.has(name); i++)
          name = "Kopya " + i + " - " + f.name;
        names.add(name);
        const r = await fetch(link(f) + "/content");
        if (!r.ok) throw Error();
        files.push(new File([await r.blob()], name));
      }
    } catch {
      setNotice("Dosya okunamadı.");
      return;
    } finally {
      lock.current = false;
      setBusy(false);
    }
    await upload(files);
  }
  async function bulk(action: string, target?: string) {
    if (!data || !picked.length || lock.current) return;
    if (
      action === "trash" &&
      !confirm(
        picked.length + " öğe ve klasör içerikleri çöp kutusuna taşınsın mı?",
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    let count = 0;
    try {
      if (action === "zip") {
        if (
          picked.some((f) => f.kind !== "file") ||
          picked.reduce((a, f) => a + (f.size || 0), 0) > 50000000
        )
          throw Error("ZIP için toplam 50 MB altında dosyalar seçin.");
        const { zip } = await import("fflate");
        const files: Record<string, Uint8Array> = Object.create(null);
        for (const f of picked) {
          const r = await fetch(link(f) + "/content");
          if (!r.ok) throw Error("İndirme durdu.");
          if (
            /[/\\:\u202a-\u202e\u2066-\u2069]/u.test(f.name) ||
            f.name === "." ||
            f.name === ".."
          )
            throw Error("ZIP için güvenli bir dosya adı kullanın.");
          let name = f.name;
          for (
            let i = 2;
            Object.hasOwn(files, name) || name === "__proto__";
            i++
          )
            name = i + "-" + f.name;
          files[name] = new Uint8Array(await r.arrayBuffer());
        }
        const { downloadCopy } = await import("../viewer/FileTools");
        downloadCopy(
          new Blob([
            await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
              zip(files, { level }, (err, data) =>
                err ? reject(err) : resolve(data.slice()),
              ),
            ),
          ]),
          "Diskim.zip",
        );
        setNotice("ZIP hazır.");
        return;
      }
      const subset = picked.filter(
        (f) => !path(f.parent).some((p) => picked.includes(p)),
      );
      for (const f of subset) {
        await apiJson("/drive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: f.id,
            kind: f.kind,
            ...(action === "move"
              ? { parent: target }
              : { trashed: action === "trash" }),
          }),
        });
        count++;
      }
      setNotice(count + " öğe işlendi.");
      clear();
    } catch (e) {
      setNotice(
        (count ? count + " öğe işlendi. " : "") +
          (e instanceof Error ? e.message : "İşlem durdu."),
      );
    } finally {
      if (action !== "zip") await refresh();
      setBusy(false);
      lock.current = false;
    }
  }
  const active = multi ? undefined : visible.find((f) => f.id === selected);
  function go(id: string) {
    if (busy) return;
    setSelected("");
    clear();
    view("");
    scope(false);
    filter("");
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
    if (waitingForStep(f)) {
      setNotice("Dosya kaydedildi. 3B önizleme sunucuda hazırlanıyor, bu sayfadan ayrılabilirsiniz.");
      return;
    }
    if (f.status === "failed" && /\.ste?p$/i.test(f.name)) {
      setNotice("Önizleme üretilemedi. Orijinal dosyayı İndir menüsünden alabilirsiniz.");
      return;
    }
    remember(f);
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
    if (!data || (!bin && missing) || lock.current) return;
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
      if ("trashed" in payload && payload.trashed === true && "kind" in payload)
        reverse({ id: r.id, kind: String(payload.kind) });
      else reverse(undefined);
      if (r.freed !== undefined)
        setNotice("Kalıcı olarak silindi. " + size(r.freed) + " alan açıldı.");
      if ("trashed" in payload)
        setNotice(payload.trashed ? "Çöp kutusuna taşındı." : "Geri yüklendi.");
      clear();
      view("");
      scope(false);
      filter("");
      setQuery("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "İşlem tamamlanamadı.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function edit(mode: "new" | "rename" | "move", item?: Item) {
    if (!data || missing || lock.current) return;
    setValue(mode === "rename" ? item!.name : mode === "move" ? root : "");
    setForm({ mode, item });
  }
  async function upload(files: File[], target = folder) {
    if (lock.current || bin || missing || !canUploadTo(data, target) || !files.length) return;
    lock.current = true;
    setBusy(true);
    clear();
    view("");
    scope(false);
    filter("");
    setQuery("");
    setMenu(undefined);
    const errors: string[] = [];
    let last = "";
    try {
      let next = 0;
      const saved: (string | undefined)[] = [];
      let processing = false;
      const progress = files.map(() => 0);
      const showProgress = () => {
        const total = progress.reduce((sum, value) => sum + value, 0);
        const done = saved.filter(Boolean).length;
        setNotice(
          files.length === 1
            ? files[0].name + (progress[0] >= 95 ? " işleniyor…" : " %" + progress[0])
            : done + "/" + files.length + " kaydedildi · %" + Math.floor(total / files.length),
        );
      };
      const sendNext = async () => {
        while (next < files.length) {
          const i = next++;
          const file = files[i];
          try {
            const result = await uploadFile(file, {
              projectId: target,
              onProgress: (event) => {
                progress[i] = Math.min(99, event.progress);
                showProgress();
              },
            });
            processing ||= !!result.processing;
            saved[i] = result.file_id;
            progress[i] = 100;
            showProgress();
          } catch (e) {
            errors.push(file.name + " — " + (e instanceof Error ? e.message : "Yüklenemedi."));
          }
        }
      };
      showProgress();
      await Promise.all([sendNext(), sendNext()]);
      last = saved.filter(Boolean).pop() ?? "";
      await refresh();
      setSelected(last);
      setNotice(
        errors.length
          ? saved.filter(Boolean).length + "/" + files.length + " dosya kaydedildi. " + errors.join(" · ") + " · Tekrar yüklemeden önce Diskim’i yenileyin."
          : processing ? "Dosya kaydedildi. 3B önizleme arka planda hazırlanıyor."
          : files.length +
              " dosya kaydedildi · " +
              (byId.get(target)?.name ?? "Diskim"),
      );
      return unconfirmedFiles(files, saved);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function drop(e: React.DragEvent, target = folder) {
    e.preventDefault();
    e.stopPropagation();
    setDrag(false);
    if (bin || busy || missing || !canUploadTo(data, target)) return;
    const id = e.dataTransfer.getData("application/x-stell-item");
    const item = items.find((f) => f.id === id);
    if (item) {
      if (item.id !== target && item.parent !== target)
        void change({ id, kind: item.kind, parent: target });
      return;
    }
    void upload(Array.from(e.dataTransfer.files), target);
  }
  const sharePicked = (
    <button
      className={btn}
      disabled={busy || !picked.length || picked.some((f) => f.kind !== "file")}
      onClick={() => {
        setMenu(undefined);
        if (picked.length === 1) share(picked[0]);
        else setBatch(picked);
      }}
    >
      Paylaş ({picked.length})
    </button>
  );
  function menuAt(e: React.MouseEvent, item?: Item) {
    e.preventDefault();
    e.stopPropagation();
    if (busy || !data || (!bin && missing)) return;
    setSelected(item?.id ?? "");
    setMenu({
      x: Math.max(4, Math.min(e.clientX, window.innerWidth - 234)),
      y: Math.max(4, Math.min(e.clientY, window.innerHeight - 480)),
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
    if (!data || !bin || busy || !binIds.length) return;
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
          {f.kind === "folder"
            ? "Aç"
            : f.model
              ? "3D aç"
              : (
                  {
                    archive: "Arşivi aç ve çıkar",
                    image: "Görseli aç ve düzenle",
                    drawing: "Çizimi aç ve ölç",
                    mesh: "3D aç",
                    office: "Belgeyi aç · PDF oluştur",
                    audio: "Oynat",
                    video: "Oynat",
                    pdf: "PDF aç ve ara",
                    text: "Metni düzenle",
                  } as Record<string, string>
                )[format(f.name) || ""] || "Aç"}
        </button>
        {(f.kind === "folder" ||
          format(f.name) ||
          (f.model && f.status === "ready")) && (
          <a
            className={action}
            target="_blank"
            rel="noopener noreferrer"
            href={
              f.kind === "folder"
                ? "/projects/" + encodeURIComponent(f.id)
                : "/files/" + encodeURIComponent(f.id) + "/viewer"
            }
          >
            Yeni sekmede aç
          </a>
        )}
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
        {toolsFor([f])}
        <button className={action} onClick={() => remember(f, true)}>
          {favorites.includes(f.id)
            ? "★ Favorilerden kaldır"
            : "☆ Favorilere ekle"}
        </button>
        <div className="flex">
          {f.kind === "file" && (
            <button className={action} onClick={() => copy([f], false)}>
              Kopyala
            </button>
          )}
          <button className={action} onClick={() => copy([f], true)}>
            Kes
          </button>
        </div>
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
      {!!clipboard.length && (
        <>
          <button className={btn} disabled={busy || missing} onClick={paste}>
            Yapıştır ({clipboard.length})
          </button>
          <button aria-label="Panoyu temizle" className={btn} onClick={forget}>
            ×
          </button>
        </>
      )}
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
      clear();
      view("");
      scope(false);
      filter("");
      setQuery("");
    } else go(byId.get(folder)?.parent ?? root);
  };
  return (
    <div
      data-theme={theme}
      className={
        (theme === "dark" || (theme === "auto" && dark) ? "sc-night " : "") +
        "flex w-full min-w-0 min-h-[530px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 md:h-[calc(100dvh-128px)]"
      }
      onDragOver={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement ||
          e.target instanceof HTMLTextAreaElement ||
          (e.target instanceof HTMLElement && e.target.isContentEditable) ||
          form || sharing || batch || organize || tool || convertRows ||
          !data || (!bin && missing)
        )
          return;
        if (
          !bin &&
          !busy &&
          (e.ctrlKey || e.metaKey) &&
          !form &&
          !sharing &&
          !batch &&
          !window.getSelection()?.toString()
        ) {
          const key = e.key.toLowerCase(),
            rows = multi ? picked : active ? [active] : [];
          if ((key === "x" || key === "c") && rows.length) {
            e.preventDefault();
            copy(rows, key === "x");
            return;
          }
          if (key === "v" && clipboard.length) {
            e.preventDefault();
            void paste();
            return;
          }
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          selectMode(true);
          check(visible.map((f) => f.id));
        }
        if (multi && e.key === "Delete" && !bin && !e.repeat) {
          e.preventDefault();
          void bulk("trash");
        }
      }}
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
          placeholder={
            across || folder === root ? "Diskte ara" : "Bu klasörde ara"
          }
          className="min-w-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
          value={query}
          onChange={(e) => {
            clear();
            setQuery(e.target.value);
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-2 md:p-3">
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
        <button className={btn} disabled={refreshing} onClick={() => void refresh()}>
          {refreshing ? "Yenileniyor…" : "Yenile"}
        </button>
        <div className="flex-1" />
        <select
          aria-label="Diskim teması"
          className={btn}
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value);
            void quickAccess("sc-drive-theme", [e.target.value]).catch(() =>
              setNotice("Tema yalnızca bu sayfada geçerli."),
            );
          }}
        >
          <option value="light">Açık tema</option>
          <option value="dark">Koyu tema</option>
          <option value="auto">Sistem teması</option>
        </select>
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
            clear();
            view("");
            scope(false);
            filter("");
            setQuery("");
            setSelected("");
          }}
        >
          {bin ? "Klasöre dön" : "Çöp kutusu"}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
        {!bin && (
          <select
            className={btn + " max-w-40"}
            aria-label="Hızlı erişim"
            value={quick}
            onChange={(e) => {
              clear();
              setSelected("");
              filter("");
              scope(false);
              setQuery("");
              view(e.target.value);
            }}
          >
            <option value="">Hızlı erişim</option>
            {availableTags.length > 0 && (
              <optgroup label="Etiketler">
                {availableTags.map((t) => (
                  <option key={t} value={"tag:" + t}>
                    #{t}
                  </option>
                ))}
              </optgroup>
            )}
            <option value="fav">★ Favoriler</option>
            <option value="similar">Aynı boyutlu dosyalar</option>
            <option value="recent">Son açılanlar</option>
          </select>
        )}
        <select
          className={btn + " max-w-44"}
          aria-label="Uzantı"
          value={ext}
          onChange={(e) => {
            clear();
            filter(e.target.value);
            if (e.target.value && !bin) scope(true);
          }}
        >
          <option value="">Tüm uzantılar</option>
          <option value=":archives">Arşivler</option>
          {extensions.map((x) => (
            <option key={x} value={x}>
              {x.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          className={btn}
          aria-label="Sıralama"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="name">Ad</option>
          <option value="type">Uzantı</option>
          <option value="date">En yeni</option>
          <option value="size">En büyük</option>
        </select>
        {!bin && (
          <button
            className={btn + " aria-pressed:bg-blue-100"}
            aria-pressed={across}
            onClick={() => {
              clear();
              view("");
              scope(!across);
              if (across) {
                filter("");
                setQuery("");
              }
            }}
          >
            {across ? "Klasöre dön" : "Tüm diski göster"}
          </button>
        )}
        <button
          className={btn}
          onClick={() => {
            if (multi) clear();
            else {
              selectMode(true);
              check(selected ? [selected] : []);
              setSelected("");
            }
          }}
        >
          {multi ? "Seçimi bitir" : "Çoklu seç"}
        </button>
        {multi && (
          <>
            <button
              className={btn}
              onClick={() =>
                check(
                  picked.length === visible.length
                    ? []
                    : visible.map((f) => f.id),
                )
              }
            >
              {picked.length === visible.length
                ? "Seçimi kaldır"
                : "Tümünü seç"}
            </button>
            <strong>{picked.length} seçili</strong>
            {bin ? (
              <button
                className={btn}
                disabled={!picked.length || busy}
                onClick={() => bulk("restore")}
              >
                Geri yükle
              </button>
            ) : (
              <>
                <button
                  className={btn}
                  disabled={
                    busy ||
                    !picked.length ||
                    picked.some((f) => f.kind === "folder")
                  }
                  onClick={() => copy(picked, false)}
                >
                  Kopyala
                </button>
                {sharePicked}
                {toolsFor(picked)}
                <select
                  className={btn}
                  aria-label="ZIP sıkıştırma"
                  value={level}
                  onChange={(e) =>
                    compress(Number(e.target.value) as 0 | 6 | 9)
                  }
                >
                  <option value={0}>Sıkıştırmasız</option>
                  <option value={6}>Standart ZIP</option>
                  <option value={9}>En küçük ZIP</option>
                </select>
                <button
                  className={btn}
                  disabled={
                    !picked.length ||
                    busy ||
                    picked.some((f) => f.kind === "folder")
                  }
                  onClick={() => bulk("zip")}
                >
                  ZIP indir
                </button>
                <select
                  aria-label="Seçilenleri taşı"
                  className={btn + " max-w-52"}
                  value=""
                  disabled={!picked.length || busy}
                  onChange={(e) => bulk("move", e.target.value)}
                >
                  <option value="" disabled>
                    Taşı…
                  </option>
                  <option value={root}>Diskim (C:)</option>
                  {folders
                    .filter((f) => !path(f.id).some((p) => picked.includes(p)))
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {path(f.id)
                          .map((p) => p.name)
                          .join(" / ")}
                      </option>
                    ))}
                </select>
                <button
                  className={btn + " text-red-700"}
                  disabled={!picked.length || busy}
                  onClick={() => bulk("trash")}
                >
                  Çöp kutusuna taşı
                </button>
              </>
            )}
          </>
        )}
      </div>
      {!bin && (
        <details className="border-b px-3 py-2 text-sm md:hidden">
          <summary>WhatsApp’tan nasıl yüklerim?</summary>
          <p className="py-2">
            WhatsApp’ta dosyayı açın ve Paylaş’a dokunun. Android’de
            StellCodex’i Chrome’dan uygulama olarak yüklediyseniz paylaşım
            listesinden seçebilirsiniz. Listede yoksa Dosyalar’a kaydedin.
            Burada Dosya yükle → Dosyalar → Son kullanılanlar veya
            İndirilenler’i açın. iPhone ve iPad’de Dosyalara Kaydet’i kullanın.
          </p>
        </details>
      )}
      {incoming.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-blue-50 p-3 text-sm">
          <span className="break-all">
            {incoming.map((f) => f.name).join(", ")}
          </span>
          <button
            className={btn}
            disabled={busy || !canUploadTo(data, folder) || bin}
            onClick={() => {
              void upload(incoming).then((remaining) => {
                if (remaining) receive((current) => current === incoming ? remaining : current);
              });
            }}
          >
            Diskim’e yükle
          </button>
          <button className={btn} disabled={busy} onClick={() => receive([])}>
            İptal
          </button>
        </div>
      )}
      {undo && items.some((x) => x.id === undo.id && x.trashed) && (
        <button
          disabled={busy}
          className={btn + " text-blue-700"}
          onClick={() => change({ ...undo, trashed: false })}
        >
          Son silmeyi geri al
        </button>
      )}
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
          aria-busy={refreshing && !data}
          className={
            "min-h-64 min-w-0 flex-1 overflow-auto p-3 " +
            (drag ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : "")
          }
          onDragOver={(e) => {
            e.preventDefault();
            if (data && !bin && !busy && !missing) setDrag(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node))
              setDrag(false);
          }}
          onContextMenu={(e) => menuAt(e)}
          onClick={() => {
            setSelected("");
            clear();
          }}
        >
          {loadError ? (
            <div role="alert" className="grid justify-items-start gap-3 p-4 text-sm">
              <p>Disk içeriği alınamadı. Dosyalarınızı doğrulamadan işlem yapılamaz.</p>
              <button className={btn} disabled={refreshing} onClick={() => void refresh()}>
                {refreshing ? "Yeniden bağlanılıyor…" : "Tekrar dene"}
              </button>
            </div>
          ) : missing ? (
            <p>Klasör bulunamadı.</p>
          ) : !data ? (
            <p role="status">Disk açılıyor…</p>
          ) : !visible.length ? (
            <p className="py-16 text-center text-sm text-slate-500">
              {query || ext || quick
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
                : "grid grid-cols-[repeat(auto-fill,minmax(106px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2"
            }
          >
            {visible.map((f) => (
              <button
                key={f.id}
                title={f.name}
                onPointerDown={(e) => {
                  if (e.pointerType !== "touch" || busy || multi) return;
                  const { clientX, clientY } = e;
                  window.clearTimeout(touch.current);
                  touch.current = window.setTimeout(() => {
                    suppress.current = Date.now() + 700;
                    setSelected(f.id);
                    setMenu({
                      item: f,
                      x: Math.max(4, Math.min(clientX, innerWidth - 230)),
                      y: Math.max(4, Math.min(clientY, innerHeight - 480)),
                    });
                  }, 550);
                }}
                onPointerMove={(e) => {
                  if (
                    e.pointerType === "touch" &&
                    Math.abs(e.movementX) + Math.abs(e.movementY) > 5
                  )
                    window.clearTimeout(touch.current);
                }}
                onPointerUp={() => window.clearTimeout(touch.current)}
                onPointerCancel={() => window.clearTimeout(touch.current)}
                draggable={!busy && !bin && !multi}
                onDragStart={(e) =>
                  e.dataTransfer.setData("application/x-stell-item", f.id)
                }
                onDrop={(e) => drop(e, f.kind === "folder" ? f.id : folder)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (Date.now() < suppress.current) return;
                  if (multi || e.ctrlKey || e.metaKey || e.shiftKey) {
                    choose(f, e);
                    return;
                  }
                  anchor.current = f.id;
                  setSelected(f.id);
                  setMenu(undefined);
                  if (
                    e.detail === 0 ||
                    (window.matchMedia("(pointer:coarse)").matches &&
                      (f.kind === "folder" || !preview))
                  )
                    open(f);
                }}
                onDoubleClick={() => !multi && open(f)}
                onContextMenu={(e) => {
                  if (multi && !checked.includes(f.id)) clear();
                  menuAt(e, f);
                }}
                onKeyDown={(e) => {
                  if (multi) return;
                  if (e.key === "Delete" && !bin && !e.repeat && !busy)
                    trash(f);
                  if (e.key === "F2" && !bin) edit("rename", f);
                }}
                aria-pressed={
                  multi ? checked.includes(f.id) : selected === f.id
                }
                className={
                  "relative flex min-w-0 items-center gap-2 rounded-lg border border-transparent p-2 hover:bg-blue-50 aria-pressed:border-blue-300 aria-pressed:bg-blue-100 " +
                  (list ? "text-left" : "flex-col")
                }
              >
                {multi && (
                  <span
                    aria-hidden
                    className={
                      (list ? "" : "absolute top-2 left-2 ") +
                      "grid h-5 w-5 shrink-0 place-items-center rounded border bg-white text-blue-700"
                    }
                  >
                    {checked.includes(f.id) ? "✓" : ""}
                  </span>
                )}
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
                  {tags[f.id]?.length > 0 && (
                    <small className="block truncate text-blue-700">
                      #{tags[f.id].join(" #")}
                    </small>
                  )}
                  {across && (
                    <small className="block truncate text-slate-500">
                      C: /{" "}
                      {path(f.parent)
                        .map((x) => x.name)
                        .join(" / ")}
                    </small>
                  )}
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
        {preview && !active && !multi && (
          <aside className="hidden shrink-0 flex-col justify-center gap-2 border-l border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-500 lg:flex lg:w-72">
            <strong className="text-slate-700">Önizleme</strong>
            <span>Bir öğeye tıklayın. Açmak için çift tıklayın.</span>
            <span className="mt-4 text-xs">
              Dosyaları açık klasöre sürükleyebilirsiniz.
            </span>
          </aside>
        )}
        {preview && active && (
          <aside className="shrink-0 overflow-auto border-l border-slate-200 bg-slate-50 p-4 max-md:fixed max-md:inset-x-2 max-md:bottom-2 max-md:z-30 max-md:max-h-[58dvh] max-md:rounded-xl max-md:shadow-xl md:w-60 lg:w-72">
            <div className="flex items-center justify-between md:hidden">
              {!bin && (
                <button className={btn} onClick={() => open(active)}>
                  Aç
                </button>
              )}
              <button className={btn} onClick={() => setSelected("")}>
                Kapat
              </button>
            </div>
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
            {notes[active.id] && (
              <p className="mb-3 whitespace-pre-wrap break-words text-sm">
                {notes[active.id]}
              </p>
            )}
            <div className="grid">{actions(active)}</div>
          </aside>
        )}
      </div>
      {convertRows && (
        <BatchConvert
          rows={convertRows}
          close={() => convertFiles(undefined)}
        />
      )}
      {organize && (
        <OrganizeDialog
          rows={organize}
          items={items}
          finish={(message) => {
            arrange(undefined);
            if (message) {
              clear();
              setNotice(message);
              void refresh();
            }
          }}
        />
      )}
      {tool && (
        <DriveDialog
          {...tool}
          tags={tags}
          note={notes[tool.rows[0].id] || ""}
          save={async (next, note) => {
            if (
              tool.rows.length === 1 &&
              note !== (notes[tool.rows[0].id] || "")
            ) {
              const updated = { ...notes, [tool.rows[0].id]: note };
              if (!note) delete updated[tool.rows[0].id];
              await quickAccess("sc-notes", [JSON.stringify(updated)]);
              setNotes(updated);
            }
            await quickAccess("sc-drive-tags", [JSON.stringify(next)]);
            setTags(next);
            if (quick.startsWith("tag:")) view("");
            clear();
          }}
          close={() => setTool(undefined)}
        />
      )}
      {batch && <BatchShare files={batch} close={() => setBatch(undefined)} />}
      {sharing && (
        <DriveShare
          model={sharing.model}
          id={sharing.id}
          name={sharing.name}
          close={() => share(undefined)}
        />
      )}
      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
        <span>{data ? visible.length + " öğe" : loadError ? "Disk durumu alınamadı" : "Disk açılıyor…"}</span>
        <Link href="/projects/profile" className="text-blue-700 underline">
          Profil ve portföy
        </Link>
        <Link className="text-blue-700 underline" href="/araclar">
          Yüklemeden aç
        </Link>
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
            multi &&
            !bin &&
            checked.includes(menu.item.id) &&
            picked.length > 1 ? (
              <>
                {sharePicked}
                {toolsFor(picked)}
                <button
                  className={btn}
                  onClick={() => {
                    clear();
                    share(menu.item);
                  }}
                  disabled={menu.item.kind !== "file"}
                >
                  Yalnız bu dosyayı paylaş
                </button>
              </>
            ) : (
              actions(menu.item)
            )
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
