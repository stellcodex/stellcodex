"use client";

import * as React from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { Box3, Mesh, MeshStandardMaterial, Plane, Vector3 } from "three";
import type { SampleDimensions, SampleMode, SampleOccurrence } from "./CadSample";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const PINNED_MODELS: Readonly<Record<SampleMode,string>> = {
  part: "/demo-cad/plate-36f2ad9b.glb",
  assembly: "/demo-cad/assembly-07146cfb.glb",
};

type SceneProps = {mode: SampleMode; onReady:(dimensions:SampleDimensions|null)=>void; scale:number; section:number|null; selected:SampleOccurrence|null; turn:number};

function DemoClipping({mode,scale,section,turn}:Pick<SceneProps,"mode"|"scale"|"section"|"turn">) {
  const get = useThree((state)=>state.get);
  const invalidate = useThree((state)=>state.invalidate);
  React.useLayoutEffect(() => {
    if (section === null) return;
    const renderer = get().gl;
    const previous = renderer.clippingPlanes;
    const span = mode === "assembly" ? 0.088 * 0.65 : 0.040;
    const normal = new Vector3(1,0,0).applyAxisAngle(new Vector3(0,1,0),turn);
    const at = (section/100 - 0.5)*span*scale;
    renderer.clippingPlanes = [new Plane(normal,-at)];
    invalidate();
    return () => { renderer.clippingPlanes = previous; invalidate(); };
  }, [get,invalidate,mode,scale,section,turn]);
  return null;
}

function Plate({mode,onReady,scale,selected,turn}:SceneProps) {
  const gltf = useLoader(GLTFLoader, PINNED_MODELS[mode]);
  const model = React.useMemo(()=>gltf.scene.clone(true),[gltf.scene]);
  const invalidate = useThree((state) => state.invalidate);
  const tint = React.useMemo(() => new MeshStandardMaterial({ color:"#42a5ed", roughness:0.65 }), []);
  React.useEffect(() => () => tint.dispose(), [tint]);
  React.useLayoutEffect(() => {
    const occurrence = selected ? model.getObjectByName(selected) : null;
    const original = new Map<Mesh,Mesh["material"]>();
    occurrence?.traverse((child) => {
      if (child instanceof Mesh) {
        original.set(child,child.material);
        child.material=tint;
      }
    });
    invalidate();
    return () => { for (const [mesh,material] of original) mesh.material=material; };
  }, [model,selected,tint,invalidate]);
  const dimensions = React.useMemo<SampleDimensions | null>(() => {
    // The two build-pinned glTF samples use metres. Measure the loaded scene
    // before adding any display transforms, never the clipped or zoomed view.
    const box = new Box3().setFromObject(gltf.scene,true);
    if (box.isEmpty()) return null;
    const {x,y,z} = box.getSize(new Vector3());
    const values: SampleDimensions = [x*1000,y*1000,z*1000];
    return values.every(value => Number.isFinite(value) && value > 0) ? values : null;
  }, [gltf.scene]);
  React.useEffect(() => onReady(dimensions),[onReady,dimensions]);
  return <group rotation={[0,turn,0]} scale={scale*(mode === "assembly" ? 0.65 : 1)}><primitive object={model} /></group>;
}

export default function CadSampleScene({canvasRef,...props}:SceneProps & {canvasRef:React.Ref<HTMLCanvasElement>}) {
  return (
    <Canvas ref={canvasRef} aria-label="Delikli plakanın etkileşimli 3B modeli" camera={{position:[0.075,0.057,0.082],fov:38,near:0.002,far:1}} dpr={1} frameloop="demand" gl={{preserveDrawingBuffer:true}}>
      <color attach="background" args={["#f5f8fb"]}/>
      <hemisphereLight args={["#f4f7ff","#70829a",2]}/>
      <directionalLight intensity={2.1} position={[0.08,0.12,0.08]}/>
      <DemoClipping {...props}/><React.Suspense fallback={null}><Plate {...props}/></React.Suspense>
    </Canvas>
  );
}
