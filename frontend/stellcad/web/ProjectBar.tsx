import { useState, useEffect } from "react";
import { Mesh, Vector3 } from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { openBody, type DocumentBody } from "./engine";
import { plate, type Model } from "./Viewport3D";
import type { Material } from "../core-engine/validators/tolerance_engine";

const root = "/api/v1/stellcad/saves";
type Summary = { id: string; name: string; revision: number };
export type Saved = Summary & {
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

export default function ProjectBar({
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
  const [items, list] = useState<Summary[]>([]);
  const [target, select] = useState("");
  useEffect(() => {
    let active = true;
    request()
      .then((r) => r.json())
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
      warn(e instanceof Error ? e.message : "Kayıt hatası");
    } finally {
      wait(false);
    }
  }
  async function save() {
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
        material,
        history: body?.history ?? steps.map((s) => s.label),
        steps: body ? null : steps,
        dimensions,
        volume: doc.result.after,
      }),
    );
    form.set("upload", new Blob([doc.result.bytes.slice().buffer]), doc.name);
    const saved: Saved = await (
      await request("", { method: "POST", body: form })
    ).json();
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
    restore(s, { ...doc, history: s.history });
  }
  const dirty =
    current &&
    (material !== current.material ||
      JSON.stringify(body?.history ?? steps.map((s) => s.label)) !==
        JSON.stringify(current.history));
  const w = current?.workflow;
  return (
    <section className="projects">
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
      <button disabled={blocked || !target} onClick={() => work(open)}>
        Kaydı aç
      </button>
      {current ? (
        <strong>
          {current.name} · v{current.revision}
          {dirty ? " · Kaydedilmedi" : ""}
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
