"use client";

import * as React from "react";
import { useViewerFullscreen } from "../viewer/useViewerFullscreen";
import { format } from "../viewer/format";
import { FileTools } from "../viewer/FileTools";
import { FlatView } from "../viewer/FlatView";
import Link from "next/link";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { usePolling } from "@/lib/hooks/usePolling";
import { useViewerData } from "@/lib/hooks/useViewerData";
import type { ViewerModel, ViewerNodeRecord } from "@/lib/contracts/ui";
import { buildAssembly, loadAssembly } from "../viewer/stepAssembly";
import { CadMenu, type CadPopup, type Direction } from "../viewer/CadMenu";
import { CadIcon } from "../viewer/CadNavigation";
import { ViewerCanvas } from "../viewer/ViewerCanvas";

const leaves = (nodes: ViewerNodeRecord[]): ViewerNodeRecord[] =>
  nodes.flatMap((n) => (n.children.length ? leaves(n.children) : [n]));

export function ViewerWorkspace({ fileId }: { fileId: string }) {
  return <Workspace key={fileId} fileId={fileId} />;
}

function Workspace({ fileId }: { fileId: string }) {
  const { viewer, loading, error, refresh } = useViewerData(fileId);
  usePolling({
    enabled: viewer?.state === "processing" && !loading,
    intervalMs: 5000,
    callback: refresh,
  });
  if (error)
    return (
      <RouteErrorState
        actionLabel="Yenile"
        description={error}
        onAction={() => void refresh()}
        title="Model açılamadı"
      />
    );
  const mode = viewer && format(viewer.file.originalName);
  if (
    viewer &&
    mode &&
    ["archive", "office", "video", "audio", "text"].includes(mode)
  )
    return (
      <FileTools id={fileId} name={viewer.file.originalName} mode={mode} />
    );
  if (viewer && mode && mode !== "mesh")
    return <FlatView id={fileId} name={viewer.file.originalName} />;
  if (viewer && mode === "mesh")
    return (
      <Inspector
        viewer={{
          ...viewer,
          state: "ready",
          file: { ...viewer.file, kind: "3d" },
        }}
      />
    );
  if (!viewer || viewer.state === "processing")
    return <RouteLoadingState title="Model hazırlanıyor…" />;
  return <Inspector viewer={viewer} />;
}

