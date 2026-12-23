"use client";
import { useEffect, useRef, useState } from "react";
import type { Group } from "../core-engine/io/triangles";
import Viewport3D, { type Model } from "./Viewport3D";
import FeatureSidebar from "./FeatureSidebar";
import ConvertStrip from "./ConvertStrip";
import { openBody, type DocumentBody } from "./engine";
import ProjectBar, { canReplace, changed, type Saved } from "./ProjectBar";
import {
  plateStep,
  rebuild,
  replayPlate,
  type Action,
  type PlateAction,
} from "./history";
import SketchPanel from "./SketchPanel";
import { iges, calculate, display, save } from "./engine";
import Operations from "./Operations";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
import { Icon, views, type ViewRequest } from "./Tools";
import { readDriveFile } from "../drive";
import "./cad.css";
export default function StellCadApp({ driveId = "" }: { driveId?: string }) {
  useEffect(() => {
    if (window.matchMedia("(max-width:760px)").matches) toggle(false);
  }, []);
  const [cameraView, orient] = useState<ViewRequest>();
  const [current, update] = useState<Saved>();
  const sample = useRef<Saved | undefined>(undefined);
  const [steps, setSteps] = useState<Model[]>([
    {
      height: 24.5,
      corner: "",
      hole: false,
      label: "Plaka · 64 × 44 × 24.50 mm",
    },
  ]);
  const [i, go] = useState(0),
    [open, toggle] = useState(true),
    [selected, select] = useState(false);
  const [height, set] = useState<number | null>(null),
    drag = useRef(0);
  const [candidate, preview] = useState<DocumentBody>(),
    [file, load] = useState<DocumentBody>(),
    [busy, wait] = useState(Boolean(driveId)),
    [error, warn] = useState("");
  const [material, change] = useState<Material>("Rijit");
  const model = steps[i],
    [min, max] = profiles[material];
  const [platePreview, showPlate] = useState<Model[]>();
  const [selection, highlight] = useState<{ id: string; group: Group }>();
  const target =
    selection && selection.id === file?.geometry.uuid
      ? selection.group
      : undefined;
  const [action, choose] = useState<Action>("Hole");
  const [size, setSize] = useState(4);
  const activeSteps = steps.slice(0, i + 1);
  const [view, setView] = useState<{
    source: Uint8Array;
    active?: number;
    hidden: number[];
  }>();
  const solids =
    file?.result.editable && (file.result.topology?.solidCount ?? 0) > 1
      ? file.result.topology?.solids
      : undefined;
  const currentView =
    solids && view?.source === file?.source ? view : undefined;
  const active = currentView?.active,
    hidden = currentView?.hidden;
  function changeSolid(index: number, toggle = false) {
    if (!file || busy || pending) return;
    pick(false);
    const invisible = hidden ?? [];
    const hiding = toggle && !invisible.includes(index);
    setView({
      source: file.source,
      active: hiding ? (active === index ? undefined : active) : index,
      hidden: hiding
        ? [...invisible, index]
        : invisible.filter((n) => n !== index),
    });
  }
  const savedView = solids
    ? {
        count: solids.length,
        active: active ?? null,
        hidden: [...(hidden ?? [])].sort((a, b) => a - b),
      }
    : undefined;
  const dirty = changed(current, file, activeSteps, material, savedView);
  const [replaySolid, setReplaySolid] = useState<number>();
  const [sketch, draw] = useState<"solid" | "surface">();
  const [newBody, stage] = useState<DocumentBody>();
  const pending =
    !!sketch || !!newBody || !!candidate || !!platePreview || height !== null;
  useEffect(() => {
    if (!driveId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function openFromDrive() {
      try {
        const source = await readDriveFile(driveId, signal);
        if (signal.aborted) return;
        const surface = /\.ige?s$/i.test(source.name);
        const doc = await (surface ? iges(source) : openBody(source));
        if (!signal.aborted) {
          if (surface) stage(doc);
          else load(doc);
        }
      } catch (e) {
        if (!signal.aborted)
          warn(e instanceof Error ? e.message : "Dosya açılamadı");
      } finally {
        if (!signal.aborted) wait(false);
      }
    }
    void openFromDrive();
    return () => controller.abort();
  }, [driveId]);
  async function convert() {
    if (!file || pending || busy) return;
    wait(true);
    warn("");
    try {
      const { format, bytes, editable } = file.result;
      const r = await calculate({
        format,
        bytes,
        convert: editable ? "exchange" : "repair",
      });
      pick(false);
      stage(
        display(
          file.name.replace(/\.[^.]+$/, "") + "-convert." + r.format,
          r,
          r.reports,
          true,
        ),
      );
    } catch {
      warn("Kapalı sonuç üretilemedi. Mevcut belge korundu.");
    } finally {
      wait(false);
    }
  }
  async function edit(index: number, value: number) {
    warn("");
    wait(true);
    try {
      if (file) {
        const f = file.features.find((f) => f.index === index);
        if (f) {
          const rebuilt = await rebuild(file, f.action, value, index);
          if (solids) {
            pick(false);
            setReplaySolid(f.solid ?? undefined);
          }
          preview(rebuilt);
        }
      } else {
        showPlate(replayPlate(steps.slice(0, i + 1), index, value));
        pick(false);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      wait(false);
    }
  }
  function commit(action: PlateAction, size: number) {
    setSteps([...steps.slice(0, i + 1), plateStep(model, action, size)]);
    go(i + 1);
    set(null);
  }
  function pick(v: boolean) {
    highlight(undefined);
    choose("Hole");
    select(v);
    set(null);
  }
  const operations = !newBody && !sketch && file?.result.editable && (
    <Operations
      solid={active}
      key={file.geometry.uuid + active + (target?.key ?? "")}
      action={
        target || !["Shell", "Pull", "Push", "Extrude"].includes(action)
          ? action
          : "Hole"
      }
      choose={choose}
      size={size}
      set={setSize}
      target={target?.key}
      body={file}
      apply={(doc) => {
        load(doc);
        pick(false);
      }}
      candidate={candidate}
      preview={(doc) => {
        setReplaySolid(undefined);
        preview(doc);
      }}
      busy={busy}
      wait={wait}
      warn={warn}
    />
  );
  return (
    <main className="stellcad">
      <header>
        <button
          aria-label="Panel"
          title="İşlem ağacı"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <Icon name="tree" />
        </button>
        <a href="/projects" title="Diskim’e dön" aria-label="Diskim’e dön">
          ← Diskim
        </a>
        <strong>
          STELL<span>CAD</span>
        </strong>
        <div className="cad-group">
          {" "}
          <button
            title="Geri al"
            aria-label="Geri al"
            disabled={busy || pending || !!file || !i}
            onClick={() => {
              set(null);
              go(i - 1);
            }}
          >
            <Icon name="undo" />
          </button>
          <button
            title="Yinele"
            aria-label="Yinele"
            disabled={busy || pending || !!file || i === steps.length - 1}
            onClick={() => {
              set(null);
              go(i + 1);
            }}
          >
            <Icon name="redo" />
          </button>
        </div>
        <div className="cad-group">
          <button disabled={busy || pending} onClick={() => pick(!file)}>
            <Icon name="select" />
            Seç
          </button>
          <button
            disabled={busy || pending}
            onClick={() => {
              pick(false);
              draw("solid");
            }}
          >
            <Icon name="draw" />
            Çiz
          </button>
          <button
            disabled={busy || pending}
            onClick={() => {
              pick(false);
              draw("surface");
            }}
          >
            <Icon name="surface" />
            Yüzey
          </button>
          {file && !file.result.editable && (
            <button onClick={() => save(file)}>
              İndir · {file.result.format.toUpperCase()}
            </button>
          )}
          {file && !file.result.editable && (
            <button disabled={busy || pending} onClick={convert}>
              Sew/Kapat
            </button>
          )}
        </div>
        <button
          title="Ekrana sığdır"
          aria-label="Ekrana sığdır"
          disabled={!!sketch}
          onClick={() => orient({})}
        >
          <Icon name="fit" />
        </button>
        <label className="cad-view">
          <Icon name="cube" />
          <select
            aria-label="Görünüm"
            disabled={!!sketch}
            value=""
            onChange={(e) =>
              orient({ direction: e.target.value as keyof typeof views })
            }
          >
            <option value="" disabled>
              Görünüm
            </option>
            {Object.keys(views).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {file && (
          <button
            disabled={busy || pending}
            onClick={() => {
              if (!canReplace(dirty)) return;
              load(undefined);
              update(sample.current);
              if (sample.current) change(sample.current.material);
              preview(undefined);
              warn("");
              pick(false);
            }}
          >
            Örneğe dön
          </button>
        )}
        <label
          title="Bilgisayarımdan dosya aç"
          className="cad-open"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.currentTarget.querySelector("input")?.click();
            }
          }}
        >
          <Icon name="open" />
          {busy ? "Okunuyor…" : "Dosya aç"}
          <input
            hidden
            disabled={busy || pending}
            type="file"
            accept=".stl,.3mf,.step,.stp,.glb,.igs,.iges"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f || !canReplace(dirty)) return;
              wait(true);
              warn("");
              try {
                if (/\.ige?s$/i.test(f.name)) {
                  stage(await iges(f));
                  pick(false);
                  return;
                }
                const next = await openBody(f);
                const from = file?.result.topology?.assembly?.ids;
                const to = next.result.topology?.assembly?.ids;
                if (
                  from &&
                  to &&
                  currentView &&
                  (active != null || hidden?.length) &&
                  from.length === to.length
                ) {
                  const positions = new Map(to.map((id, i) => [id, i]));
                  if (
                    from.every((id) => positions.has(id)) &&
                    window.confirm(
                      "Montaj kimlikleri eşleşti. Seçim ve gizli gövdeler yeni dosyaya aktarılsın mı?",
                    )
                  ) {
                    setView({
                      source: next.source,
                      active:
                        active == null
                          ? undefined
                          : positions.get(from[active]),
                      hidden: (hidden ?? []).map((i) =>
                        positions.get(from[i])!,
                      ),
                    });
                  }
                }
                load(next);
                if (!file) sample.current = current;
                update(undefined);
                preview(undefined);
                pick(false);
              } catch (e) {
                warn(e instanceof Error ? e.message : "Dosya açılamadı");
              } finally {
                wait(false);
              }
            }}
          />
        </label>
      </header>
      <div className="cad-document">
        <ProjectBar
          dirty={dirty}
          view={savedView}
          current={current}
          update={update}
          body={file}
          steps={activeSteps}
          material={material}
          blocked={busy || pending}
          wait={wait}
          warn={warn}
          restore={(s, doc) => {
            if (!file && doc) sample.current = current;
            load(doc);
            setView(
              doc && s.view
                ? {
                    source: doc.source,
                    active: s.view.active ?? undefined,
                    hidden: s.view.hidden,
                  }
                : undefined,
            );
            update(s);
            pick(false);
            change(s.material);
            if (s.steps) {
              setSteps(s.steps);
              go(s.steps.length - 1);
            }
          }}
        />
      </div>
      {error && <section role="alert">{error}</section>}
      {!target && operations}
      <article>
        {open && (
          <FeatureSidebar
            key={file?.geometry.uuid ?? "plate"}
            parameters={
              file
                ? file.history.map(
                    (_, idx) =>
                      file.features.find((f) => f.index === idx)?.size,
                  )
                : steps
                    .slice(0, i + 1)
                    .map((step) =>
                      step.action ? (step.size ?? undefined) : undefined,
                    )
            }
            disabled={busy || pending}
            edit={edit}
            badge={file?.result.badge}
            name={file?.name ?? "Plaka"}
            assembly={file?.result.topology?.assembly}
            assemblyWarning={file?.result.topology?.assemblyWarning}
            solids={solids}
            active={active}
            hidden={hidden}
            changeSolid={changeSolid}
            select={() => {
              if (busy || pending) return;
              pick(true);
              if (window.matchMedia("(max-width:760px)").matches) toggle(false);
            }}
            history={
              file ? file.history : steps.slice(0, i + 1).map((s) => s.label)
            }
          />
        )}
        <div className="scene">
          {sketch && (
            <SketchPanel
              busy={busy}
              wait={wait}
              surface={sketch === "surface"}
              finish={(doc) => {
                draw(undefined);
                stage(doc);
              }}
            />
          )}
          {newBody && (
            <nav>
              {newBody.result.reports.join(" · ")} Yeni{" "}
              {newBody.result.badge === "SF"
                ? "yüzey"
                : newBody.result.after.toFixed(3) + " mm³"}
              <button
                onClick={() => {
                  if (!canReplace(dirty)) return;
                  if (!file) sample.current = current;
                  update(undefined);
                  load(newBody);
                  stage(undefined);
                  pick(false);
                  warn("");
                }}
              >
                Yeni belgeyi aç
              </button>
              <button onClick={() => stage(undefined)}>İptal</button>
            </nav>
          )}
          <Viewport3D
            cameraView={cameraView}
            model={
              platePreview?.[i] ??
              (height === null ? model : { ...model, height })
            }
            selected={selected}
            geometry={(newBody ?? candidate ?? file)?.geometry}
            distance={
              !busy && !pending && (action === "Pull" || action === "Push")
                ? action === "Push"
                  ? -size
                  : size
                : undefined
            }
            move={(mm) => {
              choose(mm < 0 ? "Push" : "Pull");
              setSize(Math.abs(mm));
            }}
            active={
              newBody
                ? undefined
                : candidate && replaySolid != null
                  ? replaySolid
                  : active
            }
            hidden={
              newBody
                ? undefined
                : candidate && replaySolid != null
                  ? hidden?.filter((i) => i !== replaySolid)
                  : hidden
            }
            topology={
              newBody ? undefined : (candidate ?? file)?.result.topology
            }
            target={newBody || candidate ? undefined : target}
            onTarget={(group) => {
              if (!file || busy || pending) return;
              if (solids && group?.solid != null)
                setView({
                  source: file.source,
                  active: group.solid,
                  hidden: hidden ?? [],
                });
              select(false);
              choose(
                group?.anchor
                  ? "Pull"
                  : group?.key.startsWith("edge/")
                    ? "Fillet"
                    : "Hole",
              );
              highlight(group ? { id: file.geometry.uuid, group } : undefined);
            }}
            select={pick}
          />
          {target && operations}
          {platePreview && (
            <nav>
              <span>Önizleme · Yükseklik {platePreview[i].height} mm</span>
              <button
                onClick={() => {
                  setSteps(platePreview);
                  showPlate(undefined);
                }}
              >
                Uygula
              </button>
              <button onClick={() => showPlate(undefined)}>İptal</button>
            </nav>
          )}
          {selected &&
            !file &&
            !busy &&
            !sketch &&
            !newBody &&
            !platePreview && (
              <nav>
                {height === null ? (
                  <>
                    <button onClick={() => set(model.height)}>İt/Çek</button>
                    {["Fillet", "Chamfer"].map((c) => (
                      <button
                        key={c}
                        disabled={c === model.corner}
                        onClick={() => commit(c as PlateAction, 5)}
                      >
                        {c === "Fillet" ? "Radyüs" : "Pah"}
                      </button>
                    ))}
                    <button
                      disabled={model.hole}
                      onClick={() => commit("Hole", 14)}
                    >
                      Delik
                    </button>
                    <button
                      disabled={model.height < 3}
                      onClick={() => commit("Cut", 2)}
                    >
                      Kes
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="arrow"
                      aria-label="Yüksekliği sürükle"
                      onPointerDown={(e) => {
                        drag.current = e.clientY + height * 4;
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId))
                          set(
                            Math.min(
                              80,
                              Math.max(1, (drag.current - e.clientY) / 4),
                            ),
                          );
                      }}
                    >
                      ↕
                    </button>
                    <input
                      aria-label="Yükseklik"
                      type="number"
                      min="1"
                      max="80"
                      step=".01"
                      value={height || ""}
                      onChange={(e) => set(Number(e.target.value))}
                    />{" "}
                    mm
                    <button
                      disabled={
                        height < 1 || height > 80 || height === model.height
                      }
                      onClick={() => commit("Height", height)}
                    >
                      Uygula
                    </button>
                    <button onClick={() => set(null)}>İptal</button>
                  </>
                )}
              </nav>
            )}
          <output>
            {newBody
              ? newBody.history.join(" · ")
              : file
                ? !file.result.editable
                  ? "Kapalı katı doğrulanamadı · Salt okunur"
                  : (candidate ? "Önizleme · " : "") +
                    (candidate ?? file).result.after.toFixed(3) +
                    " mm³"
                : height !== null
                  ? model.height.toFixed(2) + " → " + height.toFixed(2) + " mm"
                  : selected
                    ? model.label
                    : "Düzenlemek için plakayı seçin"}
          </output>
        </div>
      </article>
      {file && (
        <ConvertStrip
          convert={convert}
          busy={busy || pending}
          file={file}
          material={material}
          change={change}
        />
      )}
      <footer>
        <span>
          {sketch
            ? "Çizim"
            : target
              ? "Seçili geometri"
              : (file?.name ?? "Plaka")}
        </span>
        <b>
          Tolerans ±{min.toFixed(2)} – {max.toFixed(2)} mm
        </b>
        <span>mm</span>
      </footer>
    </main>
  );
}
