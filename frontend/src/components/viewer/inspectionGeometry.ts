import { Box3, EdgesGeometry, Mesh, Object3D, Vector3 } from "three";
import type { ViewerNodeRecord } from "@/lib/contracts/ui";
import type { Bounds, Segment, Vec } from "./inspectionMath";
import { validBounds } from "./inspectionMath";

export type PartPath = { id: string; name: string }[];
export function partRows(nodes: ViewerNodeRecord[], path: PartPath = []): { n: ViewerNodeRecord; path: PartPath }[] {
  return nodes.flatMap(n => n.children.length
    ? partRows(n.children, [...path, { id: n.occurrenceId, name: n.label }])
    : [{ n, path }]);
}
export function selectionMeshes(root: Object3D, nodes: ViewerNodeRecord[], id: string) {
  if (!id) return [];
  const byName = new Map<string, string | null>();
  const leaves = partRows(nodes);
  const matching = leaves.filter(({n}) => n.occurrenceId === id);
  if (matching.length !== 1 || matching[0].n.gltfNodes.length === 0) return [];
  for (const { n } of leaves)
    for (const name of n.gltfNodes)
      byName.set(name, byName.has(name) && byName.get(name) !== n.occurrenceId ? null : n.occurrenceId);
  const namedObjects = new Map<string, number>();
  root.traverse(o => { if (byName.has(o.name)) namedObjects.set(o.name, (namedObjects.get(o.name) ?? 0) + 1); });
  if (matching[0].n.gltfNodes.some(name => byName.get(name) !== id || namedObjects.get(name) !== 1)) return [];
  const result: Mesh[] = [];
  root.traverse(o => {
    if (!(o instanceof Mesh)) return;
    for (let p: Object3D | null = o; p; p = p === root ? null : p.parent) {
      if (!byName.has(p.name)) continue;
      if (byName.get(p.name) === id && namedObjects.get(p.name) === 1) result.push(o);
      break;
    }
  });
  return result;
}
function toBounds(box: Box3): Bounds | null {
  if (box.isEmpty()) return null;
  const b: Bounds = { min: box.min.toArray(), max: box.max.toArray() };
  return validBounds(b) ? b : null;
}
export function sceneBounds(root: Object3D) {
  root.updateMatrixWorld(true);
  return toBounds(new Box3().setFromObject(root));
}
export function measuredBounds(meshes: Mesh[]): Bounds | null {
  if (!meshes.length) return null;
  const box = new Box3(), p = new Vector3();
  let count = 0;
  for (const mesh of meshes) {
    const attr = mesh.geometry.attributes.position;
    if (!attr || mesh.type === "SkinnedMesh" || mesh.type === "InstancedMesh" || mesh.morphTargetInfluences?.some(v => v !== 0)) return null;
    count += attr.count;
    if (count > 500000) return null;
    mesh.updateWorldMatrix(true, false);
    for (let i = 0; i < attr.count; i++) {
      p.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
      box.expandByPoint(p);
    }
  }
  return toBounds(box);
}
// View-specific contour edges from adjacent triangles facing opposite sides.
// This is a tessellated outline, not CAD B-rep hidden-line removal.
function contours(mesh: Mesh, output: Segment[][]) {
  const attr = mesh.geometry.attributes.position, index = mesh.geometry.index;
  const count = index?.count ?? attr.count;
  const records = new Map<string, { edge: Segment; flags: number[] }>();
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const normal = new Vector3(), u = new Vector3(), w = new Vector3();
  const key = (p: Vector3) => [p.x,p.y,p.z].map(x => x.toPrecision(12)).join(",");
  for (let i = 0; i+2 < count; i+=3) {
    for (let j = 0; j<3; j++) v[j].fromBufferAttribute(attr,index ? index.getX(i+j) : i+j).applyMatrix4(mesh.matrixWorld);
    normal.crossVectors(u.subVectors(v[1],v[0]),w.subVectors(v[2],v[0]));
    if (normal.lengthSq() === 0) continue;
    const flags = [normal.z,normal.y,normal.x].map(x=>x>0 ? 1 : x<0 ? 2 : 0);
    const keys = v.map(key);
    for (let j=0;j<3;j++) {
      const n=(j+1)%3, a=keys[j], b=keys[n];
      const id=a<b ? a+"|"+b : b+"|"+a;
      const old=records.get(id);
      if (old) for (let k=0;k<3;k++) old.flags[k] |= flags[k];
      else records.set(id,{edge:[v[j].toArray() as Vec,v[n].toArray() as Vec],flags:[...flags]});
    }
  }
  for (const {edge,flags} of records.values()) for (let k=0;k<3;k++) if (flags[k]===3) {
    if (output[k].length>=30000) throw new Error("Parça konturu çok ayrıntılı.");
    output[k].push(edge);
  }
}
export function drawingGeometry(meshes: Mesh[]) {
  const bounds = measuredBounds(meshes);
  if (!bounds) throw new Error("Seçilen parçada ölçülebilir geometri yok veya güvenli işlem sınırı aşıldı.");
  const segments: Segment[] = [], a = new Vector3(), b = new Vector3();
  const silhouettes: Segment[][] = [[],[],[]];
  const triangles = meshes.reduce((sum,m)=>sum+(m.geometry.index?.count ?? m.geometry.attributes.position.count)/3,0);
  if (triangles > 100000) throw new Error("Parça çizim önizlemesi için çok büyük.");
  for (const m of meshes) {
    contours(m,silhouettes);
    const geometry = new EdgesGeometry(m.geometry, 15);
    try {
      const pos = geometry.attributes.position;
      if (segments.length + pos.count / 2 > 30000) throw new Error("Parça çizim önizlemesi için çok ayrıntılı.");
      for (let n = 0; n + 1 < pos.count; n += 2) {
        a.fromBufferAttribute(pos, n).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, n + 1).applyMatrix4(m.matrixWorld);
        segments.push([a.toArray() as Vec, b.toArray() as Vec]);
      }
    } finally { geometry.dispose(); }
  }
  if (!segments.length && !silhouettes.some(s=>s.length)) throw new Error("Parça için çizilebilir kenar bulunamadı.");
  return { bounds, segments, silhouettes };
}
