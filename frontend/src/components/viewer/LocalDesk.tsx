"use client";
import { LocalBatch } from "./BatchConvert";
import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { format } from "./format";
const Flat = dynamic(() => import("./FlatView").then((m) => m.FlatView), {
  ssr: false,
});
const Tools = dynamic(() => import("./FileTools").then((m) => m.FileTools), {
  ssr: false,
});
const Model = dynamic(() => import("./LocalModel"), { ssr: false });
const btn =
  "rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm hover:bg-slate-100";
export default function LocalDesk() {
  const [source, show] = React.useState<{
    name: string;
    url: string;
    mode: string;
  }>();
  const [msg, alert] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(
    () => () => {
      if (source) URL.revokeObjectURL(source.url);
    },
    [source],
  );
  async function open(f?: File) {
    if (!f) return;
    alert("");
    const mode = /\.(stp|step|obj|stl)$/i.test(f.name)
      ? "mesh"
      : format(f.name);
    if (!mode || mode === "native")
      return alert("Bu dosya türü yerel görüntüleme için desteklenmiyor.");
    if (f.size > (mode === "mesh" ? 128 : 50) * 1024 ** 2)
      return alert("Boyut sınırı 3D için 128 MiB, diğer dosyalarda 50 MiB.");
    const bytes = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    if (
      (bytes[0] === 77 && bytes[1] === 90) ||
      (bytes[0] === 127 &&
        bytes[1] === 69 &&
        bytes[2] === 76 &&
        bytes[3] === 70)
    )
      return alert("Çalıştırılabilir dosyalar açılamaz.");
    show({ name: f.name, url: URL.createObjectURL(f), mode });
  }
  return (
    <main
      className="min-h-dvh bg-slate-50 text-slate-900"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void open(e.dataTransfer.files[0]);
      }}
    >
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-3">
        <Link href="/" className="font-bold text-blue-800">
          StellCodex
        </Link>
        <span className="mr-auto text-sm text-teal-800">Yerel çalışma</span>
        {source && (
          <>
            <button className={btn} onClick={() => input.current?.click()}>
              Dosya değiştir
            </button>
            <button
              className={btn}
              onClick={() => {
                show(undefined);
                alert("");
              }}
            >
              Kapat
            </button>
          </>
        )}
        <Link className={btn} href="/projects">
          Diskim
        </Link>
      </header>
      <input
        type="file"
        hidden
        ref={input}
        onChange={(e) => {
          void open(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {msg && (
        <p className="p-3 text-center text-red-700" role="alert">
          {msg}
        </p>
      )}
      {!source ? (
        <div className="mx-auto max-w-4xl px-5 py-12 text-center md:py-24">
          <h1 className="text-3xl font-semibold tracking-tight md:text-5xl">
            Dosyanı tarayıcıda aç
          </h1>
          <p className="my-5 text-slate-600">
            Üyelik gerekmez. Seçtiğin dosya cihazında işlenir ve Diskim’e
            yüklenmez.
          </p>
          <a className="mb-5 block font-semibold text-teal-800 underline" href="/montaj/index.html">
            Örnek STEP montajlarını aç · 1.000–10.000 parça
          </a>
          <button
            className="my-5 flex w-full flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-blue-300 bg-white px-4 py-16 hover:bg-blue-50"
            onClick={() => input.current?.click()}
          >
            <strong className="rounded-lg bg-blue-700 px-7 py-3 text-white">
              Dosya seç
            </strong>
            veya buraya sürükle
          </button>
          <LocalBatch />
          <div className="grid grid-cols-2 gap-3 text-left md:grid-cols-3">
            {[
              ["3D ölç ve dönüştür", "STEP · STL · OBJ · GLB · SLDPRT"],
              ["Teknik çizim", "DWG · DXF · SLDDRW"],
              ["Belge ve metin", "PDF · DOCX · XLSX · PPTX"],
              ["Arşivden çıkar", "ZIP · RAR · 7Z · TAR"],
              ["Görsel düzenle", "JPG · PNG · GIF · WebP"],
              ["Medya oynat", "MP4 · WebM · MP3 · WAV"],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl border bg-white p-4">
                <strong className="text-sm">{a}</strong>
                <p className="mt-2 text-xs text-slate-500">{b}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div key={source.url} className="h-[calc(100dvh-105px)] min-h-96 p-2">
          {source.mode === "mesh" ? (
            <Model {...source} />
          ) : ["drawing", "pdf", "image"].includes(source.mode) ? (
            <Flat id="" name={source.name} shared={source.url} />
          ) : (
            <Tools
              id=""
              mode={source.mode}
              shared={source.url}
              name={source.name}
            />
          )}
        </div>
      )}
    </main>
  );
}
