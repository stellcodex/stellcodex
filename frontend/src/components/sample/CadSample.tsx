"use client";

import * as React from "react";
import Image from "next/image";
import { CadSampleFallback, type CadSampleFailure } from "./CadSampleFallback";

const loadScene = () => import("./CadSampleScene");
const CadSampleScene = React.lazy(loadScene);
const CadSampleCpuScene = React.lazy(() => import("./CadSampleCpuScene"));

class SampleBoundary extends React.Component<{onFailure: () => void; children: React.ReactNode}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export type SampleMode = "part" | "assembly";
export type SampleOccurrence = "Plaka-1" | "Plaka-2";
export type SampleDimensions = readonly [number, number, number];

export function CadSample() {
  const [opened,setOpened] = React.useState(false);
  const [renderer,setRenderer] = React.useState<"webgl"|"cpu">("webgl");
  const rendererRef = React.useRef<"webgl"|"cpu">("webgl");
  const [phase,setPhase] = React.useState<"standing"|"loading"|"ready"|"unavailable">("standing");
  const [failure,setFailure] = React.useState<CadSampleFailure>("load");
  const [mode,setMode] = React.useState<SampleMode>("part");
  const [selected,setSelected] = React.useState<SampleOccurrence | null>(null);
  const [dimensions,setDimensions] = React.useState<SampleDimensions | null>(null);
  const [section,setSection] = React.useState<number | null>(null);
  const [turn,setTurn] = React.useState(0);
  const [scale,setScale] = React.useState(1);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const exportActive = React.useRef(false);
  const [exportState,setExportState] = React.useState<"idle"|"working"|"sent"|"failed">("idle");

  const useCpu = React.useCallback(() => {
    if (rendererRef.current !== "webgl") return false;
    rendererRef.current = "cpu";
    setRenderer("cpu");
    setPhase("loading");
    return true;
  }, []);
  const onReady = React.useCallback((value: SampleDimensions | null) => {
    if (rendererRef.current !== renderer) return;
    setDimensions(value);
    setPhase("ready");
  }, [renderer]);
  const onFailure = React.useCallback((reason: CadSampleFailure) => {
    setFailure(reason);
    setPhase("unavailable");
  }, []);
  const onSceneFailure = React.useCallback(() => {
    if (rendererRef.current !== renderer) return;
    if (!useCpu()) onFailure("load");
  }, [onFailure, renderer, useCpu]);
  React.useEffect(() => {
    if (phase !== "loading") return;
    const timer = window.setTimeout(() => {
      if (rendererRef.current !== renderer) return;
      if (!useCpu()) onFailure("timeout");
    }, 25_000);
    return () => window.clearTimeout(timer);
  }, [phase,onFailure,renderer,useCpu]);

  function openSample() {
    setOpened(true);
    // A WebGL-disabled browser can still inspect the pinned demo geometry.
    try {
      const probe = document.createElement("canvas").getContext("webgl2");
      if (!probe) useCpu();
      else probe.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      useCpu();
    }
    setPhase("loading");
  }

  function showMode(next: SampleMode) {
    if (mode === next || phase !== "ready" || exportActive.current) return;
    setSelected(null);
    setSection(null);
    setDimensions(null);
    setExportState("idle");
    setTurn(0);
    setScale(1);
    setPhase("loading");
    setMode(next);
  }

  function downloadPng() {
    const canvas = canvasRef.current;
    if (phase !== "ready" || !canvas || exportActive.current) return;
    if (!canvas.width || !canvas.height || canvas.width * canvas.height > 1_000_000) {
      setExportState("failed");
      return;
    }
    exportActive.current = true;
    setExportState("working");
    const filename = mode === "assembly" ? "stellcodex-ornek-montaj.png" : "stellcodex-ornek-parca.png";
    const finish = (next: "sent" | "failed") => {
      exportActive.current = false;
      setExportState(next);
    };
    try {
      canvas.toBlob((blob) => {
        if (!blob || blob.type !== "image/png" || blob.size === 0) return finish("failed");
        let href: string | undefined;
        let link: HTMLAnchorElement | undefined;
        try {
          href = URL.createObjectURL(blob);
          link = document.createElement("a");
          link.href = href;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          finish("sent");
        } catch {
          finish("failed");
        } finally {
          link?.remove();
          const capturedHref = href;
          if (capturedHref) window.setTimeout(() => URL.revokeObjectURL(capturedHref), 5000);
        }
      }, "image/png");
    } catch {
      finish("failed");
    }
  }

  return (
    <main lang="tr" className="mx-auto min-h-screen max-w-3xl space-y-5 px-4 py-6 text-slate-900 sm:px-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-slate-600">StellCodex · Örnek parça</p>
        <h1 className="text-2xl font-semibold sm:text-3xl">Delikli plakayı incele</h1>
        <p className="max-w-prose text-sm leading-6 text-slate-700">Hesap açmadan 40 × 30 × 10 mm boyutlu, 10 mm delikli örnek parçayı incele. Bu bir eğitim modelidir; dosya yüklemez veya kaydetmez.</p>
      </header>
      {opened && phase !== "unavailable" ? (
        <div aria-label="Örnek modu" className="flex flex-wrap gap-2" role="group">
          <button aria-pressed={mode === "part"} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm aria-pressed:bg-slate-100" disabled={phase !== "ready" || exportState === "working"} onClick={() => showMode("part")} type="button">Parça</button>
          <button aria-pressed={mode === "assembly"} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm aria-pressed:bg-slate-100" disabled={phase !== "ready" || exportState === "working"} onClick={() => showMode("assembly")} type="button">Montaj</button>
        </div>
      ) : null}
      <figure className="space-y-3">
        <div className="relative flex h-[330px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-[420px]">
          {phase !== "ready" ? (
            <Image alt="Örnek plakanın eğik görünümü; ortada yuvarlak delik" className="max-h-full max-w-full h-auto w-auto object-contain" height={363} loading="eager" src="/demo-cad/plate-36f2ad9b.png" unoptimized width={354} />
          ) : null}
          {opened && phase !== "unavailable" ? (
            <div className={"absolute inset-0 " + (phase === "ready" ? "" : "opacity-0")}>
              <SampleBoundary key={renderer + ':' + mode} onFailure={onSceneFailure}>
                <React.Suspense fallback={null}>
                  {renderer === "cpu" ? (
                    <CadSampleCpuScene mode={mode} onReady={onReady} scale={scale} section={section} selected={selected} turn={turn} />
                  ) : (
                    <CadSampleScene canvasRef={canvasRef} mode={mode} onReady={onReady} scale={scale} section={section} selected={selected} turn={turn} />
                  )}
                </React.Suspense>
              </SampleBoundary>
            </div>
          ) : null}
        </div>
        <figcaption aria-live="polite" className="min-h-6 text-sm text-slate-600">
          {phase === "standing" ? "Önceden oluşturulmuş görünüm. 3B model yalnızca istersen yüklenir." : null}
          {phase === "loading" ? "3B örnek yükleniyor…" : null}
          {phase === "ready" && renderer === "cpu" ? " Temel görünüm (WebGL gerektirmez). PNG dışa aktarma bu modda yok. " : null}
          {phase === "ready" ? mode === "assembly"
            ? "Montaj: Aynı örnek parçanın iki ayrı yerleşimi."
            : "3B örnek açık. Parçayı döndür veya yakınlaştır." : null}
          {phase === "unavailable" ? <CadSampleFallback reason={failure} mode={mode} /> : null}
        </figcaption>
      </figure>
      {!opened ? (
        <button className="min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white" onClick={openSample} type="button">3B örneği aç</button>
      ) : null}
      {phase === "ready" && dimensions ? (
        <section aria-label="Modelin dış ölçüleri" className="rounded-lg border border-slate-200 px-4 py-3">
          <h2 className="text-sm font-medium">Modelin dış ölçüleri</h2>
          <p className="text-sm tabular-nums" data-testid="demo-dimensions">
            {dimensions.map((value)=>new Intl.NumberFormat("tr-TR",{ maximumFractionDigits:2 }).format(value)).join(" × ")} mm
          </p>
          <p className="text-sm text-slate-600">3B örnek geometrisinden hesaplanan X × Y × Z. Kesit ve yakınlaştırma bu değerleri değiştirmez.</p>
        </section>
      ) : null}
      {phase === "ready" && mode === "assembly" ? (
        <div aria-label="Montaj parçaları" className="flex flex-wrap gap-2" role="group">
          {(["Plaka-1","Plaka-2"] as const).map((name,index) => (
            <button aria-pressed={selected === name} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm aria-pressed:border-sky-800 aria-pressed:bg-sky-100" key={name} onClick={() => setSelected(name)} type="button">Plaka {index+1}</button>
          ))}
        </div>
      ) : null}
      {phase === "ready" ? (
        <div aria-label="3B örnek kontrolleri" className="flex flex-wrap gap-2" role="group">
          <button className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm" onClick={() => setTurn((angle)=>(angle+Math.PI/6)%(Math.PI*2))} type="button">Döndür</button>
          <button className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm disabled:opacity-50" disabled={scale >= 1.6} onClick={() => setScale((zoom)=>Math.min(1.6,zoom+0.2))} type="button">Yakınlaştır</button>
          <button className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm disabled:opacity-50" disabled={scale === 1 && turn === 0 && section === null} onClick={() => { setScale(1); setTurn(0); setSection(null); }} type="button">Görünümü sıfırla</button>
          <button aria-pressed={section !== null} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm aria-pressed:bg-sky-100" onClick={() => setSection((current)=>current === null ? 50 : null)} type="button">Kesit önizleme</button>
          {renderer === "webgl" ? (
            <button className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm disabled:opacity-50" disabled={exportState === "working"} onClick={downloadPng} type="button">PNG indir</button>
          ) : null}
        </div>
      ) : null}
      {phase === "ready" && section !== null ? (
        <div className="space-y-2 rounded-lg border border-slate-200 px-4 py-3">
          <label className="block text-sm font-medium" htmlFor="demo-section-position">Kesit konumu</label>
          <input className="h-11 w-full accent-sky-800" id="demo-section-position" max={90} min={10} onChange={(event)=>setSection(Number(event.currentTarget.value))} step={5} type="range" value={section} />
          <p className="text-sm text-slate-600">Bu görsel bir önizlemedir, ölçülü teknik kesit çizimi değildir.</p>
        </div>
      ) : null}
      {phase === "ready" ? (
        <p aria-live="polite" className="text-sm text-slate-600">
          {exportState === "working" ? "Görüntü hazırlanıyor…" : null}
          {exportState === "sent" ? "PNG indirmesi başlatıldı." : null}
          {exportState === "failed" ? "PNG oluşturulamadı. Görünümü yenileyip tekrar dene." : null}
        </p>
      ) : null}
    </main>
  );
}
