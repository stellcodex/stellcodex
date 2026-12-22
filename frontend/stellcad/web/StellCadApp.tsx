"use client";
import { useRef, useState } from "react";
import Viewport3D, { type Model } from "./Viewport3D";
import FeatureSidebar from "./FeatureSidebar";
import ConvertStrip from "./ConvertStrip";
import { openBody, type DocumentBody } from "./engine";
import ProjectBar, { canReplace, changed, type Saved } from "./ProjectBar";
import { plateStep, rebuild, replayPlate, type PlateAction } from "./history";
import Operations from "./Operations";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
import "./cad.css";
export default function StellCadApp() {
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
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [material, change] = useState<Material>("Rijit");
  const model = steps[i],
    [min, max] = profiles[material];
  const [platePreview, showPlate] = useState<Model[]>();
  const activeSteps = steps.slice(0, i + 1);
  const dirty = changed(current, file, activeSteps, material);
  const pending = !!candidate || !!platePreview || height !== null;
  async function edit(index: number, value: number) {
    warn("");
    wait(true);
    try {
      if (file) {
        const f = file.features.find((f) => f.index === index);
        if (f) preview(await rebuild(file, f.action, value, index));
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
    select(v);
    set(null);
  }
  return (
    <main className="stellcad">
      <header>
        <button aria-label="Panel" onClick={() => toggle(!open)}>
          ☰
        </button>
        <strong>
          STELL<span>CAD</span>
        </strong>
        <small>Teknik önizleme</small>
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
        <label>
          {busy ? "Okunuyor…" : "Dosya aç ↗"}
          <input
            hidden
            disabled={busy || pending}
            type="file"
            accept=".stl,.3mf,.step,.stp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f || !canReplace(dirty)) return;
              wait(true);
              warn("");
              try {
                load(await openBody(f));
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
      <ProjectBar
        dirty={dirty}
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
          update(s);
          pick(false);
          change(s.material);
          if (s.steps) {
            setSteps(s.steps);
            go(s.steps.length - 1);
          }
        }}
      />
      {error && <section role="alert">{error}</section>}
      {file && (
        <ConvertStrip
          busy={busy}
          file={file}
          material={material}
          change={change}
        />
      )}
      {file?.result.editable && (
        <Operations
          key={file.result.format}
          body={file}
          apply={load}
          candidate={candidate}
          preview={preview}
          busy={busy}
          wait={wait}
          warn={warn}
        />
      )}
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
            select={() => pick(true)}
            history={
              file ? file.history : steps.slice(0, i + 1).map((s) => s.label)
            }
          />
        )}
        <div className="scene">
          <Viewport3D
            model={
              platePreview?.[i] ??
              (height === null ? model : { ...model, height })
            }
            selected={selected}
            geometry={(candidate ?? file)?.geometry}
            select={pick}
          />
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
          {selected && !file && !busy && !platePreview && (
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
                      {c}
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
            {file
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
      <footer>
        <button onClick={() => pick(true)}>Seç</button>
        {["Çiz", "Katı", "Yüzey", "Ölçü", "Sew/Kapat"].map((t) => (
          <button key={t} title="Çekirdek bağlantısı bekleniyor" disabled>
            {t}
          </button>
        ))}
        <b>
          Tolerans ±{min.toFixed(2)} – {max.toFixed(2)} mm
        </b>
        <button
          disabled={busy || pending || !!file || !i}
          onClick={() => {
            set(null);
            go(i - 1);
          }}
        >
          ↶ Undo
        </button>
        <button
          disabled={busy || pending || !!file || i === steps.length - 1}
          onClick={() => {
            set(null);
            go(i + 1);
          }}
        >
          ↷ Redo
        </button>
      </footer>
    </main>
  );
}
