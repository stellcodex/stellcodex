import { views, type ViewRequest } from "./Tools";
import type { PlateAction } from "./history";
import { meshEdges } from "../core-engine/validators/solid_gate";
import { Canvas } from "@react-three/fiber";
import {
  Line,
  Bounds,
  useBounds,
  OrbitControls,
  Edges,
} from "@react-three/drei";
import FaceArrow from "./FaceArrow";
import type { Topology, Group } from "../core-engine/io/triangles";
import {
  Line3,
  Vector3,
  Path,
  Shape,
  ExtrudeGeometry,
  BufferGeometry,
} from "three";
import { useEffect, useMemo } from "react";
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
function CameraView({ request }: { request?: ViewRequest }) {
  const bounds = useBounds();
  useEffect(() => {
    if (!request) return;
    const { center, distance } = bounds.refresh().clip().getSize();
    if (!request.direction) {
      bounds.fit();
      return;
    }
    const axis = new Vector3(...views[request.direction]).normalize();
    bounds
      .moveTo(axis.multiplyScalar(distance).add(center))
      .lookAt({ target: center });
  }, [request, bounds]);
  return null;
}

export default function Viewport3D({
  cameraView,
  model,
  geometry,
  select,
  selected,
  distance,
  move,
  active,
  hidden,
  topology,
  target,
  onTarget,
}: {
  cameraView?: ViewRequest;
  model: Model;
  geometry?: BufferGeometry;
  select: (v: boolean) => void;
  selected: boolean;
  distance?: number;
  move: (mm: number) => void;
  active?: number;
  hidden?: number[];
  topology?: Topology;
  target?: Group;
  onTarget: (group?: Group) => void;
}) {
  const part = useMemo(() => geometry ?? plate(model), [geometry, model]);
  const multi = (topology?.solidCount ?? 0) > 1;
  // Preserve faceIndex offsets while excluding hidden groups from rendering and raycasting.
  const visible = useMemo(() => {
    if (!multi || !topology) return part;
    const g = new BufferGeometry().setIndex(part.index);
    g.setAttribute("position", part.getAttribute("position"));
    g.setAttribute("normal", part.getAttribute("normal"));
    g.clearGroups();
    for (const face of topology.surfaces) {
      if (face.solid != null && hidden?.includes(face.solid)) continue;
      g.addGroup(
        face.start,
        face.count,
        active != null && face.solid === active ? 1 : 0,
      );
    }
    return g;
  }, [part, topology, multi, active, hidden]);
  useEffect(
    () => () => {
      if (visible !== part) visible.dispose();
    },
    [visible, part],
  );
  const wire = useMemo(() => {
    if (!topology) return;
    const indices: number[] = [];
    for (const { start, count, solid } of topology.curves) {
      if (solid != null && hidden?.includes(solid)) continue;
      for (let i = start; i + 3 < start + count; i += 3)
        indices.push(i / 3, i / 3 + 1);
    }
    return new Uint32Array(indices);
  }, [topology, hidden]);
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
          <CameraView request={cameraView} />
          <mesh
            key={multi ? "assembly" : "part"}
            geometry={visible}
            onClick={(e) => {
              e.stopPropagation();
              if (!topology || e.faceIndex == null) return select(true);
              if (e.delta > 4) return;
              const offset = 3 * e.faceIndex;
              let hit = topology.surfaces.find(
                (g) => offset >= g.start && offset < g.start + g.count,
              );
              const owner = hit?.solid;
              const segment = new Line3(),
                closest = new Vector3();
              // Six screen pixels in model units at the hit depth.
              let distance =
                e.camera.type === "PerspectiveCamera"
                  ? (12 * e.distance) /
                    (e.camera.projectionMatrix.elements[5] *
                      (e.nativeEvent.target as HTMLCanvasElement).clientHeight)
                  : 0;
              let vertex: Group | undefined;
              for (const point of topology.corners) {
                if (point.solid !== owner) continue;
                const d = e.point.distanceTo(closest.copy(point));
                if (d < distance) {
                  vertex = {
                    solid: owner,
                    key: "vertex/" + [point.x, point.y, point.z].join("/"),
                    start: 0,
                    count: 0,
                    point,
                  };
                  distance = d;
                }
              }
              if (vertex) return onTarget(vertex);
              for (const curve of topology.curves) {
                if (curve.solid !== owner) continue;
                const { start, count } = curve;
                for (let i = start; i + 3 < start + count; i += 3) {
                  segment.start.fromArray(topology.points, i);
                  segment.end.fromArray(topology.points, i + 3);
                  const d = segment
                    .closestPointToPoint(e.point, true, closest)
                    .distanceTo(e.point);
                  if (d < distance) {
                    hit = curve;
                    distance = d;
                  }
                }
              }
              onTarget(
                hit?.key.startsWith("face/plane/") && e.face
                  ? {
                      ...hit,
                      anchor: e.point.clone(),
                      normal: e.face.normal.clone(),
                    }
                  : hit,
              );
            }}
          >
            {multi ? (
              <>
                <meshStandardMaterial
                  attach="material-0"
                  color="#bdcfe0"
                  roughness={0.48}
                />
                <meshStandardMaterial
                  attach="material-1"
                  color="#77b5ff"
                  roughness={0.48}
                />
              </>
            ) : (
              <meshStandardMaterial
                color={selected ? "#87bafb" : "#bdcfe0"}
                roughness={0.48}
              />
            )}
            {!geometry && <Edges color={selected ? "#1653ae" : "#49637b"} />}
          </mesh>
          {topology && wire && (
            <lineSegments>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  args={[topology.points, 3]}
                />
                <bufferAttribute attach="index" args={[wire, 1]} />
              </bufferGeometry>
              <lineBasicMaterial color="#49637b" />
            </lineSegments>
          )}
          {topology &&
            target &&
            (target.point ? (
              <points>
                <bufferGeometry>
                  <bufferAttribute
                    attach="attributes-position"
                    args={[
                      new Float32Array([
                        target.point.x,
                        target.point.y,
                        target.point.z,
                      ]),
                      3,
                    ]}
                  />
                </bufferGeometry>
                <pointsMaterial
                  size={10}
                  sizeAttenuation={false}
                  color="#ff6900"
                  depthTest={false}
                />
              </points>
            ) : target.key.startsWith("edge/") ? (
              <Line
                points={Array.from({ length: target.count / 3 }, (_, i) =>
                  new Vector3().fromArray(
                    topology.points,
                    target.start + 3 * i,
                  ),
                )}
                lineWidth={3}
                color="#ff6900"
                depthTest={false}
              />
            ) : (
              <mesh>
                <bufferGeometry>
                  <bufferAttribute
                    attach="attributes-position"
                    args={[part.getAttribute("position").array, 3]}
                  />
                  <bufferAttribute
                    attach="index"
                    args={[
                      part.index!.array.subarray(
                        target.start,
                        target.start + target.count,
                      ),
                      1,
                    ]}
                  />
                </bufferGeometry>
                <meshBasicMaterial
                  color="#4292ef"
                  polygonOffset
                  polygonOffsetFactor={-2}
                />
              </mesh>
            ))}
        </Bounds>
        {target?.anchor && distance !== undefined && (
          <FaceArrow target={target} distance={distance} move={move} />
        )}
      </Canvas>
      <small className="check">
        Görüntü ağı · Açık kenar {edges.free} · İkiden fazla yüzlü kenar{" "}
        {edges.nonManifold}
      </small>
    </>
  );
}
