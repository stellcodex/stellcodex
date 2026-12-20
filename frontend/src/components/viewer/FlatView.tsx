"use client";
import * as React from "react";
import { format } from "./format";
import type { PDFDocumentProxy } from "pdfjs-dist";

function drawing(bytes: ArrayBuffer, dwg: boolean, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker("/drawing-worker.js");
    const finish = (svg?: string) => {
      clearTimeout(timer);
      worker.terminate();
      if (svg) resolve(new Blob([svg], { type: "image/svg+xml" }));
      else reject(Error());
    };
    const timer = setTimeout(() => finish(), 30000);
    signal.addEventListener("abort", () => finish(), { once: true });
    worker.onerror = () => finish();
    worker.onmessage = (e) => finish(e.data);
    worker.postMessage({ bytes, dwg }, [bytes]);
  });
}
const btn =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm hover:bg-blue-50 disabled:opacity-40";
export function FlatView({ id, name }: { id: string; name: string }) {
  const kind = format(name),
    src = "/api/v1/files/" + encodeURIComponent(id) + "/content";
  const sw = /\.slddrw$/i.test(name);
  const [sheets, setSheets] = React.useState<{ name: string; url: string }[]>(
    [],
  );
  const [partial, setPartial] = React.useState(false);
  const [url, setUrl] = React.useState("");
  const [pdf, setPdf] = React.useState<PDFDocumentProxy>();
  const [page, setPage] = React.useState(1);
  const [error, fail] = React.useState(false);
  const [zoom, setZoom] = React.useState(1);
  const [pos, move] = React.useState({ x: 0, y: 0 });
  const [dark, toggle] = React.useState(false);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drag = React.useRef<{ x: number; y: number } | null>(null);
  const reset = () => {
    setZoom(1);
    move({ x: 0, y: 0 });
  };
  const scale = (factor: number) =>
    setZoom((z) => Math.min(32, Math.max(0.1, z * factor)));
  React.useEffect(() => {
    if (kind === "native") return;
    const c = new AbortController();
    let object = "",
      dispose = () => {};
    async function load() {
      const res = await fetch(src, { signal: c.signal });
      if (!res.ok) throw Error();
      const bytes = await res.arrayBuffer();
      c.signal.throwIfAborted();
      if (sw) {
        const { solidDrawing } = await import("./solidFile");
        const result = await solidDrawing(bytes, c.signal);
        c.signal.throwIfAborted();
        const pages = result.sheets.map(({ name, svg }) => ({
          name,
          url: URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
        }));
        dispose = () =>
          pages.forEach((sheet) => URL.revokeObjectURL(sheet.url));
        setSheets(pages);
        setPartial(result.partial);
        setPage(
          Math.max(
            0,
            result.sheets.findIndex((s) => s.active),
          ) + 1,
        );
      } else if (kind === "pdf") {
        const lib = await import("pdfjs-dist");
        lib.GlobalWorkerOptions.workerSrc =
          "/readers/pdfjs-dist/build/pdf.worker.min.mjs";
        c.signal.throwIfAborted();
        const task = lib.getDocument({
          data: bytes,
          isEvalSupported: false,
          disableAutoFetch: true,
        });
        dispose = () => {
          void task.destroy();
        };
        setPdf(await task.promise);
      } else {
        const ext = name.split(".").pop()!.toLowerCase();
        const blob =
          kind === "drawing"
            ? await drawing(bytes, ext === "dwg", c.signal)
            : new Blob([bytes], {
                type:
                  "image/" +
                  (ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext),
              });
        c.signal.throwIfAborted();
        object = URL.createObjectURL(blob);
        setUrl(object);
      }
    }
    load().catch(() => {
      if (!c.signal.aborted) fail(true);
    });
    return () => {
      c.abort();
      dispose();
      URL.revokeObjectURL(object);
    };
  }, [kind, name, src, sw]);
  React.useEffect(() => {
    if (!pdf) return;
    let active = true,
      cancel = () => {};
    pdf
      .getPage(page)
      .then((p) => {
        const el = canvas.current;
        if (!active || !el) return;
        const bounds = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale:
            Math.min(4096, 2100 * zoom) / Math.max(bounds.width, bounds.height),
        });
        el.width = viewport.width;
        el.height = viewport.height;
        const task = p.render({ canvas: el, viewport });
        cancel = () => task.cancel();
        return task.promise;
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
      cancel();
    };
  }, [pdf, page, zoom]);
  const pageCount = pdf?.numPages ?? sheets.length;
  const current = sheets[page - 1];
  const unavailable = error || kind === "native";
  return (
    <section className="flex h-full min-h-[350px] flex-col overflow-hidden rounded-xl border border-slate-200">
      <header className="flex flex-wrap items-center gap-2 p-3 text-sm">
        <button className={btn} onClick={() => history.back()}>
          ← Geri
        </button>
        <strong className="min-w-0 flex-1 truncate">{name}</strong>
        {current && (
          <span className="text-sm text-slate-600">{current.name}</span>
        )}
        {(pdf || pageCount > 1) && (
          <>
            <button
              className={btn}
              disabled={page === 1}
              onClick={() => {
                reset();
                setPage(page - 1);
              }}
            >
              Önceki
            </button>
            {page} / {pageCount}
            <button
              className={btn}
              disabled={page === pageCount}
              onClick={() => {
                reset();
                setPage(page + 1);
              }}
            >
              Sonraki
            </button>
          </>
        )}
        {!unavailable && (
          <>
            {kind === "drawing" && (
              <button className={btn} onClick={() => toggle(!dark)}>
                {dark ? "Açık zemin" : "Koyu zemin"}
              </button>
            )}
            <button
              className={btn}
              aria-label="Uzaklaştır"
              onClick={() => scale(0.8)}
            >
              −
            </button>
            %{Math.round(100 * zoom)}
            <button
              className={btn}
              aria-label="Yakınlaştır"
              onClick={() => scale(1.25)}
            >
              +
            </button>
            <button className={btn} onClick={reset}>
              Sığdır
            </button>
          </>
        )}
        <a className={btn} href={src} download={name}>
          İndir
        </a>
      </header>
      <div
        className={
          "relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden border-t border-slate-200 " +
          (dark
            ? "bg-slate-950"
            : kind === "drawing"
              ? "bg-white"
              : "bg-slate-100")
        }
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          if (drag.current)
            move({
              x: e.clientX - drag.current.x,
              y: e.clientY - drag.current.y,
            });
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={reset}
        onWheel={(e) => scale(e.deltaY > 0 ? 0.9 : 1 / 0.9)}
      >
        {unavailable ? (
          <p className="max-w-md p-4 text-center">
            {error
              ? "Önizleme açılamadı. Dosyayı indirerek inceleyebilirsiniz."
              : "Orijinal dosya saklandı. Bu biçim doğrudan görüntülenemiyor. 3D için STEP, teknik çizim için DXF veya PDF yükleyin."}
          </p>
        ) : !url && !pdf && !current ? (
          sw ? (
            "Teknik resim tarayıcıda hazırlanıyor…"
          ) : (
            "Açılıyor…"
          )
        ) : (
          <div
            className="pointer-events-none flex h-[94%] w-[94%] items-center justify-center"
            style={{
              transform:
                "translate(" +
                pos.x +
                "px," +
                pos.y +
                "px) scale(" +
                zoom +
                ")",
            }}
          >
            {pdf ? (
              <canvas
                ref={canvas}
                className="max-h-full max-w-full bg-white shadow-md"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt={name}
                src={current?.url ?? url}
                onError={() => fail(true)}
                className={
                  "h-full w-full object-contain " + (dark ? "invert" : "")
                }
              />
            )}
          </div>
        )}
      </div>
      <footer className="flex justify-between border-t border-slate-200 px-4 py-2 text-xs text-slate-600">
        {sw ? (
          <span>
            SolidWorks · 2D {partial && "· Bazı öğeler eksik olabilir"}
          </span>
        ) : kind === "drawing" ? (
          "2D çizim · Geometri önizlemesi"
        ) : kind === "pdf" ? (
          "PDF"
        ) : kind === "image" ? (
          "Görsel"
        ) : (
          "CAD"
        )}
        {sw && (
          <a
            className="underline"
            href="/opensw/rights.html"
            target="_blank"
            rel="noreferrer"
          >
            OpenSW · Kaynak ve lisans
          </a>
        )}
        {/\.dwg$/i.test(name) && (
          <a
            href="https://github.com/mlightcad/libredwg-web"
            target="_blank"
            rel="noreferrer"
          >
            LibreDWG-Web 0.9.16 · GPLv3 · Kaynak kodu
          </a>
        )}
        {!unavailable && (
          <span>Tekerlekle yakınlaştır · Sürükleyerek kaydır</span>
        )}
      </footer>
    </section>
  );
}
