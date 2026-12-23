import { useState, useEffect, useEffectEvent } from "react";
import type { Feature } from "./history";
import { Mesh, Vector3 } from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { openBody, type DocumentBody } from "./engine";
import { plate, type Model } from "./Viewport3D";
import type { Material } from "../core-engine/validators/tolerance_engine";

const root = "/api/v1/stellcad/saves";
type Summary = { id: string; name: string; revision: number };
export type SolidView = {
  count: number;
  active: number | null;
  hidden: number[];
};
function viewKey(view?: SolidView | null) {
  return JSON.stringify([view?.active ?? null, view?.hidden ?? []]);
}
export type Saved = Summary & {
  view?: SolidView | null;
  features?: Feature[];
  filename: string;
  steps: Model[] | null;
  history: string[];
  material: Material;
  workflow: null | {
    method: string;
    state: string;
    gate: string;
    flags: string[];
    confidence: number;
    rule: string;
  };
};

async function request(path = "", init?: RequestInit) {
  const res = await fetch(root + path, { cache: "no-store", ...init });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw Error(
      res.status === 401
        ? "Oturum sona erdi"
        : typeof data?.detail === "string"
          ? data.detail
          : "Proje işlemi başarısız (" + res.status + ")",
    );
  }
  return res;
}
async function sample(steps: Model[]) {
  const g = plate(steps[steps.length - 1]);
  const data = new STLExporter().parse(new Mesh(g), { binary: true });
  g.dispose();
  return openBody(new File([data.buffer], "Plaka.stl"));
}

export function canReplace(dirty: boolean) {
  return !dirty || window.confirm("Kaydedilmeyen değişiklikler silinsin mi?");
}

// Compare actual dimensions, including values rounded in history labels.
// Older snapshots omit the default diameter and corner radius.
function plateKey(steps: Model[]) {
  return steps.map((s) => [
    s.label,
    s.action,
    s.size,
    s.height,
    s.hole,
    s.diameter ?? 14,
    s.corner,
    s.radius ?? 5,
  ]);
}
export function changed(
  current: Saved | undefined,
  body: DocumentBody | undefined,
  steps: Model[],
  material: Material,
  view?: SolidView,
) {
  if (viewKey(view) !== viewKey(current?.view)) return true;
  if (!current)
    return body ? body.generated || body.features.length > 0 : steps.length > 1;
  if (material !== current.material) return true;
  if (!body)
    return (
      JSON.stringify(plateKey(steps)) !==
      JSON.stringify(plateKey(current.steps ?? []))
    );
  const key = (features: Feature[]) =>
    features.map((f) => [
      f.index,
      f.action,
      f.size,
      f.target,
      f.x,
      f.y,
      f.profile,
      f.solid,
      f.occurrence,
    ]);
  return (
    JSON.stringify([body.history, key(body.features)]) !==
    JSON.stringify([current.history, key(current.features ?? [])])
  );
}

