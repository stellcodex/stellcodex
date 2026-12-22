"use client";
import { useRef, useState } from "react";
import Viewport3D, { type Model } from "./Viewport3D";
import FeatureSidebar from "./FeatureSidebar";
import ConvertStrip from "./ConvertStrip";
import { readPreview, type Preview } from "../core-engine/io/preview";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
import "./cad.css";
export default function StellCadApp() {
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
  const [file, load] = useState<Preview>(),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [material, change] = useState<Material>("Rijit");
  const model = steps[i],
    [min, max] = profiles[material];
  function commit(patch: Partial<Model>, label: string) {
    setSteps([...steps.slice(0, i + 1), { ...model, ...patch, label }]);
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
            onClick={() => {
              load(undefined);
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
            disabled={busy}
            type="file"
            accept=".stl,.3mf,.step,.stp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              wait(true);
              warn("");
              try {
                load(await readPreview(f));
                pick(false);
              } catch {
                warn("Dosya açılamadı · STL, 3MF veya STEP · en fazla 10 MB");
              } finally {
                wait(false);
              }
            }}
          />
        </label>
      </header>
      {error && <section role="alert">{error}</section>}
      {file && <ConvertStrip file={file} material={material} change={change} />}
      <article>
        {open && (
          <FeatureSidebar
            name={file?.name ?? "Plaka"}
            select={() => pick(true)}
            history={
              file
                ? ["Ağ önizlemesi"]
                : steps.slice(0, i + 1).map((s) => s.label)
            }
          />
        )}
        <div className="scene">
          <Viewport3D
            model={height === null ? model : { ...model, height }}
            selected={selected}
            geometry={file?.geometry}
            select={pick}
          />
          {selected && !file && (
            <nav>
              {height === null ? (
                <>
                  <button onClick={() => set(model.height)}>İt/Çek</button>
                  {["Fillet", "Chamfer"].map((c) => (
                    <button
                      key={c}
                      disabled={c === model.corner}
                      onClick={() => commit({ corner: c }, c + " · 5 mm")}
                    >
                      {c}
                    </button>
                  ))}
                  <button
                    disabled={model.hole}
                    onClick={() => commit({ hole: true }, "Delik · Ø14 mm")}
                  >
                    Delik
                  </button>
                  <button
                    disabled={model.height <= 2}
                    onClick={() =>
                      commit({ height: model.height - 2 }, "Kes · 2 mm")
                    }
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
                    onClick={() =>
                      commit(
                        { height },
                        "İt/Çek · " + height.toFixed(2) + " mm",
                      )
                    }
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
              ? "Ağ önizlemesi · Düzenleme kapalı"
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
          disabled={!!file || !i}
          onClick={() => {
            set(null);
            go(i - 1);
          }}
        >
          ↶ Undo
        </button>
        <button
          disabled={!!file || i === steps.length - 1}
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