function Inspector({ viewer }: { viewer: ViewerModel }) {
  const { fileId, originalName } = viewer.file;
  const step = /\.ste?p$/i.test(originalName) && viewer.state === "ready";
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const [assembly, setAssembly] = React.useState<ReturnType<
    typeof buildAssembly
  > | null>();
  const [selected, setSelected] = React.useState("");
  const [hidden, setHidden] = React.useState<string[]>([]);
  const [solo, setSolo] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [popup, setPopup] = React.useState<CadPopup | null>(null);
  const close = React.useCallback(() => setPopup(null), []);
  const viewport = React.useRef<HTMLElement>(null);
  const [fit, setFit] = React.useState({
    mode: "model" as "model" | "selection",
    seq: 0,
    direction: undefined as Direction | undefined,
  });
  const root = React.useRef<HTMLDivElement>(null);
  const { active: full, expanded, toggle: fullscreen } = useViewerFullscreen(root);
  const [showParts, setShowParts] = React.useState(false);
  const row = React.useRef<HTMLButtonElement>(null);
  const three = viewer.file.kind === "3d";
  React.useEffect(() => {
    if (!step) return;
    const controller = new AbortController();
    let data: ReturnType<typeof buildAssembly> | undefined;
    const start = () => loadAssembly(fileId, controller.signal, (parts) => {
      if (parts?.length) data = buildAssembly(parts);
      setAssembly(data ?? null);
    });
    // Give the preview a head start and skip abandoned mounts.
    const timer = window.setTimeout(start, viewer.modelUrl ? 150 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
      data?.scene.children.forEach((o) => {
        if ("isMesh" in o) {
          const m = o as import("three").Mesh;
          m.geometry.dispose();
          if (!Array.isArray(m.material)) m.material.dispose();
        }
      });
    };
  }, [fileId, step, attempt, viewer.modelUrl]);
  React.useEffect(() => {
    row.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const [skipped, setSkipped] = React.useState(0);
  const sw = /\.sld(prt|asm)$/i.test(originalName);
  const rights = sw ? (
    <a
      className="text-xs text-blue-700 underline"
      href="/opensw/rights.html"
      target="_blank"
      rel="noopener noreferrer"
    >
      OpenSW · Kaynak ve lisans
    </a>
  ) : null;
  const local = format(originalName) === "mesh";
  React.useEffect(() => {
    if (!local) return;
    const c = new AbortController();
    import("../viewer/localMesh")
      .then((m) => m.localMesh(fileId, originalName, c.signal))
      .then((data) => {
        if (!c.signal.aborted) {
          setAssembly(data);
          setSkipped(data.skipped);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setAssembly(null);
      });
    return () => c.abort();
  }, [fileId, originalName, local]);
  const nodes = assembly?.nodes ?? viewer.nodes;
  const parts = React.useMemo(() => leaves(nodes), [nodes]);
  const active = parts.find((n) => n.occurrenceId === selected);
  const waiting = step && assembly === undefined;
  const multi = parts.length > 1;
  const filtered = parts
    .map((n, i) => ({ n, i }))
    .filter(({ n, i }) =>
      (String(i + 1) + " " + n.label)
        .toLocaleLowerCase("tr")
        .includes(search.trim().toLocaleLowerCase("tr")),
    );
  function renderParts(items: typeof filtered, depth = 0): React.ReactNode {
    const groups = new Map<string, typeof items>();
    const rows: React.ReactNode[] = [];
    for (const item of items) {
      const { n, i } = item;
      const branch = step && assembly?.paths?.[i]?.[depth];
      if (branch) {
        const children = groups.get(branch.id) ?? [];
        children.push(item);
        groups.set(branch.id, children);
        continue;
      }
      rows.push(
        <button
          key={n.occurrenceId}
          ref={selected === n.occurrenceId ? row : undefined}
          aria-pressed={selected === n.occurrenceId}
          title={n.label}
          onClick={() => choose(n.occurrenceId)}
          className="flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left text-sm hover:bg-slate-100 aria-pressed:bg-blue-100 aria-pressed:text-blue-900"
        >
          <span className="text-xs tabular-nums text-slate-500">
            {String(i + 1).padStart(2, "0")}
          </span>
          <span className="min-w-0 flex-1 truncate">{(step && assembly?.labels?.[i]) || n.label}</span>
          {(hidden.includes(n.occurrenceId) ||
            (solo && solo !== n.occurrenceId)) && (
            <span className="text-xs text-slate-500">Gizli</span>
          )}
        </button>
      );
    }
    for (const [id, children] of groups) {
      rows.push(
        <details key={id} open className="pl-2">
          <summary className="cursor-pointer break-words py-1 text-sm font-medium">
            {assembly?.paths?.[children[0].i][depth].name} ({children.length})
          </summary>
          {renderParts(children, depth + 1)}
        </details>,
      );
    }
    return rows;
  }
  const frame = (mode: "selection" | "model", direction?: Direction) =>
    setFit((prev) => ({ mode, direction, seq: prev.seq + 1 }));
  function restore() {
    setHidden([]);
    setSolo(null);
    setSelected("");
    setSearch("");
    frame("model");
  }
  function choose(id: string) {
    if (waiting) return;
    if (solo && solo !== id) {
      setSolo(null);
      frame("model");
    }
    setHidden((ids) => ids.filter((x) => x !== id));
    setSelected(selected === id ? "" : id);
    setSearch("");
  }
  function openMenu(menu: CadPopup) {
    if (!menu.views && menu.id && !waiting) {
      setSelected(menu.id);
      setSearch("");
    }
    setPopup(menu);
  }
  React.useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (
        !three ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input,textarea,select,button,a,[contenteditable]",
          ))
      )
        return;
      const rect = viewport.current?.getBoundingClientRect();
      if (event.code === "Space" && rect) {
        event.preventDefault();
        setPopup((prev) =>
          prev
            ? null
            : {
                x: rect.left + rect.width / 2 - 120,
                y: rect.top + rect.height / 2 - 110,
                views: true,
              },
        );
      }
    }
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [three]);
  function isolate() {
    setSolo(selected);
    frame("selection");
  }
  function hide() {
    setHidden([...hidden, selected]);
    setSelected("");
  }
  const actions: [string, () => void][] = [];
  if (popup?.id && active && !waiting) {
    if (popup.normal)
      actions.push(["Yüzeye dik bak", () => frame("selection", popup.normal)]);
    if (multi) {
      actions.push(["Seçime odaklan", () => frame("selection")]);
      if (!solo) {
        actions.push(["Yalnız göster", isolate]);
        if (hidden.length < parts.length - 1) actions.push(["Gizle", hide]);
      }
    }
    actions.push(["Seçimi kaldır", () => setSelected("")]);
  }
  if (hidden.length || solo) actions.push(["Tümünü göster", restore]);
  actions.push(["Sığdır", () => frame("model")]);
  if (local && !assembly)
    return assembly === null ? (
      <p>
        {sw
          ? "SolidWorks geometrisi okunamadı. Montajda görünür parça verisi eksik olabilir. STEP olarak dışa aktarıp tekrar deneyin."
          : "Model açılamadı. Harici dosyaları gömerek GLB olarak kaydedin."}{" "}
        {rights}{" "}
        <a
          className="underline"
          href={"/api/v1/files/" + encodeURIComponent(fileId) + "/content"}
        >
          Orijinali indir
        </a>
      </p>
    ) : (
      <div>
        <RouteLoadingState
          title={
            sw
              ? "SolidWorks modeli tarayıcıda hazırlanıyor…"
              : "Model okunuyor…"
          }
        />
        {rights}
      </div>
    );
  return (
    <div
      ref={root}
      data-cad-inspector
      className={
        (expanded ? "fixed inset-0 z-[100] h-dvh w-full rounded-none border-0 " : full ? "h-dvh w-full rounded-none border-0 " : "h-[max(420px,calc(100dvh_-_9rem))] md:h-[max(560px,calc(100dvh_-_11rem))] rounded-xl border border-slate-200 ") +
        "flex min-h-0 flex-col overflow-hidden bg-white text-slate-900"
      }
    >
      <header data-cad-header className="flex shrink-0 flex-nowrap items-center gap-1.5 border-b border-[#344a5f] bg-[#102031] px-2.5 py-2 text-slate-100 sm:gap-2 sm:px-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xs font-semibold sm:text-sm" title={originalName}>{originalName}</h1>
          <p className="truncate text-[10px] text-slate-400" role="status">
            {waiting?"Montaj arka planda hazırlanıyor…":three?parts.length+" parça"+(active?" · 1 seçili":""):"Dosya görünümü"}
          </p>
        </div>
        {rights}
        {three && <button type="button" title={showParts?"Parçaları gizle":"Parçaları göster"} aria-label={showParts?"Parçaları gizle":"Parçaları göster"} aria-pressed={showParts} onClick={()=>setShowParts(v=>!v)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-[#40566b] px-2 text-xs hover:bg-[#233c52] aria-pressed:bg-[#305776]"><CadIcon name="parts"/><span className="hidden sm:inline">Parçalar</span></button>}
        <Link title="Dosya ayrıntıları" aria-label="Dosya ayrıntıları" className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-[#40566b] px-2 text-xs hover:bg-[#233c52]" href={"/files/" + encodeURIComponent(fileId)}><CadIcon name="info"/><span className="hidden lg:inline">Dosya</span></Link>
        <button type="button" title={full||expanded?"Tam ekrandan çık":"Tam ekran"} aria-label={full||expanded?"Tam ekrandan çık":"Tam ekran"} onClick={()=>void fullscreen()} className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-[#286083] px-2 text-xs font-semibold hover:bg-[#347ba2]"><CadIcon name={full||expanded?"collapse":"expand"}/><span className="hidden sm:inline">{full||expanded?"Çık":"Tam ekran"}</span></button>
      </header>
      {sw && (
        <div className="bg-slate-50 px-4 py-1 text-xs text-slate-600">
          {/sldasm$/i.test(originalName)
            ? "Montaj önizlemesi · Dosyada kayıtlı görünür parçalar"
            : "Parça önizlemesi · STEP dönüşümü"}
          {skipped > 0 && (
            <strong className="ml-2 text-amber-800">
              {skipped} öğe görüntülenemedi.
            </strong>
          )}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-row overflow-hidden">
        {three && showParts && (
          <aside data-cad-parts className="absolute inset-y-0 left-0 z-40 flex w-[min(82%,290px)] min-h-0 flex-col border-r border-slate-200 bg-white shadow-xl md:static md:z-auto md:w-[260px] md:shrink-0 md:shadow-none">
            <div className="flex items-center justify-between gap-1 px-4 py-3 text-sm font-semibold">
              <h2>{step && !assembly ? "Birleşik önizleme" : "Montaj · " + parts.length + " parça"}</h2>
              <div className="flex items-center gap-2">
                {(hidden.length > 0 || solo) && <button onClick={restore} className="text-xs text-blue-700">Tümünü göster</button>}
                <button title="Parçaları kapat" aria-label="Parçaları kapat" onClick={()=>setShowParts(false)} className="rounded-md p-1 hover:bg-slate-100"><CadIcon name="close"/></button>
              </div>
            </div>
            {waiting ? (
              <p className="px-4 text-sm text-slate-600" role="status">
                Montaj parçaları arka planda yükleniyor…
              </p>
            ) : (
              <>
                {step && assembly === null && (
                  <p className="px-4 text-sm text-amber-800">
                    Parçalar okunamadı.{" "}
                    <button className="underline" onClick={() => { setAssembly(undefined); retry(); }}>
                      Tekrar dene
                    </button>
                  </p>
                )}
                {multi && (
                  <input
                    className="mx-3 mb-2 rounded-md border border-slate-200 px-3 py-2 text-sm"
                    placeholder="Parça ara"
                    aria-label="Parça ara"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                )}
                <div className="min-h-0 flex-1 overflow-auto p-2">
                  {renderParts(filtered)}
                  {!filtered.length && (
                    <p className="p-2 text-sm text-slate-500">
                      Parça bulunamadı.
                    </p>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
        <section ref={viewport} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
          <ViewerCanvas
            fullscreen={full || expanded}
            fileId={fileId}
            direction={fit.direction}
            onPopup={openMenu}
            viewer={{ ...viewer, nodes }}
            assembly={assembly?.scene}
            selectedOccurrenceIds={selected ? [selected] : []}
            hiddenOccurrenceIds={hidden}
            isolatedOccurrenceId={solo}
            onClear={() => setSelected("")}
            onSelectOccurrence={choose}
            fitMode={fit.mode}
            fitSequence={fit.seq}
          />
          </div>
          {popup && (
            <CadMenu
              popup={popup}
              close={close}
              actions={actions}
              title={
                popup.id && active && !waiting
                  ? String(parts.indexOf(active) + 1).padStart(2, "0") +
                    " · " +
                    active.label
                  : "Model"
              }
              orient={(d) => frame("model", d)}
              showViews={() => setPopup({ ...popup, views: true })}
            />
          )}
          {!popup && active && multi && (
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-[#344a5f] bg-[#162638] px-2 py-1 text-xs text-slate-100 [&>button]:whitespace-nowrap">
              <button title="Seçime odaklan" aria-label="Seçime odaklan" className="rounded border border-[#58718a] px-2 py-1.5" onClick={() => frame("selection")}><CadIcon name="fit" className="h-4 w-4"/></button>
              {solo ? (
                <button title="Montaja dön" aria-label="Montaja dön" className="rounded border border-[#58718a] px-2 py-1.5" onClick={restore}><CadIcon name="reset" className="h-4 w-4"/></button>
              ) : (
                <>
                  <button title="Yalnız göster" aria-label="Yalnız göster" className="rounded border border-[#58718a] px-2 py-1.5" onClick={isolate}><CadIcon name="isolate" className="h-4 w-4"/></button>
                  {hidden.length < parts.length - 1 && (
                    <button title="Gizle" aria-label="Gizle" className="rounded border border-[#58718a] px-2 py-1.5" onClick={hide}><CadIcon name="hide" className="h-4 w-4"/></button>
                  )}
                </>
              )}
              <button
                aria-label="Seçimi kaldır"
                className="px-3 text-xl"
                onClick={() => setSelected("")}
              >
                ×
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
