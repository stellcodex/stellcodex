import type { Kernel } from "../../commands";
import type { Exchange } from "../../io";
export interface Adapter<T> extends Kernel<T>, Exchange<T, "step" | "iges"> {
  mesh: false;
  engine: "OCCT" | "FreeCAD";
}
import { OcctKernel, type ShapeHandle } from "occt-wasm";
import type { Command } from "../../commands";
import { positive, tool } from "../../commands/tools";

import { readAssembly } from "../../io/stepTree";
export class OCCT implements Adapter<ShapeHandle> {
  readonly mesh = false;
  readonly engine = "OCCT";
  private source?: ShapeHandle;
  private assembly?: Awaited<ReturnType<typeof readAssembly>>;
  private warning = false;
  private modified?: { index: number; shape: ShapeHandle };
  constructor(readonly api: OcctKernel) {}
  async read(bytes: Uint8Array, format: "step" | "iges") {
    if (format !== "step") throw Error("STEP bekleniyor");
    const root = this.api.importStep(bytes.slice().buffer);
    this.modified = undefined;
    this.assembly = undefined;
    this.warning = false;
    try {
      this.assembly = await readAssembly(this.api, bytes, root);
    } catch {
      this.warning = true;
    }
    return (this.source = root);
  }
  async write(body: ShapeHandle, format: "step" | "iges") {
    if (format !== "step") throw Error("STEP bekleniyor");
    if (this.modified && this.assembly)
      return this.assembly.write(this.modified.index, this.modified.shape);
    return new TextEncoder().encode(this.api.exportStep(body));
  }
  private targets(b: ShapeHandle, kind: "face" | "edge") {
    const k = this.api;
    const shapes = k.getSubShapes(b, kind);
    if (shapes.length > 10000) throw Error("Topoloji sınırı");
    return shapes.map((shape) => {
      const box = k.getBoundingBox(shape);
      const type = kind === "face" ? k.surfaceType(shape) : k.curveType(shape);
      const measure =
        kind === "face" ? k.getSurfaceArea(shape) : k.getLength(shape);
      const key = [kind, type, ...Object.values(box), measure].join("/");
      return { shape, key };
    });
  }
  private resolve(b: ShapeHandle, kind: "face" | "edge", key: unknown) {
    const matches = this.targets(b, kind).filter((x) => x.key === key);
    if (matches.length !== 1) throw Error("Seçim değişmiş veya belirsiz");
    return matches[0].shape;
  }
  triangles(b: ShapeHandle) {
    const solids = this.api.getSubShapes(b, "solid");
    const owner = (kind: "face" | "edge" | "vertex") => {
      const { offsets, values } = this.api.ancestorsIndexed(b, kind, "solid");
      return (i: number) =>
        offsets[i + 1] - offsets[i] === 1 ? values[offsets[i]] : undefined;
    };
    const faceOwner = owner("face"),
      edgeOwner = owner("edge"),
      vertexOwner = owner("vertex");
    const faces = this.targets(b, "face");
    const edges = this.targets(b, "edge");
    const mesh = this.api.meshShape(b);
    if (mesh.positions.byteLength + mesh.indices.byteLength > 24 * 1024 * 1024)
      throw Error("Görüntü ağı sınırı");
    const positions = mesh.positions.slice(),
      indices = mesh.indices.slice();
    const groups = mesh.faceGroups!;
    const surfaces = Array.from(mesh.faceGroupsIndexed!, (index, i) => ({
      start: groups[3 * i],
      count: groups[3 * i + 1],
      key: faces[index].key,
      solid: faceOwner(index),
    }));
    const wire = this.api.wireframe(b);
    if (wire.points.byteLength > 8 * 1024 * 1024) throw Error("Kenar sınırı");
    const curves = Array.from(wire.edgeGroupsIndexed, (index, i) => ({
      start: wire.edgeGroups[3 * i],
      count: wire.edgeGroups[3 * i + 1],
      key: edges[index].key,
      solid: edgeOwner(index),
    }));
    const vertices = this.api.getSubShapes(b, "vertex");
    if (vertices.length > 20000) throw Error("Köşe sınırı");
    const corners = vertices.map((v, i) => ({
      ...this.api.vertexPosition(v),
      solid: vertexOwner(i),
    }));
    return {
      positions,
      indices,
      topology: {
        assembly: this.assembly?.data,
        assemblyWarning: this.warning,
        solidCount: solids.length,
        solids: solids.map((s) => [
          this.api.getVolume(s),
          ...Object.values(this.api.getBoundingBox(s)),
        ]),
        surfaces,
        curves,
        corners,
        points: wire.points.slice(),
      },
    };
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
    const id = c.params.occurrence;
    const index =
      typeof id === "string"
        ? (this.assembly?.data.ids.indexOf(id) ?? -1)
        : c.params.solid;
    if (index === undefined) return this.apply(b, c);
    const parts = k.getSubShapes(b, "solid");
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= parts.length ||
      parts.length < 2
    )
      throw Error("Gövde bulunamadı");
    const changed = this.apply(parts[index], c);
    const check = this.inspect(changed);
    if (
      !check.validSolid ||
      !check.watertight ||
      !check.manifold ||
      k.subShapeCount(changed, "solid") !== 1
    )
      throw Error("Tek kapalı katı gerekli");
    if (this.warning) throw Error("Montaj eşleşmedi");
    this.modified = { index, shape: changed };
    parts[index] = changed;
    return k.makeCompound(parts);
  }
  private apply(b: ShapeHandle, c: Command) {
    const k = this.api;
    if (c.operation === "Shell") {
      return k.shell(
        b,
        [this.resolve(b, "face", c.params.target)],
        positive(c.params.size),
        0.001,
      );
    }
    if (c.operation === "Fillet" || c.operation === "Chamfer") {
      const d = positive(c.params.size);
      const edges = c.params.target
        ? [this.resolve(b, "edge", c.params.target)]
        : k.getSubShapes(b, "edge");
      return c.operation === "Fillet"
        ? k.fillet(b, edges, d)
        : k.chamfer(b, edges, d);
    }
    if (c.operation === "Push" || c.operation === "Pull") {
      const face = this.resolve(b, "face", c.params.target);
      if (k.surfaceType(face) !== "plane") throw Error("Düz yüz gerekli");
      return k.stretchFace(
        b,
        face,
        positive(c.params.size) * (c.operation === "Push" ? -1 : 1),
      );
    }
    if (c.operation === "Extrude" && c.params.target) {
      const face = this.resolve(b, "face", c.params.target);
      if (k.surfaceType(face) !== "plane") throw Error("Düz yüz gerekli");
      const n = k.surfaceNormal(face, 0, 0),
        d = positive(c.params.size);
      return k.fuse(b, k.extrude(face, n.x * d, n.y * d, n.z * d));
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
