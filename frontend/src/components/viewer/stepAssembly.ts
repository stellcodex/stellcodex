import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
} from "three";
import type { ViewerNodeRecord } from "@/lib/contracts/ui";

interface Part {
  positions: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array;
  label: string;
  group: string;
  path?: { id: string; name: string }[];
  color?: number[];
}

export function buildAssembly(parts: Part[]): {
  scene: Group;
  nodes: ViewerNodeRecord[];
  paths?: NonNullable<Part["path"]>[];
  labels?: string[];
} {
  const scene = new Group();
  const palette = ["#adbdce", "#91a6bc", "#bdc9d5", "#9aafc0"];
  const nodes = parts.map((part, i): ViewerNodeRecord => {
    const id = "component_" + i;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(part.positions, 3));
    geometry.setIndex(new BufferAttribute(part.indices, 1));
    if (part.normals?.length === part.positions.length)
      geometry.setAttribute("normal", new BufferAttribute(part.normals, 3));
    else geometry.computeVertexNormals();
    const color = new Color(palette[i % palette.length]);
    if (part.color?.length === 3)
      color.fromArray(part.color).lerp(new Color("#b0c4d5"), 0.18);
    const mesh = new Mesh(
      geometry,
      new MeshStandardMaterial({
        color,
        side: DoubleSide,
        roughness: 0.58,
        metalness: 0.12,
      }),
    );
    mesh.name = id;
    scene.add(mesh);
    return {
      id,
      occurrenceId: id,
      partId: id,
      kind: "part",
      label: [part.group, part.label].filter(Boolean).join(" / "),
      gltfNodes: [id],
      partCount: 1,
      children: [],
    };
  });
  return { scene, nodes, paths: parts.map(p => p.path ?? []), labels: parts.map(p => p.label) };
}

export function loadAssembly(
  fileId: string,
  signal: AbortSignal,
  done: (parts: Part[] | null) => void,
  localUrl?: string,
) {
  const worker = new Worker("/assembly-worker.js");
  const stop = () => {
    worker.terminate();
    clearTimeout(timer);
  };
  const finish = (parts: Part[] | null) => {
    stop();
    if (!signal.aborted) done(parts);
  };
  const timer = window.setTimeout(() => finish(null), 360000);
  signal.addEventListener("abort", stop, { once: true });
  worker.onerror = () => finish(null);
  worker.onmessage = (event) => finish(event.data?.parts ?? null);
  void fetch(
    localUrl || "/api/v1/files/" + encodeURIComponent(fileId) + "/content",
    {
      signal,
      priority: "low",
      cache: "no-store",
    },
  )
    .then((r) => {
      if (!r.ok) throw Error();
      return r.arrayBuffer();
    })
    .then((bytes) => {
      if (!signal.aborted) worker.postMessage(bytes, [bytes]);
    })
    .catch(() => finish(null));
}
