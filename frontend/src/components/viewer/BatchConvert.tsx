"use client";
import * as React from "react";
import {
  entryName,
  extOf,
  office,
  raster,
  targets,
  validHeader,
} from "./batchTypes";
type Source = { name: string; size?: number; id?: string; file?: File };
const limit = 50_000_000;
const style = "rounded-lg border px-3 py-2 text-sm disabled:opacity-40";
async function convert(src: Source, bytes: ArrayBuffer, to: string) {
  const ext = extOf(src.name);
  if (!validHeader(ext, new Uint8Array(bytes))) throw Error();
  const { convertImage, textPdf } = await import("./convert");
  if (raster.includes(ext)) {
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "image/" + (ext === "jpg" ? "jpeg" : ext) }),
    );
    try {
      return await convertImage(url, to);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const content = office.includes(ext)
    ? await (await import("./FileTools")).documentText(bytes, src.name)
    : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!content.trim()) throw Error();
  return to === "pdf"
    ? textPdf(content)
    : new Blob([content], { type: "text/plain" });
}
export function BatchConvert({
  rows,
  close,
}: {
  rows: Source[];
  close: () => void;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const stop = React.useRef(false);
  React.useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [to, set] = React.useState("pdf"),
    [busy, lock] = React.useState(false),
    [msg, show] = React.useState(""),
    [errors, fail] = React.useState<string[]>([]);
  const options = targets(rows[0].name).filter((t) =>
    rows.every((f) => targets(f.name).includes(t)),
  );
  const oversized =
    rows.length > 30 || rows.reduce((s, f) => s + (f.size || 0), 0) > limit;
  async function start() {
    lock(true);
    fail([]);
    stop.current = false;
    const files: Record<string, Uint8Array> = Object.create(null),
      bad: string[] = [];
    let total = 0,
      out = 0;
    try {
      for (const [i, f] of rows.entries()) {
        if (stop.current) break;
        show(i + 1 + " / " + rows.length + " · " + f.name);
        try {
          let bytes: ArrayBuffer;
          if (f.file) bytes = await f.file.arrayBuffer();
          else {
            const r = await fetch(
              "/api/v1/files/" + encodeURIComponent(f.id!) + "/content",
              { cache: "no-store" },
            );
            if (r.status !== 200) throw Error();
            bytes = await r.arrayBuffer();
          }
          total += bytes.byteLength;
          if (total > limit) throw Error();
          const blob = await convert(f, bytes, to);
          if (out + blob.size > limit) throw Error();
          out += blob.size;
          files[entryName(f.name.replace(/\.[^.]+$/, "") + "." + to, i)] =
            new Uint8Array(await blob.arrayBuffer());
        } catch {
          bad.push(f.name);
        }
      }
      if (stop.current) {
        show("İşlem durduruldu.");
        return;
      }
      fail(bad);
      const count = Object.keys(files).length;
      if (!count) {
        show("Dönüştürülebilen dosya yok.");
        return;
      }
      const { zip } = await import("fflate");
      const data = await new Promise<Uint8Array<ArrayBuffer>>(
        (resolve, reject) =>
          zip(files, { level: 1 }, (e, b) =>
            e ? reject(e) : resolve(b.slice()),
          ),
      );
      const { downloadCopy } = await import("./FileTools");
      if (stop.current) {
        show("İşlem durduruldu.");
        return;
      }
      downloadCopy(
        new Blob([data], { type: "application/zip" }),
        "StellCodex-" + to + ".zip",
      );
      show(count + " dosya ZIP olarak hazır.");
    } catch {
      show("ZIP hazırlanamadı.");
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      ref={ref}
      onCancel={(e) => (busy ? e.preventDefault() : close())}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto grid max-h-[85dvh] w-[min(94vw,520px)] gap-4 overflow-auto rounded-xl bg-white p-5 text-left text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40"
    >
      <div className="flex items-center justify-between">
        <strong>Toplu dönüştür · {rows.length} dosya</strong>
        <button disabled={busy} onClick={close}>
          Kapat
        </button>
      </div>
      <p>
        İşlem tarayıcıda yapılır. Kaynaklar korunur. En fazla 30 dosya, toplam
        giriş ve çıkış ayrı ayrı 50 MB.
      </p>
      <ul className="max-h-32 overflow-auto">
        {rows.map((f, i) => (
          <li className="break-all border-b py-1" key={i}>
            {f.name}
          </li>
        ))}
      </ul>
      {!options.length ? (
        <p>Ortak çıktı yok. Görsel, Office veya UTF-8 metin dosyaları seçin.</p>
      ) : oversized ? (
        <p>Dosya sayısını veya toplam boyutu azaltın.</p>
      ) : (
        <>
          <label>
            Çıktı biçimi{" "}
            <select
              className={style}
              disabled={busy}
              value={to}
              onChange={(e) => {
                set(e.target.value);
                show("");
                fail([]);
              }}
            >
              {options.map((t) => (
                <option value={t} key={t}>
                  {t.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <p>
            Office belgelerinden metin alınır. Sayfa düzeni ve görseller
            korunmaz. Hareketli görseller tek kareye dönüşür.
          </p>
          {busy ? (
            <button className={style} onClick={() => (stop.current = true)}>
              Durdur
            </button>
          ) : (
            <button
              className={style + " bg-blue-700 text-white"}
              onClick={start}
            >
              Dönüştür ve ZIP indir
            </button>
          )}
        </>
      )}
      <span role="status" className="break-all">
        {msg}
      </span>
      {errors.length > 0 && (
        <p className="break-all text-red-700">
          Biçim, içerik veya boyut nedeniyle atlandı · {errors.join(", ")}
        </p>
      )}
    </dialog>
  );
}
export function LocalBatch() {
  const [rows, choose] = React.useState<Source[]>([]);
  return (
    <section className="mt-5 rounded-xl border bg-white p-5 text-left">
      <h2 className="font-semibold">Toplu dönüştürme</h2>
      <p className="my-2 text-sm">
        PNG, JPG, GIF, BMP ve WebP → PDF veya görsel · DOCX, XLSX, PPTX, ODT,
        ODS, ODP ve metin → PDF veya TXT
      </p>
      <input
        type="file"
        multiple
        aria-label="Toplu dönüştürme dosyaları"
        className="w-full text-sm file:mr-3 file:rounded-lg file:bg-blue-700 file:p-3 file:text-white"
        onChange={(e) => {
          choose(
            Array.from(e.target.files || []).map((file) => ({
              file,
              size: file.size,
              name: file.name,
            })),
          );
          e.target.value = "";
        }}
      />
      {!!rows.length && <BatchConvert rows={rows} close={() => choose([])} />}
    </section>
  );
}
