import { useState } from "react";
import type { Sketch, XY } from "../core-engine/commands/sketch";
import { calculate, display, type DocumentBody } from "./engine";

const initial: Sketch = {
  plane: "XY",
  tool: "Rectangle",
  method: "Extrude",
  width: 20,
  height: 16,
  points: [],
  extra: 50,
};
export default function SketchPanel({
  finish,
  surface,
  busy,
  wait,
}: {
  finish: (doc?: DocumentBody) => void;
  surface: boolean;
  busy: boolean;
  wait: (v: boolean) => void;
}) {
  const [draft, set] = useState<Sketch>({
    ...initial,
    method: surface ? "Surface" : "Extrude",
  });
  const [size, depth] = useState(10),
    [constraint, lock] = useState("Serbest"),
    [error, warn] = useState("");
  const { plane, method, width: w, height: h, tool, points } = draft;
  const poly = tool === "Polyline",
    rect = tool === "Rectangle";
  const range = Math.max(50, w, h, ...points.flat()) * 1.15;
  const grid = range / 10;
  const update = (patch: Partial<Sketch>) => set({ ...draft, ...patch });
  function number(label: string, value: number, change: (v: number) => void) {
    return (
      <label>
        {label}
        <input
          type="number"
          step="any"
          value={value || ""}
          onChange={(e) => change(Number(e.target.value))}
        />
      </label>
    );
  }
  async function make() {
    wait(true);
    warn("");
    try {
      const profile = JSON.stringify(draft);
      const result = await calculate({
        bytes: new Uint8Array(),
        format: "step",
        command: {
          id: crypto.randomUUID(),
          bodyId: "sketch",
          operation: "Sketch",
          params: { profile, size },
        },
      });
      const history = [
        plane + " · " + tool,
        method + (method === "Surface" ? "" : " · " + size + " mm"),
      ];
      const body = display("Profil.step", result, history, true);
      if (method !== "Surface")
        body.features.push({ action: "Sketch", profile, size, index: 1 });
      finish(body);
    } catch {
      warn(
        "Profil oluşturulamadı. Ölçüleri ve çakışan çizgileri kontrol edin.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="cad-sketch" role="dialog" aria-label="Yeni çizim">
      <fieldset disabled={busy}>
        <strong>Yeni profil · mm</strong>
        <label>
          Düzlem
          <select
            value={plane}
            onChange={(e) =>
              update({ plane: e.target.value as Sketch["plane"] })
            }
          >
            {["XY", "XZ", "YZ"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Çizim
          <select
            value={tool}
            onChange={(e) => update({ tool: e.target.value as Sketch["tool"] })}
          >
            <option value="Rectangle">Dikdörtgen</option>
            <option value="Circle">Daire</option>
            <option value="Arc">Yarım yay ve kiriş</option>
            <option value="Polyline">Çizgi zinciri</option>
          </select>
        </label>
        {poly ? (
          <>
            <label>
              Kısıt
              <select value={constraint} onChange={(e) => lock(e.target.value)}>
                {["Serbest", "Yatay", "Dikey"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <small>
              Noktaları tıklayın. Son nokta ilkine bağlanır. 1 mm ızgara adımı.
            </small>
            <button onClick={() => update({ points: points.slice(0, -1) })}>
              Son noktayı sil
            </button>
            {points.map(([x, y], i) => (
              <small key={i}>
                {i + 1} · {x}, {y} mm
              </small>
            ))}
          </>
        ) : (
          <>
            {number(rect ? "Genişlik" : "Çap", w, (width) => update({ width }))}
            {rect && number("Yükseklik", h, (height) => update({ height }))}
          </>
        )}
        <label>
          Yöntem
          <select
            value={method}
            onChange={(e) =>
              update({
                method: e.target.value as Sketch["method"],
                extra: e.target.value === "Loft" ? 50 : 5,
              })
            }
          >
            {["Extrude", "Revolve", "Loft", "Sweep", "Surface"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {method !== "Surface" &&
          number(
            method === "Revolve" ? "Eksen uzaklığı" : "Derinlik",
            size,
            depth,
          )}
        {method === "Revolve" && (
          <small>Yerel Y eksenine paralel, solda 360° dönüş</small>
        )}
        {method === "Loft" &&
          number("Üst profil %", draft.extra, (extra) => update({ extra }))}
        {method === "Sweep" &&
          number("Yolun X farkı", draft.extra, (extra) => update({ extra }))}
        {error && <small role="alert">{error}</small>}
        <button
          disabled={
            size <= 0 || w <= 0 || h <= 0 || (poly && points.length < 3)
          }
          onClick={make}
        >
          3D önizle
        </button>
        <button onClick={() => finish()}>Vazgeç</button>
      </fieldset>
      <svg
        viewBox={[-grid, -grid, range + grid * 2, range + grid * 2].join(" ")}
        onClick={(e) => {
          if (!poly || busy || points.length >= 128) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            e.currentTarget.getScreenCTM()!.inverse(),
          );
          const xy: XY = [Math.round(p.x), Math.round(range - p.y)];
          if (xy.some((v) => v < 0 || v > range)) return;
          const last = points.at(-1);
          if (last && constraint === "Yatay") xy[1] = last[1];
          if (last && constraint === "Dikey") xy[0] = last[0];
          if (!points.some(([x, y]) => x === xy[0] && y === xy[1]))
            update({ points: [...points, xy] });
        }}
      >
        <defs>
          <pattern
            id="sk-grid"
            patternUnits="userSpaceOnUse"
            width={grid}
            height={grid}
          >
            <path
              d={"M0 " + grid + "V0H" + grid}
              stroke="#cbd5e1"
              fill="none"
              strokeWidth={grid / 40}
            />
          </pattern>
        </defs>
        <g transform={"translate(0 " + range + ") scale(1 -1)"}>
          <rect width={range} height={range} fill="url(#sk-grid)" />
          <path
            d={"M0 " + range + "V0H" + range}
            stroke="#ea771b"
            strokeWidth={grid / 26}
            fill="none"
          />
          <g strokeWidth={grid / 24} stroke="#2068bb" fill="#dbeafe">
            {rect ? (
              <rect width={Math.max(0, w)} height={Math.max(0, h)} />
            ) : poly ? (
              <polygon points={points.join(" ")} />
            ) : tool === "Circle" ? (
              <circle cx={w / 2} cy={w / 2} r={Math.max(0, w / 2)} />
            ) : (
              w > 0 && (
                <path
                  d={"M0 0 H" + w + " A" + w / 2 + " " + w / 2 + " 0 0 1 0 0Z"}
                />
              )
            )}
            {poly &&
              points.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={grid / 14} />
              ))}
          </g>
        </g>
      </svg>
    </div>
  );
}
