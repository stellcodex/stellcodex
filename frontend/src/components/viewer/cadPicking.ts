import { Mesh, type Object3D } from 'three';

// Only the cloned static viewer objects opt in. Never patch global THREE prototypes.
export function enableCadPicking(scene: Object3D) {
  let stopped = false;
  const cleanup: (() => void)[] = [];
  const targets: Mesh[] = [];
  scene.traverse((item) => {
    if (!(item instanceof Mesh) || item.type !== 'Mesh' || item.raycast !== Mesh.prototype.raycast ||
        item.morphTargetInfluences || !item.geometry.index || item.geometry.index.count < 30000) return;
    targets.push(item);
  });
  if (targets.length) void import('three-mesh-bvh').then(({MeshBVH, acceleratedRaycast}) => {
    if (stopped) return;
    let budget = 3000000;
    for (const mesh of targets) {
      const g = mesh.geometry;
      if (g.boundsTree || !g.index || g.index.count > budget) continue;
      try {
        // Indirect mode preserves the original triangle order for measurement tools.
        const options = { indirect: true, verbose: false };
        const tree = new MeshBVH(g, options);
        const original = mesh.raycast;
        g.boundsTree = tree;
        mesh.raycast = acceleratedRaycast;
        budget -= g.index.count;
        cleanup.push(() => {
          if (mesh.raycast === acceleratedRaycast) mesh.raycast = original;
          if (g.boundsTree === tree) delete g.boundsTree;
        });
      } catch { /* retain the built-in raycast for unsupported geometry */ }
    }
  }).catch(() => { /* optional acceleration */ });
  return () => { stopped = true; for (const release of cleanup) release(); };
}