export default function ProjectBar({
  dirty,
  view,
  current,
  update,
  body,
  steps,
  material,
  restore,
  blocked,
  wait,
  warn,
}: {
  dirty: boolean;
  view?: SolidView;
  current?: Saved;
  update: (item?: Saved) => void;
  body?: DocumentBody;
  steps: Model[];
  material: Material;
  restore: (s: Saved, file?: DocumentBody) => void;
  blocked: boolean;
  wait: (b: boolean) => void;
  warn: (s: string) => void;
}) {
  const [name, rename] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [items, list] = useState<Summary[]>([]);
  const [auto, enable] = useState(true);
  const [failed, fail] = useState("");
  const [saving, savingNow] = useState(false);
  const [target, select] = useState("");
  useEffect(() => {
    let active = true;
    fetch(root, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 404) {
          if (active) setUnavailable(true);
          return [];
        }
        if (!r.ok) throw Error("Proje listesi alınamadı (" + r.status + ")");
        return r.json();
      })
      .then((rows) => {
        if (active)
          list((old) => [
            ...old,
            ...rows.filter((r: Summary) => !old.some((o) => o.id === r.id)),
          ]);
      })
      .catch((e) => {
        if (active) warn(e.message);
      });
    return () => {
      active = false;
    };
  }, [warn]);
  async function work(task: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await task();
    } catch (e) {
      if (task === save) fail(key);
      warn(e instanceof Error ? e.message : "Kayıt hatası");
    } finally {
      savingNow(false);
      wait(false);
    }
  }
  async function save() {
    savingNow(true);
    const doc = body ?? (await sample(steps));
    const g = doc.geometry;
    g.computeBoundingBox();
    const dimensions = g.boundingBox!.getSize(new Vector3()).toArray();
    const form = new FormData();
    form.set(
      "snapshot",
      JSON.stringify({
        name: current?.name || name.trim(),
        parent: current?.id,
        view,
        material,
        features: body?.features ?? [],
        history: body?.history ?? steps.map((s) => s.label),
        steps: body ? null : steps,
        dimensions,
        volume: doc.result.after,
      }),
    );
    if (body?.features.length)
      form.set(
        "source_file",
        new Blob([body.source.slice().buffer]),
        body.name,
      );
    form.set("upload", new Blob([doc.result.bytes.slice().buffer]), doc.name);
    const saved: Saved = await (
      await request("", { method: "POST", body: form })
    ).json();
    fail("");
    update(saved);
    list((rows) => [saved, ...rows]);
    select(saved.id);
    rename("");
  }
  async function open() {
    const s: Saved = await (await request("/" + target)).json();
    if (s.steps) {
      restore(s);
      return;
    }
    const bytes = await (
      await request("/" + target + "/content")
    ).arrayBuffer();
    const doc = await openBody(new File([bytes], s.filename));
    if (s.view) {
      const { count, active, hidden } = s.view;
      if (
        !doc.result.editable ||
        doc.result.format !== "step" ||
        doc.result.topology?.solidCount !== count ||
        count < 2 ||
        !Array.isArray(hidden) ||
        new Set(hidden).size !== hidden.length ||
        (active != null && hidden.includes(active)) ||
        [...hidden, ...(active == null ? [] : [active])].some(
          (i) => !Number.isInteger(i) || i < 0 || i >= count,
        )
      )
        throw Error("Kayıtlı görünüm STEP gövdeleriyle eşleşmiyor");
    }
    const source = s.features?.length
      ? new Uint8Array(
          await (await request("/" + target + "/source")).arrayBuffer(),
        )
      : doc.source;
    restore(s, {
      ...doc,
      history: s.history,
      features: s.features ?? [],
      source,
    });
  }
  const key = JSON.stringify([
    current?.id,
    view,
    material,
    body?.history,
    body?.features,
    body ? null : steps,
  ]);
  const autosave = useEffectEvent(() => {
    if (current && auto && !blocked && dirty && failed !== key) void work(save);
  });
  useEffect(() => {
    if (!current || !auto || !dirty || blocked || failed === key) return;
    const timer = setTimeout(() => autosave(), 2000);
    return () => clearTimeout(timer);
  }, [current, auto, dirty, blocked, failed, key]);
  useEffect(() => {
    if (!dirty && !saving) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, saving]);
  if (unavailable) {
    return (
      <section className="projects" role="status">
        Sunucuya kayıt kapalı. Sayfadan ayrılmadan önce modelinizi indirin.
      </section>
    );
  }
  const w = current?.workflow;
  return (
    <section className="projects">
      {items.length > 0 && (
        <>
          <select
            aria-label="Kayıtlı projeler"
            disabled={blocked}
            value={target}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Kayıtlı projeler</option>
            {items.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · v{r.revision} · {r.id.slice(-6)}
              </option>
            ))}
          </select>
          <button
            disabled={blocked || !target}
            onClick={() => {
              if (canReplace(dirty)) void work(open);
            }}
          >
            Kaydı aç
          </button>
        </>
      )}
      {current ? (
        <strong>
          {current.name} · v{current.revision}
          {saving
            ? " · Kaydediliyor…"
            : dirty
              ? failed === key
                ? " · Kayıt başarısız"
                : auto
                  ? " · Kayıt bekliyor"
                  : " · Kaydedilmedi"
              : " · Kaydedildi"}
        </strong>
      ) : (
        <input
          aria-label="Proje adı"
          placeholder="Proje adı"
          maxLength={120}
          value={name}
          disabled={blocked}
          onChange={(e) => rename(e.target.value)}
        />
      )}
      <button
        disabled={
          blocked ||
          (!current && !name.trim()) ||
          body?.result.editable === false
        }
        onClick={() => work(save)}
      >
        {current ? "Sürümü kaydet" : "Projeyi kaydet"}
      </button>
      {current && (
        <details className="cad-options">
          <summary>Seçenekler</summary>
          <div>
            {" "}
            <button
              aria-pressed={auto}
              disabled={blocked}
              onClick={() => {
                enable(!auto);
                fail("");
              }}
            >
              Otomatik kayıt {auto ? "açık" : "kapalı"}
            </button>
            <button
              disabled={blocked}
              onClick={() => {
                rename(current.name);
                update(undefined);
                select("");
              }}
            >
              Kopya oluştur
            </button>
          </div>
        </details>
      )}
      {current &&
        (w ? (
          <span role="status" title={w.rule + " · " + w.flags.join(", ")}>
            Kayıt v{current.revision} · STELL.AI {w.method} (%
            {Math.round(w.confidence * 100)}) · ORCHESTRA {w.state} ·{" "}
            {w.gate === "NEEDS_INPUT" ? "Geometri doğrulaması gerekli" : w.gate}
          </span>
        ) : (
          <button
            disabled={blocked}
            onClick={() =>
              work(async () =>
                update(
                  await (
                    await request("/" + current.id + "/sync", {
                      method: "POST",
                    })
                  ).json(),
                ),
              )
            }
          >
            Kayıt alındı · Eşitlemeyi yeniden dene
          </button>
        ))}
    </section>
  );
}
