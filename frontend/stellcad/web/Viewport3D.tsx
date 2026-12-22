import type { PlateAction } from "./history";
import { meshEdges } from "../core-engine/validators/solid_gate";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, Edges } from "@react-three/drei";
import { Path, Shape, ExtrudeGeometry, type BufferGeometry } from "three";
import { useMemo } from "react";
export type Model = {
  action?: PlateAction | null;
  size?: number | null;
  radius?: number;
  diameter?: number;
  height: number;
  corner: string;
  hole: boolean;
  label: string;
};
export function plate(m: Model) {
  const shape = new Shape();
  const r = m.corner ? (m.radius ?? 5) : 0;
  shape.moveTo(-32 + r, -22);
  for (const [x, y, u, v] of [
    [32, -22, 0, 1],
    [32, 22, -1, 0],
    [-32, 22, 0, -1],
    [-32, -22, 1, 0],
  ]) {
    shape.lineTo(x - r * v, y + r * u);
    if (m.corner === "Fillet")
      shape.quadraticCurveTo(x, y, x + r * u, y + r * v);
    else if (r) shape.lineTo(x + r * u, y + r * v);
  }
  shape.closePath();
  if (m.hole) {
    const hole = new Path();
    hole.absarc(0, 0, (m.diameter ?? 14) / 2, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new ExtrudeGeometry(shape, { depth: m.height, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .center();
}
export default function Viewport3D({
  model,
  geometry,
  select,
  selected,
}: {
  model: Model;
  geometry?: BufferGeometry;
  select: (v: boolean) => void;
  selected: boolean;
}) {
  const part = useMemo(() => geometry ?? plate(model), [geometry, model]);
  const edges = useMemo(() => meshEdges(part), [part]);
  return (
    <>
      <Canvas
        camera={{ position: [95, 90, 120], fov: 36 }}
        onPointerMissed={() => select(false)}
      >
        <ambientLight intensity={1.35} />
        <directionalLight position={[3, 7, 2]} intensity={2} />
        <OrbitControls makeDefault />
        <Bounds key={geometry?.uuid ?? "plate"} fit clip observe margin={1.45}>
          <mesh
            geometry={part}
            onClick={(e) => {
              e.stopPropagation();
              select(true);
            }}
          >
            <meshStandardMaterial
              color={selected ? "#87bafb" : "#bdcfe0"}
              roughness={0.48}
            />
            {!geometry && <Edges color={selected ? "#1653ae" : "#49637b"} />}
          </mesh>
        </Bounds>
      </Canvas>
      <small className="check">
        Görüntü ağı · Açık kenar {edges.free} · İkiden fazla yüzlü kenar{" "}
        {edges.nonManifold}
      </small>
    </>
  );
}
