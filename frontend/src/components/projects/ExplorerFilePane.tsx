"use client";

import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { getFile } from "@/lib/api/files";
import type { RawFileDetail } from "@/lib/contracts/files";
import type { ProjectFileRecord } from "@/lib/contracts/ui";

const mt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const words: Record<string, string> = { ready: "Hazır", queued: "Sırada", processing: "İşleniyor", running: "İşleniyor", failed: "Başarısız", error: "Başarısız" };

function fileDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? mt.format(date) : "—";
}

function formatLabel(name: string) {
  return /\.([a-z0-9]{1,10})$/i.exec(name)?.[1].toUpperCase() ?? "Dosya";
}

function fileSize(value: number | undefined) {
  if (!Number.isFinite(value) || value === undefined || value < 0) return "—";
  return value < 1024 ? `${value} B` : value < 1024 ** 2 ? `${(value / 1024).toFixed(1)} KiB` : `${(value / 1024 ** 2).toFixed(1)} MiB`;
}

export function ExplorerFilePane({ files, onShare, initialId = null }: {
  initialId?: string | null;
  files: ProjectFileRecord[];
  onShare: (fileId: string) => void;
}) {
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(initialId);
  const [settled, setSettled] = React.useState<{ id: string; file: RawFileDetail | null } | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = React.useState("");
  const matching = files.filter((file) => file.originalFilename.toLocaleLowerCase("tr-TR").includes(search.trim().toLocaleLowerCase("tr-TR")));
  const selected = matching.find((file) => file.fileId === selectedId);
  const visibleId = selected?.fileId;
  const resolved = visibleId && settled?.id === visibleId ? settled : null;

  React.useEffect(() => {
    if (!visibleId) return;
    const controller = new AbortController();
    void getFile(visibleId, controller.signal).then((file) => {
      if (!controller.signal.aborted) setSettled({ id: visibleId, file: file.file_id === visibleId ? file : null });
    }).catch(() => {
      if (!controller.signal.aborted) setSettled({ id: visibleId, file: null });
    });
    return () => controller.abort();
  }, [visibleId, files]);

  const item = resolved?.file;
  const filePath = selected ? `/files/${encodeURIComponent(selected.fileId)}` : "";
  const apiPath = `/api/v1${filePath}`;
  const ready = item?.status === "ready";
  const thumbnail = ready && item.thumbnail_url === `${apiPath}/thumbnail` && previewFailed !== item.file_id ? item.thumbnail_url : null;
  const original = ready && item.original_url === `${apiPath}/content` ? item.original_url : null;
  const scanReleased = Boolean(ready && (item.original_url || item.gltf_url || item.preview_url));
  if (expanded && item?.file_id === expanded && thumbnail && selected) {
    return <section aria-label="Büyük dosya önizlemesi" className="min-w-0 rounded border border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 break-words text-sm font-semibold">{selected.originalFilename}</h2>
        <button autoFocus className="rounded border border-slate-300 bg-white px-3 py-2 text-sm" onClick={() => setExpanded(null)} type="button">Dosya listesine dön</button>
      </div>
      <Image unoptimized width={960} height={720} alt="Büyük dosya önizlemesi" className="max-h-[65dvh] min-h-36 w-full rounded bg-white object-contain" decoding="async" onError={() => { setExpanded(null); setPreviewFailed(selected.fileId); }} src={thumbnail} />
    </section>;
  }
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_15rem]">
      <section aria-label="Proje dosyaları" className="min-w-0 rounded border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-2">
          <span className="text-sm font-medium">{matching.length} dosya</span>
          <input aria-label="Dosya ara" className="w-full max-w-48 rounded border border-slate-300 px-2 py-1.5 text-sm" onChange={(e) => { setSearch(e.target.value); setSelectedId(null); }} placeholder="Bu klasörde ara" value={search} />
        </div>
        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_5rem_6rem] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:grid"><span>Ad</span><span>Tür</span><span>Durum</span></div>
        {matching.length === 0 ? <p className="p-4 text-sm text-slate-600">{search.trim() ? "Aramana uygun dosya yok." : "Bu klasör boş."}</p> : (
          <ul>
            {matching.map((file) => (
              <li className="border-b border-slate-100 last:border-0" key={file.fileId}>
                <button aria-controls="explorer-details" aria-pressed={file.fileId === selectedId} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50 aria-pressed:bg-blue-100 sm:grid-cols-[minmax(0,1fr)_5rem_6rem]" onClick={() => setSelectedId(file.fileId)} type="button">
                  <span className="break-words font-medium">{file.originalFilename}</span>
                  <span className="hidden text-xs text-slate-600 sm:block">{formatLabel(file.originalFilename)}</span>
                  <span className="text-xs text-slate-600">{words[file.status] ?? "Kontrol et"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <aside aria-label="Dosya ayrıntıları" id="explorer-details" className="min-w-0 rounded border border-slate-200 bg-slate-50 p-3">
        <h2 className="text-sm font-semibold">Ayrıntılar</h2>
        {!selected ? <p className="mt-2 text-sm text-slate-600">Listeden bir dosya seç.</p> : (
          <div className="mt-2 grid gap-2 text-sm">
            <p className="break-words font-medium">{selected.originalFilename}</p>
            <p className="text-xs text-slate-600">{formatLabel(selected.originalFilename)} · {fileDate(selected.createdAt)} · {fileSize(item?.size_bytes)}</p>
            {item && <p role="status">{words[item.status] ?? item.status}</p>}
            {item?.status === "failed" && <p role="alert">{item.error || "Dosya dönüştürülemedi."}</p>}
            {thumbnail ? <button className="grid gap-1 rounded border border-slate-200 bg-white p-1 text-xs underline" onClick={() => setExpanded(selected.fileId)} type="button"><Image unoptimized width={240} height={160} alt="" className="max-h-40 w-full rounded bg-white object-contain" decoding="async" onError={() => setPreviewFailed(selected.fileId)} src={thumbnail} />Önizlemeyi büyüt</button> : null}
            {!resolved ? <p className="text-xs text-slate-600" role="status">Dosya bilgileri getiriliyor…</p>
              : !item ? <p className="text-xs text-slate-600" role="status">Dosya bilgileri alınamadı.</p>
              : !thumbnail ? <p className="text-xs text-slate-600">Küçük önizleme yok.</p> : null}
            <div className="flex flex-wrap gap-2">
              <Link className="rounded border border-slate-300 bg-white px-2 py-2 underline" href={filePath}>Dosyayı aç</Link>
              {ready && item?.kind === "3d" && item.gltf_url ? <Link className="rounded border border-slate-300 bg-white px-2 py-2 underline" href={`${filePath}/viewer`}>3D modeli aç</Link> : null}
              {original ? <a className="rounded border border-slate-300 bg-white px-2 py-2 underline" download={selected.originalFilename} href={original}>İndir</a> : null}
              {scanReleased ? <button className="rounded border border-slate-300 bg-white px-2 py-2" onClick={() => onShare(selected.fileId)} type="button">Paylaş</button> : null}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
