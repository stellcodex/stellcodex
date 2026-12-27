import * as React from "react";
import { buildAssembly, loadAssembly } from "./stepAssembly";
import { ViewerCanvas } from "./ViewerCanvas";
import { localMesh } from "./localMesh";
import { Mesh } from "three";
import { partRows, type PartPath } from "./inspectionGeometry";
import { useInspectionFullscreen } from "./useInspectionFullscreen";

export default function LocalModel({ name, url }: { name: string; url: string }) {
  const [model, set] = React.useState<ReturnType<typeof buildAssembly> | null>();
  const [selection, select] = React.useState<string[]>([]);
  const [hidden, setHidden] = React.useState<string[]>([]);
  const [isolated, setIsolated] = React.useState<string | null>(null);
  const [treeOpen, setTreeOpen] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [fit, reset] = React.useState({ mode: "model" as "model" | "selection", seq: 0 });
  const { root, full, expanded, toggle } = useInspectionFullscreen();
  function frame(mode: "model" | "selection") { reset(f => ({ mode, seq: f.seq + 1 })); }
  function choose(id: string) {
    select([id]);
    setHidden(h => h.filter(x => x !== id));
    setIsolated(v => v && v !== id ? null : v);
  }
  React.useEffect(() => {
    const c = new AbortController();
    let resource: ReturnType<typeof buildAssembly> | null = null;
    function done(value: typeof resource) {
      resource = value;
      if (!c.signal.aborted) set(value);
    }
    if (/\.ste?p$/i.test(name))
      loadAssembly("", c.signal, (parts) => done(parts?.length ? buildAssembly(parts) : null), url);
    else localMesh("", name, c.signal, url).then(done).catch(() => done(null));
    return () => {
      c.abort();
      resource?.scene.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose();
          for (const mat of [o.material].flat()) { mat.map?.dispose(); mat.dispose(); }
        }
      });
    };
  }, [name, url]);
  if (!model) return <p role="status" className="p-8 text-center">{model === null ? "Model okunamadı. Harici bağımlılıkları ve biçimi kontrol edin." : "Model hazırlanıyor…"}</p>;
  const rows = partRows(model.nodes).map((item, i) => ({ ...item, i, path: model.paths?.[i]?.length ? model.paths[i] : item.path }));
  const visibleRows = rows.filter(({n,path}) => (n.label + " " + path.map(p=>p.name).join(" ")).toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr").trim()));
  type Row = typeof rows[number];
  function renderTree(items: Row[], depth=0): React.ReactNode {
    const groups = new Map<string, { path: PartPath; items: Row[] }>();
    const result: React.ReactNode[] = [];
    for (const item of items) {
      const branch = item.path[depth];
      if (branch) {
        const group = groups.get(branch.id) ?? { path: item.path, items: [] };
        group.items.push(item); groups.set(branch.id, group); continue;
      }
      const id = item.n.occurrenceId;
      result.push(<button type="button" key={id} title={item.n.label} aria-pressed={selection.includes(id)} className="block w-full truncate rounded px-2 py-2 text-left text-sm hover:bg-slate-100 aria-pressed:bg-blue-100" onClick={() => choose(id)}>{item.n.label}{(hidden.includes(id) || isolated && isolated !== id) ? " · Gizli" : ""}</button>);
    }
    for (const [id,group] of groups) result.push(<details key={id} open className="pl-2"><summary className="cursor-pointer break-words text-sm">{group.path[depth].name}</summary>{renderTree(group.items,depth+1)}</details>);
    return result;
  }
  const button = "rounded-lg border bg-white px-2 py-2 text-sm hover:bg-slate-100 disabled:opacity-50";
  const selected = selection[0];
  return (
    <div ref={root} className={(expanded ? "fixed inset-0 z-50 " : "") + (full ? "h-dvh min-h-0 " : "h-full ") + "flex flex-col overflow-hidden rounded-lg border bg-white text-slate-900"}>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
        <strong className="min-w-0 flex-1 truncate">{name}</strong>
        {rows.length} parça
        <button className={button} onClick={() => frame("model")}>Sığdır</button>
        <button className={button} aria-pressed={treeOpen} onClick={() => setTreeOpen(v=>!v)}>Unsur / parça ağacı</button>
        <button className={button} onClick={() => void toggle()}>{full ? "Tam ekrandan çık" : "Tam ekran"}</button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        {treeOpen && <aside aria-label="Unsur ve parça ağacı" className="flex h-[35%] min-h-0 shrink-0 flex-col border-r md:h-full md:w-64">
          <h2 className="p-3 text-sm font-semibold">Montaj / geometri ağacı</h2>
          <p className="px-3 text-xs text-slate-600">Özgün CAD unsur geçmişi değildir.</p>
          <input aria-label="Parça ara" placeholder="Parça ara" className="m-2 rounded border px-2 py-1 text-sm" value={search} onChange={e => setSearch(e.target.value)}/>
          <div className="min-h-0 flex-1 overflow-auto p-2">{renderTree(visibleRows)}</div>
          <div className="flex flex-wrap gap-1 border-t p-2">
            <button className={button} disabled={!selected} onClick={() => frame("selection")}>Odaklan</button>
            <button className={button} disabled={!selected} onClick={()=>{setIsolated(selected);frame("selection")}}>Yalnız göster</button>
            <button className={button} disabled={!selected} onClick={()=>{setHidden(v=>[...v, selected]);select([]);setIsolated(null)}}>Gizle</button>
            <button className={button} onClick={()=>{setHidden([]);setIsolated(null);select([]);frame("model")}}>Tümü</button>
          </div>
        </aside>}
        <div className="min-h-0 min-w-0 flex-1">
          <ViewerCanvas assembly={model.scene} directGeometry viewer={{ state:"ready", stateMessage:"", file:{kind:"3d",originalName:name}, nodes:model.nodes, modelUrl:null, contentUrl:null }} onSelectOccurrence={choose} onClear={() => select([])} selectedOccurrenceIds={selection} hiddenOccurrenceIds={hidden} isolatedOccurrenceId={isolated} fitMode={fit.mode} fitSequence={fit.seq} />
        </div>
      </div>
    </div>
  );
}
