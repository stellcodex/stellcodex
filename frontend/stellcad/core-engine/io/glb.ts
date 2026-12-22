import { Matrix4, Quaternion, Vector3 } from "three";
import { Assembly } from "./assembly";
import type { Triangles } from "./triangles";
type Node = {
  matrix?: number[];
  rotation?: number[];
  scale?: number[];
  translation?: number[];
  mesh?: number;
  children?: number[];
};
type Primitive = {
  mode?: number;
  attributes: { POSITION: number };
  indices?: number;
  targets?: unknown;
};
type Accessor = {
  bufferView: number;
  count: number;
  byteOffset?: number;
  type: string;
  componentType: number;
  sparse?: unknown;
};
type Scene = {
  asset: { version: string };
  extensionsRequired?: string[];
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }[];
  accessors: Accessor[];
  nodes: Node[];
  skins?: unknown[];
  animations?: unknown[];
  scenes: { nodes: number[] }[];
  scene?: number;
  meshes: { primitives: Primitive[] }[];
};
export function decodeGLB(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u = (i: number) => view.getUint32(i, true);
  const end = 20 + u(12);
  if (
    u(0) !== 0x46546c67 ||
    u(4) !== 2 ||
    u(8) !== bytes.length ||
    u(16) !== 0x4e4f534a ||
    end > 2 * 1024 * 1024 ||
    u(end + 4) !== 0x004e4942 ||
    end + 8 + u(end) !== bytes.length
  )
    throw Error("GLB 2.0 bekleniyor");
  const doc: Scene = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, end)),
  );
  if (
    doc.asset.version !== "2.0" ||
    doc.buffers.length !== 1 ||
    doc.buffers[0].uri ||
    doc.buffers[0].byteLength > u(end) ||
    doc.extensionsRequired?.length ||
    doc.animations?.length ||
    doc.skins?.length
  )
    throw Error("Yalnız statik, gömülü GLB");
  let remaining = 3000000;
  function read(id: number, xyz: boolean) {
    const a = doc.accessors[id],
      b = doc.bufferViews[a.bufferView],
      start = b.byteOffset ?? 0,
      off = a.byteOffset ?? 0;
    const width = xyz ? 3 : 1,
      n = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4,
      stride = b.byteStride ?? width * n;
    if (
      b.buffer !== 0 ||
      a.sparse ||
      a.type !== (xyz ? "VEC3" : "SCALAR") ||
      !(xyz ? [5126] : [5121, 5123, 5125]).includes(a.componentType) ||
      ![a.count, start, off, b.byteLength, stride].every(
        (v) => Number.isSafeInteger(v) && v >= 0,
      ) ||
      stride < width * n ||
      off + (a.count - 1) * stride + width * n > b.byteLength ||
      start + b.byteLength > doc.buffers[0].byteLength ||
      (remaining -= a.count * width) < 0
    )
      throw Error("GLB veri aralığı geçersiz");
    const values = new (xyz ? Float32Array : Uint32Array)(a.count * width);
    for (let i = 0; i < values.length; i++) {
      const pos =
        end +
        8 +
        start +
        off +
        Math.floor(i / width) * stride +
        (i % width) * n;
      values[i] = xyz
        ? view.getFloat32(pos, true)
        : n === 1
          ? view.getUint8(pos)
          : n === 2
            ? view.getUint16(pos, true)
            : u(pos);
    }
    return values;
  }
  const result = new Assembly();
  let nodes = 0;
  function visit(i: number, parent: Matrix4, depth: number) {
    if (++nodes > 4096 || depth > 32) throw Error("GLB sahne sınırı");
    const obj = doc.nodes[i];
    const local = obj.matrix
      ? new Matrix4().fromArray(obj.matrix)
      : new Matrix4().compose(
          new Vector3().fromArray(obj.translation ?? [0, 0, 0]),
          new Quaternion().fromArray(obj.rotation ?? [0, 0, 0, 1]),
          new Vector3().fromArray(obj.scale ?? [1, 1, 1]),
        );
    const world = parent.clone().multiply(local);
    if (obj.mesh != null)
      for (const p of doc.meshes[obj.mesh].primitives) {
        if ((p.mode ?? 4) !== 4 || p.targets)
          throw Error("GLB üçgen ağı gerekli");
        const positions = read(p.attributes.POSITION, true) as Float32Array;
        const indices =
          p.indices == null
            ? Uint32Array.from({ length: positions.length / 3 }, (_, j) => j)
            : (read(p.indices, false) as Uint32Array);
        result.add({ positions, indices }, world, 1000);
      }
    for (const j of obj.children ?? []) visit(j, world, depth + 1);
  }
  for (const i of doc.scenes[doc.scene ?? 0].nodes) visit(i, new Matrix4(), 0);
  return result.finish();
}
export function encodeGLB(t: Triangles) {
  const p = t.positions.map((x) => x / 1000),
    i = t.indices;
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x);
  p.forEach((x, j) => {
    const a = j % 3;
    min[a] = Math.min(x, min[a]);
    max[a] = Math.max(x, max[a]);
  });
  const size = p.byteLength + i.byteLength;
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      buffers: [{ byteLength: size }],
      bufferViews: [
        { buffer: 0, byteLength: p.byteLength },
        { buffer: 0, byteOffset: p.byteLength, byteLength: i.byteLength },
      ],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: p.length / 3,
          type: "VEC3",
          min,
          max,
        },
        { bufferView: 1, componentType: 5125, count: i.length, type: "SCALAR" },
      ],
    }),
  );
  const length = Math.ceil(json.length / 4) * 4,
    out = new Uint8Array(28 + length + size);
  new Uint32Array(out.buffer, 0, 5).set([
    0x46546c67,
    2,
    out.length,
    length,
    0x4e4f534a,
  ]);
  out.fill(32, 20, 20 + length);
  out.set(json, 20);
  new Uint32Array(out.buffer, 20 + length, 2).set([size, 0x004e4942]);
  out.set(new Uint8Array(p.buffer), 28 + length);
  out.set(
    new Uint8Array(i.buffer, i.byteOffset, i.byteLength),
    28 + length + p.byteLength,
  );
  return out;
}
