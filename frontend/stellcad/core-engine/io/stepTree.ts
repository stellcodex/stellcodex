import type { OcctKernel, ShapeHandle, LabelTag } from "occt-wasm";
import { Matrix4, Vector3, Quaternion } from "three";

export type Occurrence = {
  name: string;
  instance: string;
  children: Occurrence[];
  index?: number;
  id?: string;
};
type Branch = Occurrence & {
  local: number[];
  world: Matrix4;
  children: Branch[];
  part?: ShapeHandle;
};
export type AssemblyTree = { root: Occurrence; ids: string[] };
const marker = /__STC_([0-9a-f]{32})$/;
const matrix = (a: number[]) =>
  new Matrix4().fromArray([...a, 0, 0, 0, 1]).transpose();
const close = (x: number, y: number) =>
  Math.abs(x - y) <= Math.max(1e-5, Math.abs(x) * 1e-7);
async function identity(path: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(path),
  );
  return Array.from(new Uint8Array(digest, 0, 16), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
function describe(n: Branch): Occurrence {
  const { name, instance, id, index } = n;
  return { name, instance, id, index, children: n.children.map(describe) };
}
export async function readAssembly(
  k: OcctKernel,
  bytes: Uint8Array,
  body: ShapeHandle,
) {
  const parts = k.getSubShapes(body, "solid");
  if (parts.length < 2) return;
  const doc = k.importXCAFFromSTEP(new TextDecoder().decode(bytes));
  try {
    const roots = doc.getRoots();
    if (roots.length !== 1) throw Error("Birden fazla montaj kökü");
    if (!doc.getLabelInfo(roots[0]).isAssembly) return;
    // Match the XCAF occurrence to the independently imported B-Rep without relying on traversal order.
    const signatures = parts
      .map((p, i) => ({
        i,
        center: k.getCenterOfMass(p),
        volume: k.getVolume(p),
      }))
      .sort((a, b) => a.center.x - b.center.x);
    const ids = Array<string>(parts.length).fill("");
    const seen = new Set<string>();
    let total = 0;
    async function visit(
      tag: LabelTag,
      parent: Matrix4,
      path: string,
      depth: number,
    ): Promise<Branch> {
      if (++total > 10000 || depth > 48) throw Error("Montaj sınırı");
      const ref = doc.getReferredLabel(tag) ?? tag,
        info = doc.getLabelInfo(ref);
      const raw = depth ? doc.getLabelInfo(tag).name : "";
      const instance = raw.replace(marker, ""),
        name = info.name;
      if (name.length + instance.length > 1024) throw Error("Ürün adı sınırı");
      const local = doc.getLocation(tag),
        world = parent.clone().multiply(matrix(local));
      const branch: Branch = { name, instance, local, world, children: [] };
      const route = path + JSON.stringify([name, instance]);
      if (info.isAssembly) {
        for (const child of doc.getChildren(ref))
          branch.children.push(await visit(child, world, route, depth + 1));
        if (!branch.children.length) throw Error("Boş alt montaj");
      } else {
        const shape = info.shapeHandle;
        if (shape === null || k.subShapeCount(shape, "solid") !== 1)
          throw Error("Tek katılı bileşen gerekli");
        const pos = new Vector3()
          .copy(k.getCenterOfMass(shape))
          .applyMatrix4(world);
        const volume = k.getVolume(shape);
        let low = 0,
          high = signatures.length;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (signatures[mid].center.x < pos.x - 1e-4) low = mid + 1;
          else high = mid;
        }
        const matches: number[] = [];
        for (
          let j = low;
          j < signatures.length && signatures[j].center.x <= pos.x + 1e-4;
          j++
        ) {
          const { center, volume: v, i } = signatures[j];
          if (close(v, volume) && pos.distanceTo(center) < 1e-4)
            matches.push(i);
        }
        if (matches.length !== 1 || ids[matches[0]])
          throw Error("Belirsiz bileşen");
        const index = matches[0];
        const id =
          raw.match(marker)?.[1] ??
          (await identity(
            route +
              JSON.stringify(pos.toArray().map((v) => Math.round(v * 1e5))),
          ));
        if (seen.has(id)) throw Error("Tekrarlı bileşen kimliği");
        seen.add(id);
        ids[index] = id;
        Object.assign(branch, { id, index, part: shape });
      }
      return branch;
    }
    const tree = await visit(roots[0], new Matrix4(), "", 0);
    if (ids.includes("")) throw Error("Eksik bileşen");
    const data: AssemblyTree = { root: describe(tree), ids };
    return {
      data,
      write: (index: number, changed: ShapeHandle) => {
        const out = k.createXCAFDocument();
        try {
          const prototypes = new Map<ShapeHandle, LabelTag>();
          function emit(n: Branch): LabelTag {
            if (n.part !== undefined) {
              let shape = n.part;
              if (n.index === index) {
                // Bring the edited world solid back into its component frame before restoring placements.
                const inverse = n.world.clone().invert();
                const q = new Quaternion()
                  .setFromRotationMatrix(inverse)
                  .normalize();
                const axis = new Vector3(q.x, q.y, q.z);
                shape = k.getSubShapes(changed, "solid")[0];
                if (axis.length() > 1e-12)
                  shape = k.rotate(
                    shape,
                    {
                      point: { x: 0, y: 0, z: 0 },
                      direction: axis.normalize(),
                    },
                    2 * Math.acos(Math.min(1, q.w)),
                  );
                const t = new Vector3().setFromMatrixPosition(inverse);
                shape = k.translate(shape, t.x, t.y, t.z);
              } else if (prototypes.has(shape)) return prototypes.get(shape)!;
              const tag = out.addShape(shape, { name: n.name });
              prototypes.set(shape, tag);
              return tag;
            }
            const group = out.addShape(k.makeCompound([]), { name: n.name });
            for (const child of n.children)
              out.addReference(group, emit(child), {
                matrix: child.local,
                name: child.instance + (child.id ? "__STC_" + child.id : ""),
              });
            return group;
          }
          emit(tree);
          return new TextEncoder().encode(out.exportSTEP({ schema: "AP242" }));
        } finally {
          out.close();
        }
      },
    };
  } finally {
    doc.close();
  }
}
