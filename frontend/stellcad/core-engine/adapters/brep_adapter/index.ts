import type { Kernel } from "../../commands";
import type { Exchange } from "../../io";
export interface Adapter<T> extends Kernel<T>, Exchange<T, "step" | "iges"> {
  mesh: false;
  engine: "OCCT" | "FreeCAD";
}
import { OcctKernel, type ShapeHandle } from "occt-wasm";
import type { Command } from "../../commands";
import { positive, tool } from "../../commands/tools";

export class OCCT implements Adapter<ShapeHandle> {
  readonly mesh = false;
  readonly engine = "OCCT";
  private source?: ShapeHandle;
  constructor(readonly api: OcctKernel) {}
  async read(bytes: Uint8Array, format: "step" | "iges") {
    if (format !== "step") throw Error("STEP bekleniyor");
    return (this.source = this.api.importStep(bytes.slice().buffer));
  }
  async write(body: ShapeHandle, format: "step" | "iges") {
    if (format !== "step") throw Error("STEP bekleniyor");
    return new TextEncoder().encode(this.api.exportStep(body));
  }
  triangles(b: ShapeHandle) {
    const { positions, indices } = this.api.tessellate(b);
    return { positions: positions.slice(), indices: indices.slice() };
  }
  inspect(b: ShapeHandle) {
    const k = this.api;
    const valid = k.isValid(b);
    const faces = k.ancestorsIndexed(b, "edge", "face").offsets;
    const owners = k.ancestorsIndexed(b, "edge", "solid").offsets;
    let free = 0,
      nonManifold = 0;
    // A periodic seam can have one unique face in a valid closed OCCT solid.
    for (let i = 0; i < faces.length - 1; i++) {
      const count = faces[i + 1] - faces[i];
      const owned = owners[i + 1] > owners[i];
      if (!count || (count === 1 && !(owned && valid))) free++;
      if (count > 2) nonManifold++;
    }
    const solids = k.getSubShapes(b, "solid");
    const allSolid =
      solids.length > 0 &&
      solids.reduce((n, s) => n + k.subShapeCount(s, "face"), 0) ===
        k.subShapeCount(b, "face");
    return {
      freeEdges: free,
      manifold: !nonManifold,
      watertight: !free && !nonManifold,
      validSolid: allSolid && valid && k.getVolume(b) > 0,
    };
  }
  sew(b: ShapeHandle, mm: number) {
    return this.api.sewAndSolidify(this.api.getSubShapes(b, "face"), mm);
  }
  volume(b: ShapeHandle) {
    return this.api.getVolume(b);
  }
  async execute(c: Command) {
    const b = this.source,
      k = this.api;
    if (b === undefined) throw Error("STEP bekleniyor");
    if (c.operation === "Fillet" || c.operation === "Chamfer") {
      const d = positive(c.params.size);
      const edges = k.getSubShapes(b, "edge");
      return c.operation === "Fillet"
        ? k.fillet(b, edges, d)
        : k.chamfer(b, edges, d);
    }
    if (c.operation === "Extrude") {
      const face = k.getSubShapes(b, "face")[Number(c.params.face)];
      if (face === undefined) throw Error("Yüz bulunamadı");
      return k.extrude(face, 0, 0, positive(c.params.height));
    }
    const { xmin, ymin, zmin, xmax, ymax, zmax } = k.getBoundingBox(b);
    const t = tool(c, [xmin, ymin, zmin], [xmax, ymax, zmax]);
    const cutter = k.translate(k.makeCylinder(t.r, t.h), t.x, t.y, t.z);
    return t.mode === "cut"
      ? k.cut(b, cutter)
      : t.mode === "union"
        ? k.fuse(b, cutter)
        : k.intersect(b, cutter);
  }
}
