import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { localMesh } from "../viewer/localMesh";

// One off-screen renderer, one model at a time. Only the finished images survive.
let renderer: T.WebGLRenderer | undefined;
const images = new Map<string, string>();
let queue = Promise.resolve();

async function render(
  id: string,
  name: string,
  converted: boolean,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (images.has(id)) return images.get(id)!;
  let model: T.Object3D;
  if (converted) {
    const res = await fetch(
      "/api/v1/files/" + encodeURIComponent(id) + "/gltf",
      { signal },
    );
    if (!res.ok) throw Error();
    const manager = new T.LoadingManager();
    manager.setURLModifier((url) => {
      if (url.startsWith("blob:") || url.startsWith("data:")) return url;
      throw Error();
    });
    model = (
      await new GLTFLoader(manager).parseAsync(await res.arrayBuffer(), "")
    ).scene;
  } else model = (await localMesh(id, name, signal)).scene;
  const world = new T.Scene();
  world.add(model);
  try {
    signal.throwIfAborted();
    if (!renderer || renderer.getContext().isContextLost()) {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setSize(640, 512, false);
    }
    let vertices = 0;
    model.traverse((o) => {
      if (o instanceof T.Mesh) vertices += o.geometry.attributes.position.count;
    });
    model.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const original = Array.isArray(o.material) ? o.material[0] : o.material;
      const color =
        converted || !original?.color
          ? new T.Color(0xb6c2d0)
          : original.color.clone().lerp(new T.Color(0xb6c2d0), 0.22);
      const material = new T.MeshStandardMaterial({
        color,
        roughness: 0.65,
        metalness: 0.1,
        side: T.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      for (const old of [o.material].flat()) {
        old.map?.dispose();
        old.dispose();
      }
      o.material = material;
      if (vertices <= 300000) {
        const edges = new T.EdgesGeometry(o.geometry, 32);
        o.add(
          new T.LineSegments(
            edges,
            new T.LineBasicMaterial({
              color: 0x23364c,
              transparent: true,
              opacity: 0.68,
            }),
          ),
        );
      }
    });
    const bounds = new T.Box3().setFromObject(model);
    const center = bounds.getCenter(new T.Vector3());
    const span = bounds.getSize(new T.Vector3()).length();
    if (!Number.isFinite(span) || span <= 0) throw Error();
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, span * 0.01, span * 6);
    const direction = new T.Vector3(1.1, -1.55, 1.18);
    cam.up.set(0, 0, 1);
    cam.position.copy(center).addScaledVector(direction, span);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    const projected = new T.Box3();
    const point = new T.Vector3();
    model.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const pos = o.geometry.attributes.position;
      const matrix = new T.Matrix4().multiplyMatrices(
        cam.matrixWorldInverse,
        o.matrixWorld,
      );
      for (let i = 0; i < pos.count; i++)
        projected.expandByPoint(
          point.fromBufferAttribute(pos, i).applyMatrix4(matrix),
        );
    });
    const size = projected.getSize(point);
    const h = Math.max(size.x / 1.25, size.y) * 0.545;
    const mid = projected.getCenter(new T.Vector3());
    cam.left = mid.x - h * 1.25;
    cam.right = mid.x + h * 1.25;
    cam.top = mid.y + h;
    cam.bottom = mid.y - h;
    cam.updateProjectionMatrix();
    const key = new T.DirectionalLight(0xfff8eb, 2.55);
    key.position.set(-0.5, -1, 2);
    const rim = new T.DirectionalLight(0xe1ebff, 1.35);
    rim.position.set(1, 2, 0.4);
    world.add(key, rim, new T.AmbientLight(0xffffff, 0.85));
    renderer.render(world, cam);
    const image = renderer.domElement.toDataURL("image/webp", 0.94);
    if (images.size >= 60) images.delete(images.keys().next().value!);
    images.set(id, image);
    return image;
  } finally {
    model.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.LineSegments) {
        o.geometry.dispose();
        for (const mat of [o.material].flat()) {
          mat.map?.dispose();
          mat.dispose();
        }
      }
    });
    renderer?.renderLists.dispose();
  }
}
export function modelImage(...args: Parameters<typeof render>) {
  const next = queue.then(() => render(...args));
  queue = next.then(
    () => {},
    () => {},
  );
  return next;
}
