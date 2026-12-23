import { useThree } from "@react-three/fiber";
import { Quaternion, Vector3 } from "three";
import { useRef } from "react";
import type { Group } from "../core-engine/io/triangles";

export default function FaceArrow({
  target,
  distance,
  move,
}: {
  target: Group;
  distance: number;
  move: (mm: number) => void;
}) {
  const { camera, size } = useThree();
  const active = useThree((state) => state.controls);
  const controls = active && "enabled" in active ? active : null;
  const drag = useRef<
    | { x: number; y: number; dx: number; dy: number; initial: number }
    | undefined
  >(undefined);
  const origin = new Vector3().copy(target.anchor!);
  const normal = new Vector3().copy(target.normal!).normalize();
  const scale = camera.position.distanceTo(origin) * 0.085;
  function release() {
    if (drag.current && controls) controls.enabled = true;
    drag.current = undefined;
  }
  return (
    <group
      position={origin.clone().addScaledVector(normal, distance)}
      quaternion={new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        normal,
      )}
      scale={scale}
      onPointerDown={(e) => {
        e.stopPropagation();
        const a = origin.clone().project(camera),
          b = origin.clone().add(normal).project(camera);
        const dx = ((b.x - a.x) * size.width) / 2,
          dy = ((a.y - b.y) * size.height) / 2;
        if (dx * dx + dy * dy < 0.0001) return;
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          dx,
          dy,
          initial: distance,
        };
        if (controls) controls.enabled = false;
        (e.target as Element).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        e.stopPropagation();
        const { x, y, dx, dy, initial } = drag.current;
        const mm =
          initial +
          ((e.clientX - x) * dx + (e.clientY - y) * dy) / (dx * dx + dy * dy);
        move(Math.round(mm * 100) / 100);
      }}
      onPointerUp={(e) => {
        release();
        (e.target as Element).releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onClick={(e) => e.stopPropagation()}
    >
      <mesh position={[0, 0.33, 0]} renderOrder={8}>
        <cylinderGeometry args={[0.045, 0.045, 0.66, 16]} />
        <meshBasicMaterial color="#e96a10" depthTest={false} />
      </mesh>
      <mesh position={[0, 0.83, 0]} renderOrder={8}>
        <coneGeometry args={[0.14, 0.34, 20]} />
        <meshBasicMaterial color="#e96a10" depthTest={false} />
      </mesh>
    </group>
  );
}
