import { Box3, Color, Mesh, PerspectiveCamera, Vector3 } from "three";
import type { Object3D } from "three";

/** Pure CPU projection for the two small, build-pinned demo GLBs only. */
export function projectDemo(scene: Object3D, options: {
  mode: "part" | "assembly"; turn: number; zoom: number; section: number | null;
  selected: "Plaka-1" | "Plaka-2" | null;
}) {
  if (!Number.isFinite(options.turn) || !Number.isFinite(options.zoom) || options.zoom < 1 || options.zoom > 1.6
    || (options.section !== null && (!Number.isFinite(options.section) || options.section < 10 || options.section > 90))) {
    throw new Error("Invalid demo view");
  }
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene, true);
  if (box.isEmpty()) throw new Error("Empty demo model");
  const dims = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const dimensions = [dims.x * 1000, dims.y * 1000, dims.z * 1000] as const;
  if (dimensions.some(x => !Number.isFinite(x) || x <= 0)) throw new Error("Invalid demo geometry");
  const width = 640, height = 440;
  const camera = new PerspectiveCamera(38, width / height, 0.002, 1);
  camera.position.set(0.075, 0.057, 0.082);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const axis = new Vector3(0, 1, 0);
  const light = new Vector3(0.08, 0.12, 0.08).normalize();
  const scale = options.zoom * (options.mode === "assembly" ? 0.65 : 1);
  const facets: { fill: string; depth: number; points: [number, number][]; selected: boolean }[] = [];
  let visited = 0;
  const clipAt = options.section === null ? null : (options.section / 100 - 0.5) * dims.x;
  function clip(vertices: Vector3[], at: number) {
    const result: Vector3[] = [];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i], b = vertices[(i + 1) % vertices.length];
      // Three.js keeps the non-negative side of the WebGL +X clipping plane.
      const keepA = a.x >= at, keepB = b.x >= at;
      if (keepA) result.push(a);
      if (keepA !== keepB) result.push(a.clone().lerp(b, (at - a.x) / (b.x - a.x)));
    }
    return result;
  }
  scene.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    const mesh = o as Mesh;
    const pos = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.index;
    const num = index?.count ?? pos?.count ?? 0;
    if (!pos || !num || num % 3) throw new Error("Invalid demo triangles");
    let selected = false;
    for (let parent: Object3D | null = o; parent !== null; parent = parent.parent) {
      if (options.selected !== null && parent.name === options.selected) { selected = true; break; }
    }
    const base = new Color(selected ? "#42a5ed" : "#a0aec0");
    for (let i = 0; i < num; i += 3) {
      if (++visited > 1600) throw new Error("Demo triangle budget exceeded");
      const vertices = [i, i + 1, i + 2].map(j => {
        const k = index?.getX(j) ?? j;
        return new Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)).applyMatrix4(o.matrixWorld).sub(center);
      });
      const polygon = clipAt === null ? vertices : clip(vertices, clipAt);
      if (polygon.length < 3) continue;
      const placed = polygon.map(p => p.multiplyScalar(scale).applyAxisAngle(axis, options.turn));
      const normal = new Vector3().subVectors(placed[1], placed[0])
        .cross(new Vector3().subVectors(placed[2], placed[0])).normalize();
      const fill = "#" + base.clone().multiplyScalar(0.48 + Math.max(0, normal.dot(light)) * 0.49).getHexString();
      const ndc = placed.map(p => p.clone().project(camera));
      if (ndc.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))) {
        throw new Error("Invalid demo projection");
      }
      const points = ndc.map(p => [width * (p.x + 1) / 2, height * (1 - p.y) / 2] as [number, number]);
      facets.push({ fill, depth: ndc.reduce((n, p) => n + p.z, 0) / ndc.length, points, selected });
    }
  });
  if (!facets.length) throw new Error("No projected demo geometry");
  return { width, height, dimensions, facets: facets.sort((a, b) => b.depth - a.depth) };
}
