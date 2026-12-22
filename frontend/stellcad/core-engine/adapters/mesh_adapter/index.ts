import type { Kernel } from "../../commands";
import type { Exchange } from "../../io";
export interface Adapter<T>
  extends Kernel<T>, Exchange<T, "stl" | "3mf" | "glb"> {
  mesh: true;
  engine: "Manifold" | "trimesh";
}
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import type { Command } from "../../commands";
import { tool } from "../../commands/tools";
import { decode, encode } from "../../io/triangles";
export class ManifoldAdapter implements Adapter<Manifold> {
  readonly mesh = true;
  readonly engine = "Manifold";
  private source?: Manifold;
  constructor(readonly api: ManifoldToplevel) {}
  async read(bytes: Uint8Array, format: "stl" | "3mf" | "glb") {
    if (format === "glb") throw Error("STL veya 3MF bekleniyor");
    const t = decode(bytes, format);
    // Weld only identical coordinates. No tolerance-based repair on import.
    const vertices: number[] = [],
      map = new Map<string, number>();
    const triVerts = t.indices.map((i) => {
      const xyz = t.positions.subarray(i * 3, i * 3 + 3);
      const key = xyz.join(",");
      if (!map.has(key)) {
        map.set(key, vertices.length / 3);
        vertices.push(...xyz);
      }
      return map.get(key)!;
    });
    const m = new this.api.Mesh({
      numProp: 3,
      vertProperties: new Float32Array(vertices),
      triVerts,
    });
    const b = new this.api.Manifold(m);
    if (!this.inspect(b).validSolid) throw Error("Kapalı yönlü ağ gerekli");
    return (this.source = b);
  }
  triangles(b: Manifold) {
    const m = b.getMesh();
    if (m.numProp !== 3) throw Error("XYZ ağı bekleniyor");
    return { positions: m.vertProperties.slice(), indices: m.triVerts.slice() };
  }
  async write(b: Manifold, format: "stl" | "3mf" | "glb") {
    if (format === "glb") throw Error("STL veya 3MF bekleniyor");
    return encode(this.triangles(b), format);
  }
  inspect(b: Manifold) {
    const valid = b.status() === "NoError" && !b.isEmpty() && b.volume() > 0;
    return {
      freeEdges: 0,
      manifold: valid,
      watertight: valid,
      validSolid: valid,
    };
  }
  sew(b: Manifold) {
    return b;
  }
  volume(b: Manifold) {
    return b.volume();
  }
  async execute(c: Command) {
    const b = this.source;
    if (!b) throw Error("Ağ gerekli");
    const { min, max } = b.boundingBox(),
      t = tool(c, min, max);
    const cylinder = this.api.Manifold.cylinder(t.h, t.r, t.r, 128);
    const cutter = cylinder.translate(t.x, t.y, t.z);
    try {
      return t.mode === "cut"
        ? b.subtract(cutter)
        : t.mode === "union"
          ? b.add(cutter)
          : b.intersect(cutter);
    } finally {
      cutter.delete();
      cylinder.delete();
    }
  }
}
