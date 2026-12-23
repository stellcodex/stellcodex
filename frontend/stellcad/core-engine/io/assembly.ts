import { Matrix4, Vector3 } from "three";
import type { Triangles } from "./triangles";

// Flatten geometry only. Apply units after local-to-world transforms.
export class Assembly {
  private p: number[] = [];
  private t: number[] = [];
  add({ positions, indices }: Triangles, m: Matrix4, unit: number) {
    const d = m.determinant();
    if (
      !Number.isFinite(d) ||
      !d ||
      indices.length % 3 ||
      positions.length % 3 ||
      !positions.length ||
      !indices.length ||
      this.p.length + this.t.length + positions.length + indices.length >
        3000000
    )
      throw Error("Geçersiz veya büyük montaj");
    const base = this.p.length / 3,
      v = new Vector3();
    for (let i = 0; i < positions.length; i += 3) {
      v.fromArray(positions, i).applyMatrix4(m).multiplyScalar(unit);
      if (!Number.isFinite(v.lengthSq())) throw Error("Geçersiz koordinat");
      this.p.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      if (Math.max(a, b, c) >= positions.length / 3)
        throw Error("Geçersiz üçgen");
      this.t.push(base + a, base + (d < 0 ? c : b), base + (d < 0 ? b : c));
    }
  }
  finish() {
    if (!this.t.length) throw Error("Boş montaj");
    return {
      positions: new Float32Array(this.p),
      indices: new Uint32Array(this.t),
    };
  }
}
type Row = Record<string, string>;
type Ref = { "@objectid": string; "@transform"?: string };
type Part = {
  "@id": string;
  mesh?: { vertices: { vertex: Row[] }; triangles: { triangle: Row[] } };
  components?: { component: Ref | Ref[] };
};
const list = <T>(v: T | T[]) => (Array.isArray(v) ? v : [v]);
export function flatten3mf(
  resources: Part | Part[],
  items: Ref | Ref[],
  unit: number,
) {
  const assembly = new Assembly(),
    map = new Map<string, Part>(),
    cache = new Map<string, Triangles>();
  for (const part of list(resources)) {
    const id = part["@id"];
    if (!id || map.has(id)) throw Error("3MF nesne kimliği geçersiz");
    map.set(id, part);
  }
  let nodes = 0;
  function add(ref: Ref, m: Matrix4, depth: number) {
    const id = ref["@objectid"],
      part = map.get(id);
    if (!part || depth > 32 || ++nodes > 4096)
      throw Error("Geçersiz 3MF bileşeni");
    if (ref["@transform"]) {
      const a = ref["@transform"].trim().split(/\s+/).map(Number);
      if (a.length !== 12 || !a.every(Number.isFinite))
        throw Error("3MF dönüşümü geçersiz");
      m = m
        .clone()
        .multiply(
          new Matrix4().set(
            a[0],
            a[3],
            a[6],
            a[9],
            a[1],
            a[4],
            a[7],
            a[10],
            a[2],
            a[5],
            a[8],
            a[11],
            0,
            0,
            0,
            1,
          ),
        );
    }
    if (part.components) {
      if (part.mesh) throw Error("Belirsiz 3MF nesnesi");
      for (const child of list(part.components.component))
        add(child, m, depth + 1);
      return;
    }
    if (!part.mesh) throw Error("Eksik ağ");
    let t = cache.get(id);
    if (!t) {
      const positions = new Float32Array(
        list(part.mesh.vertices.vertex).flatMap((v) =>
          ["x", "y", "z"].map((k) => Number(v["@" + k])),
        ),
      );
      const indices = new Uint32Array(
        list(part.mesh.triangles.triangle).flatMap((v) =>
          ["v1", "v2", "v3"].map((k) => {
            const n = Number(v["@" + k]);
            if (!Number.isSafeInteger(n) || n < 0 || n >= positions.length / 3)
              throw Error("3MF indisi geçersiz");
            return n;
          }),
        ),
      );
      t = { positions, indices };
      cache.set(id, t);
    }
    assembly.add(t, m, unit);
  }
  for (const ref of list(items)) add(ref, new Matrix4(), 0);
  return assembly.finish();
}
