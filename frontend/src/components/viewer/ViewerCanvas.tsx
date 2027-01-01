"use client";

import { enableCadPicking } from "./cadPicking";
import * as React from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { downloadCopy } from "./FileTools";
import { Line, Html, OrbitControls, OrthographicCamera as OrthoView, PerspectiveCamera as PerspectiveView } from "@react-three/drei";
import {
  ACESFilmicToneMapping,
  SRGBColorSpace,
  Color,
  PMREMGenerator,
  Box3,
  EdgesGeometry,
  LineSegments,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  OrthographicCamera,
  BufferGeometry,
  Vector3,
  Vector2,
  Raycaster,
  MOUSE,
  Matrix3,
  Quaternion,
} from "three";
import { buildFeatureTopology, pickFeature, distance, edgeAngle, type MeasureMode, type Pick as CadPick, type Topology } from "./cadMeasure";
import { alternateExplosionRay, emptyExplosion, isExploded, partSpread, resetPart, setSpread, type Explosion } from "./cadExplosion";
import { CadIcon, CadOrientation, type CadOrientationHandle, type CadIconName } from "./CadNavigation";
import { useAdaptiveRender } from "./useAdaptiveRender";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { apiFetch, apiJson } from "@/lib/api/fetch";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

import { ErrorState } from "@/components/primitives/ErrorState";
import { EmptyState } from "@/components/primitives/EmptyState";
import type { ViewerModel, ViewerNodeRecord } from "@/lib/contracts/ui";

function flattenNodes(nodes: ViewerNodeRecord[]) {
  const result: ViewerNodeRecord[] = [];
  const visit = (entries: ViewerNodeRecord[]) => {
    for (const entry of entries) {
      result.push(entry);
      visit(entry.children);
    }
  };
  visit(nodes);
  return result;
}

function buildNodeNameIndex(nodes: ViewerNodeRecord[]) {
  const map = new Map<string, string>();
  for (const node of flattenNodes(nodes)) {
    for (const nodeName of node.gltfNodes) {
      map.set(nodeName, node.occurrenceId);
    }
  }
  return map;
}

function collectNodeNames(nodes: ViewerNodeRecord[], targetIds: string[]) {
  const targetSet = new Set(targetIds);
  const names = new Set<string>();
  for (const node of flattenNodes(nodes)) {
    if (!targetSet.has(node.occurrenceId)) continue;
    node.gltfNodes.forEach((name) => names.add(name));
  }
  return names;
}

import type { CadPopup, Direction } from "./CadMenu";
const buttons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN };

interface OrbitControlsHandle {
  target: Vector3;
  update: () => void;
}

function fitCameraToObjects(
  cameraObject: Object3D,
  controls: OrbitControlsHandle | null,
  root: Object3D,
  targetNames?: Set<string>,
  direction?: Direction,
) {
  const bounds = new Box3();
  root.updateMatrixWorld(true);
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    if (targetNames && targetNames.size > 0 && !targetNames.has(object.name))
      return;
    if (!object.visible) return;
    bounds.expandByObject(object);
  });
  if (bounds.isEmpty()) return;
  const size = new Vector3();
  const center = new Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);
  const maxDimension = Math.max(size.x, size.y, size.z) || 1;
  const aspect =
    cameraObject instanceof PerspectiveCamera ? cameraObject.aspect : 1;
  const fov =
    cameraObject instanceof PerspectiveCamera
      ? cameraObject.getEffectiveFOV()
      : 45;
  const halfAngle = Math.atan(
    Math.tan((fov * Math.PI) / 360) * Math.min(1, aspect),
  );
  let distance = (1.08 * (size.length() || 1)) / (2 * Math.sin(halfAngle));
  const axis = direction
    ? new Vector3(...direction)
    : cameraObject.position.clone().sub(controls?.target ?? new Vector3());
  if (!axis.lengthSq()) axis.set(1, 1, 1);
  if (axis.x === 0 && axis.z === 0) axis.z = 0.000001;
  cameraObject.position
    .copy(axis)
    .normalize()
    .multiplyScalar(distance)
    .add(center);
  cameraObject.lookAt(center);
  cameraObject.updateMatrixWorld(true);
  if (cameraObject instanceof PerspectiveCamera) {
    const inverse = cameraObject.quaternion.clone().invert();
    const tanY = Math.tan((fov * Math.PI) / 360);
    const tanX = tanY * Math.max(0.05, aspect);
    let required = maxDimension * 0.1;
    for (const x of [bounds.min.x,bounds.max.x])
      for (const y of [bounds.min.y,bounds.max.y])
        for (const z of [bounds.min.z,bounds.max.z]) {
          const p = new Vector3(x,y,z).sub(center).applyQuaternion(inverse);
          required = Math.max(required, p.z + Math.max(Math.abs(p.x)/tanX,Math.abs(p.y)/tanY)/0.86);
        }
    distance = required + maxDimension * 0.025;
    cameraObject.position.copy(axis).normalize().multiplyScalar(distance).add(center);
    cameraObject.lookAt(center);
    cameraObject.updateMatrixWorld(true);
  }
  if (cameraObject instanceof OrthographicCamera) {
    const viewBounds = new Box3();
    for (const x of [bounds.min.x,bounds.max.x])
      for (const y of [bounds.min.y,bounds.max.y])
        for (const z of [bounds.min.z,bounds.max.z])
          viewBounds.expandByPoint(new Vector3(x,y,z).applyMatrix4(cameraObject.matrixWorldInverse));
    const extent = viewBounds.getSize(new Vector3());
    cameraObject.zoom = 0.86 * Math.min(
      (cameraObject.right-cameraObject.left)/Math.max(extent.x,maxDimension*0.001),
      (cameraObject.top-cameraObject.bottom)/Math.max(extent.y,maxDimension*0.001),
    );
  }
  if ("near" in cameraObject) {
    const camera = cameraObject as Object3D & {
      near: number;
      far: number;
      updateProjectionMatrix: () => void;
    };
    camera.near = maxDimension / 100;
    camera.far = distance + maxDimension * 100;
    camera.updateProjectionMatrix();
  }
  controls?.target.copy(center);
  controls?.update();
}

type DisplayMode = "solid" | "edges" | "wire";
const VIEWS: { label: string; direction: Direction }[] = [
  {label:"İzometrik",direction:[1,1,1]}, {label:"Ön",direction:[0,0,1]},
  {label:"Arka",direction:[0,0,-1]}, {label:"Sol",direction:[-1,0,0]},
  {label:"Sağ",direction:[1,0,0]}, {label:"Üst",direction:[0,1,0]}, {label:"Alt",direction:[0,-1,0]},
];
type Tools = {
  measuring: boolean;
  mode: MeasureMode;
  picks: CadPick[];
  pick: (p: CadPick) => void;
  reject: (message: string) => void;
  source: (object: Object3D | null) => void;
};
function ModelScene({
  tools,
  onClear,
  onPopup,
  direction,
  assembly,
  nodes,
  onSelectOccurrence,
  selectedOccurrenceIds,
  hiddenOccurrenceIds,
  isolatedOccurrenceId,
  modelUrl,
  fitSequence,
  fitMode,
  studio,
  displayMode,
  darkScene,
  neutralFinish,
  explosion,
  separateAssembly,
  showLabels,
  reportOrientation,
  viewRequest,
  highQuality,
  onStartMotion,
  onCameraChange,
  onEndMotion,
  onViewportResize,
  bindCapture,
}: {
  studio: boolean;
  displayMode: DisplayMode;
  darkScene: boolean;
  neutralFinish: boolean;
  explosion: Explosion;
  separateAssembly: boolean;
  showLabels: boolean;
  reportOrientation: (q: Quaternion) => void;
  viewRequest: {direction: Direction; sequence: number} | null;
  highQuality: boolean;
  onStartMotion: () => void;
  onCameraChange: () => void;
  onEndMotion: () => void;
  onViewportResize: (width: number, height: number) => void;
  bindCapture: (capture: (() => Promise<Blob>) | null) => void;
  tools: Tools;
  nodes: ViewerNodeRecord[];
  onClear?: () => void;
  onPopup?: (popup: CadPopup) => void;
  direction?: Direction;
  onSelectOccurrence: (occurrenceId: string) => void;
  selectedOccurrenceIds: string[];
  hiddenOccurrenceIds: string[];
  isolatedOccurrenceId: string | null;
  assembly?: Object3D;
  modelUrl: string;
  fitSequence: number;
  fitMode: "model" | "selection" | "reset" | null;
}) {
  const [gltf] = useLoader(GLTFLoader, assembly ? [] : [modelUrl]);
  const source = assembly ?? gltf.scene;
  const scene = React.useMemo(() => {
    const copy = source.clone(true);
    const meshes: Mesh[] = [];
    copy.traverse((obj) => {
      if (obj instanceof Mesh) meshes.push(obj);
    });
    const edges =
      meshes.length <= 500 &&
      meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0) <
        600000;
    for (const mesh of meshes) {
      const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((mat) => mat.clone());
      mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
      mesh.userData.renderMaterials = materials.map((material) =>
        material instanceof MeshStandardMaterial
          ? { color: material.color.clone(), emissive: material.emissive.clone(), intensity: material.emissiveIntensity, metalness: material.metalness, roughness: material.roughness }
          : null,
      );
      if (edges) {
        for (const material of materials) {
          material.polygonOffset = true;
          material.polygonOffsetFactor = 1;
          material.polygonOffsetUnits = 1;
        }
        const lines = new LineSegments(
          new EdgesGeometry(mesh.geometry, 26),
          new LineBasicMaterial({
            color: "#182838",
            transparent: true,
            opacity: 0.75,
            depthWrite: false,
          }),
        );
        lines.raycast = () => {};
        lines.name = "__cad_edges";
        mesh.add(lines);
      }
    }
    return copy;
  }, [source]);
  React.useEffect(() => enableCadPicking(scene), [scene]);
  React.useEffect(
    () => () => {
      scene.traverse((o) => {
        if (o instanceof LineSegments && o.name === "__cad_edges") {
          o.geometry.dispose();
          o.material.dispose();
        }
        if (o instanceof Mesh && o.userData.renderMaterials) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((mat) => mat.dispose());
        }
      });
    },
    [scene],
  );
  const controlsRef = React.useRef<OrbitControlsImpl | null>(null);
  const { camera, scene: renderScene, gl, invalidate, size } = useThree();
  const cachedEnvironment = React.useRef<ReturnType<PMREMGenerator["fromScene"]> | null>(null);
  const nodeNameToOccurrence = React.useMemo(
    () => buildNodeNameIndex(nodes),
    [nodes],
  );
  // Display-only separation for independently imported STEP bodies. Never edits source geometry.
  const separatedParts = React.useMemo(() => {
    if (!separateAssembly) return [];
    scene.updateMatrixWorld(true);
    const box = new Box3().setFromObject(scene), center = box.getCenter(new Vector3()), extent = box.getSize(new Vector3());
    const spacing = Math.max(extent.x,extent.y,extent.z,0.001) * 0.42;
    const bodies=scene.children.filter((o):o is Mesh=>o instanceof Mesh);
    return bodies.map((mesh,index)=>{
      const partCenter = new Box3().setFromObject(mesh).getCenter(new Vector3());
      const offset = partCenter.clone().sub(center);
      if (offset.lengthSq()<=1e-18) offset.set(...alternateExplosionRay(index,bodies.length));
      offset.normalize().multiplyScalar(spacing);
      const worldPosition=mesh.getWorldPosition(new Vector3());
      const localDelta = scene.worldToLocal(worldPosition.clone().add(offset)).sub(scene.worldToLocal(worldPosition.clone()));
      return {mesh,base:mesh.position.clone(),center:partCenter,offset,localDelta};
    });
  },[scene,separateAssembly]);
  // Slider movements update only cloned mesh transforms, not geometry or the camera.
  React.useLayoutEffect(()=>{
    if(!separatedParts.length)return;
    for(const p of separatedParts) p.mesh.position.copy(p.base).addScaledVector(p.localDelta,partSpread(explosion,nodeNameToOccurrence.get(p.mesh.name))/100);
    scene.updateMatrixWorld(true);
    invalidate();
  },[explosion,separatedParts,scene,invalidate,nodeNameToOccurrence]);
  React.useEffect(()=>()=>{for(const p of separatedParts)p.mesh.position.copy(p.base);scene.updateMatrixWorld(true);},[separatedParts,scene]);
  React.useEffect(() => {
    reportOrientation(camera.quaternion);
    const controls=controlsRef.current;
    const report=()=>reportOrientation(camera.quaternion);
    controls?.addEventListener("change",report);
    return ()=>controls?.removeEventListener("change",report);
  },[camera,reportOrientation]);

  React.useEffect(() => {
    onViewportResize(size.width, size.height);
  }, [size.width, size.height, onViewportResize]);
  React.useEffect(() => {
    // A replacement assembly must settle before studio quality is enabled again.
    onCameraChange();
  }, [scene, onCameraChange]);
  React.useEffect(() => () => {
    cachedEnvironment.current?.dispose();
    cachedEnvironment.current = null;
  }, [gl, renderScene]);
  React.useEffect(() => {
    if (!studio || !highQuality) return;
    const previous = renderScene.environment;
    if (!cachedEnvironment.current) {
      // Generate the studio lighting once, only after the first idle interval.
      const room = new RoomEnvironment();
      const generator = new PMREMGenerator(gl);
      try {
        cachedEnvironment.current = generator.fromScene(room, 0.04);
      } catch {
        // Keep the direct-light render if environment processing is unavailable.
        return;
      } finally {
        room.dispose();
        generator.dispose();
      }
    }
    renderScene.environment = cachedEnvironment.current.texture;
    invalidate();
    return () => {
      renderScene.environment = previous;
      invalidate();
    };
  }, [studio, highQuality, gl, renderScene, invalidate]);
  React.useEffect(() => {
    bindCapture(() => new Promise<Blob>((resolve, reject) => {
      const previous = renderScene.background;
      try {
        renderScene.background = new Color(darkScene ? "#172432" : "#e6edf4");
        gl.render(renderScene, camera);
        gl.domElement.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png");
      } catch (error) { reject(error); }
      finally { renderScene.background = previous; invalidate(); }
    }));
    return () => bindCapture(null);
  }, [bindCapture, darkScene, gl, camera, renderScene, invalidate]);

  const selectedNodeNames = React.useMemo(
    () => collectNodeNames(nodes, selectedOccurrenceIds),
    [nodes, selectedOccurrenceIds],
  );
  const hiddenNodeNames = React.useMemo(
    () => collectNodeNames(nodes, hiddenOccurrenceIds),
    [hiddenOccurrenceIds, nodes],
  );
  const isolatedNodeNames = React.useMemo(
    () =>
      isolatedOccurrenceId
        ? collectNodeNames(nodes, [isolatedOccurrenceId])
        : null,
    [isolatedOccurrenceId, nodes],
  );

  React.useEffect(() => {
    scene.traverse((object) => {
      if (hiddenNodeNames.has(object.name)) {
        object.visible = false;
        return;
      }
      if (
        isolatedNodeNames &&
        isolatedNodeNames.size > 0 &&
        nodeNameToOccurrence.has(object.name) &&
        !isolatedNodeNames.has(object.name)
      ) {
        object.visible = false;
        return;
      }
      object.visible = true;
      if (object.name === "__cad_edges") object.visible = displayMode === "edges";
      if (object instanceof Mesh && object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const selected = selectedNodeNames.has(object.name);
        materials.forEach((material, index) => {
          if ("wireframe" in material && material.wireframe !== (displayMode === "wire")) {
            material.wireframe = displayMode === "wire";
            material.needsUpdate = true;
          }
          if (!(material instanceof MeshStandardMaterial)) return;
          const base = object.userData.renderMaterials?.[index];
          if (!base) return;
          material.roughness = neutralFinish ? 0.42 : base.roughness;
          material.metalness = neutralFinish ? (studio && highQuality ? 0.38 : 0.14) : base.metalness;
          if (selected) {
            material.color.set("#409ff2");
            material.emissive.set("#0853a0");
            material.emissiveIntensity = 0.36;
          } else {
            if (neutralFinish) material.color.set("#bfcbd3");
            else material.color.copy(base.color);
            material.emissive.copy(base.emissive);
            material.emissiveIntensity = base.intensity;
          }
        });
      }
    });
  }, [
    hiddenNodeNames,
    isolatedNodeNames,
    nodeNameToOccurrence,
    scene,
    selectedNodeNames,
    displayMode, neutralFinish, studio, highQuality,
  ]);

  const topologyCache = React.useRef<{ geometry: BufferGeometry; topology: Topology | null } | null>(null);
  const press = React.useRef<PointerEvent | null>(null);
  // Raycast against the current assembly, including after the preview has been replaced.
  React.useEffect(() => {
    const canvas = gl.domElement;
    const ray = new Raycaster();

    function down(e: PointerEvent) {
      press.current = e.isPrimary && (e.button === 0 || onPopup) ? e : null;
      if (onPopup && e.button === 1) e.preventDefault();
    }
    function moved(e: PointerEvent) {
      if (
        press.current &&
        Math.hypot(
          e.clientX - press.current.clientX,
          e.clientY - press.current.clientY,
        ) > 4
      )
        press.current = null;
    }
    function suppress(e: MouseEvent) {
      if (onPopup) e.preventDefault();
    }
    function up(e: PointerEvent) {
      const first = press.current;
      press.current = null;
      if (
        !first ||
        first.pointerId !== e.pointerId ||
        Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) > 4
      )
        return;
      const point = { x: e.clientX, y: e.clientY };
      if (first.button === 1) {
        onPopup?.({ ...point, views: true });
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const pointer = new Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      );
      camera.updateMatrixWorld();
      scene.updateMatrixWorld(true);
      ray.setFromCamera(pointer, camera);
      const targets: Mesh[] = [];
      scene.traverseVisible((o) => {
        if (o instanceof Mesh) targets.push(o);
      });
      const hit = ray.intersectObjects(targets, false)[0];
      if (tools.measuring && first.button === 0) {
        if (!hit || !(hit.object instanceof Mesh) || !hit.face) {
          tools.reject("Ölçü almak için görünür bir yüzey veya kenar seçin.");
          return;
        }
        const mesh = hit.object;
        const geometry = mesh.geometry;
        if (topologyCache.current?.geometry !== geometry) {
          const pos = geometry.getAttribute("position"), index = geometry.getIndex();
          let topology: Topology | null = null;
          if (pos && pos.count <= 300000 && (index?.count ?? pos.count) <= 600000) {
            const positions = new Float64Array(pos.count * 3);
            for (let i=0;i<pos.count;i++) {
              positions[i*3]=pos.getX(i); positions[i*3+1]=pos.getY(i); positions[i*3+2]=pos.getZ(i);
            }
            const indices = index ? Int32Array.from({length:index.count}, (_,i)=>index.getX(i)) : null;
            topology = buildFeatureTopology(positions, indices);
          }
          topologyCache.current = {geometry, topology};
        }
        const topology = topologyCache.current?.topology;
        const picked = topology && pickFeature(topology,[hit.face.a,hit.face.b,hit.face.c],
          p=>new Vector3(...p).applyMatrix4(mesh.matrixWorld).toArray(),
          p=>{ const v=new Vector3(...p).project(camera); return [(v.x+1)*rect.width/2,(1-v.y)*rect.height/2]; },
          [e.clientX-rect.left,e.clientY-rect.top],tools.mode,e.pointerType==="touch"?20:13);
        if (picked) tools.pick(picked);
        else if (tools.mode === "distance") tools.pick({kind:"surface",point:hit.point.toArray()});
        else tools.reject(!topology ? "Bu ağ geometrik yakalama sınırını aşıyor." :
          tools.mode==="diameter"||tools.mode==="centers" ? "Kapalı dairesel kenara yakın dokunun; güvenilir çap bulunamadı." : "Görünür geometrik kenara yakın dokunun.");
        return;
      }
      for (
        let obj: Object3D | null = hit?.object ?? null;
        obj;
        obj = obj.parent
      ) {
        const id = nodeNameToOccurrence.get(obj.name);
        if (id) {
          if (first.button === 2) {
            const n = hit.face?.normal
              .clone()
              .applyNormalMatrix(
                new Matrix3().getNormalMatrix(hit.object.matrixWorld),
              );
            if (n && n.dot(ray.ray.direction) > 0) n.negate();
            onPopup?.({
              ...point,
              views: false,
              id,
              normal: n?.toArray() as Direction | undefined,
            });
          } else onSelectOccurrence(id);
          return;
        }
      }
      if (first.button === 2) onPopup?.({ ...point, views: false });
      else onClear?.();
    }
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("pointermove", moved, true);
    canvas.addEventListener("contextmenu", suppress, true);
    canvas.addEventListener("auxclick", suppress, true);
    canvas.addEventListener("pointerup", up, true);
    return () => {
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", moved, true);
      canvas.removeEventListener("contextmenu", suppress, true);
      canvas.removeEventListener("auxclick", suppress, true);
      canvas.removeEventListener("pointerup", up, true);
    };
  }, [
    camera,
    gl,
    scene,
    nodeNameToOccurrence,
    tools,
    onClear,
    onSelectOccurrence,
    onPopup,
  ]);

  React.useEffect(() => {
    invalidate();
  });

  const lastFit = React.useRef(0);
  React.useEffect(() => {
    if (!fitMode || lastFit.current === fitSequence) return;
    lastFit.current = fitSequence;
    const targetNames = fitMode === "selection" ? selectedNodeNames : undefined;
    fitCameraToObjects(
      camera,
      controlsRef.current as OrbitControlsHandle | null,
      scene,
      targetNames,
      direction,
    );
    reportOrientation(camera.quaternion);
    invalidate();
  }, [camera, fitMode, fitSequence, scene, selectedNodeNames, direction, reportOrientation, invalidate]);

  React.useEffect(() => {
    fitCameraToObjects(
      camera,
      controlsRef.current as OrbitControlsHandle | null,
      scene,
      undefined,
      viewRequest?.direction,
    );
    reportOrientation(camera.quaternion);
    invalidate();
  }, [camera, scene, viewRequest, reportOrientation, invalidate]);

  const previousViewport=React.useRef({width:0,height:0});
  React.useEffect(()=>{
    const prev=previousViewport.current;
    previousViewport.current={width:size.width,height:size.height};
    if(prev.width>0&&prev.height>0&&size.width>0&&size.height>0&&
      (Math.abs(size.width-prev.width)/prev.width>0.14||Math.abs(size.height-prev.height)/prev.height>0.14)) {
      fitCameraToObjects(camera,controlsRef.current as OrbitControlsHandle|null,scene);
      invalidate();
    }
  },[size.width,size.height,camera,scene,invalidate]);

  React.useEffect(() => {
    tools.source(scene);
    return () => {
      tools.source(null);
    };
  }, [scene, tools]);
  return (
    <>
      <color attach="background" args={[darkScene?"#172432":"#e6edf4"]}/>
      {showLabels&&separatedParts.filter(p=>!hiddenNodeNames.has(p.mesh.name)&&(!isolatedNodeNames||isolatedNodeNames.size===0||isolatedNodeNames.has(p.mesh.name))).slice(0,12).map(p=>{
        const id=nodeNameToOccurrence.get(p.mesh.name);
        const node=flattenNodes(nodes).find(n=>n.occurrenceId===id);
        if(!node)return null;
        return <Html key={p.mesh.uuid} position={p.center.clone().addScaledVector(p.offset,partSpread(explosion,nodeNameToOccurrence.get(p.mesh.name))/100)} center style={{pointerEvents:"none"}}>
          <span title={node.label} className="block max-w-[110px] truncate rounded border border-[#6287a1] bg-[#142737]/90 px-1.5 py-0.5 text-[10px] text-sky-100">{node.label}</span>
        </Html>;
      })}
      {tools.picks.length === 2 && (tools.mode==="distance"||tools.mode==="centers") && (
        <Line points={tools.picks.map(p=>p.point)} color="#e85024" lineWidth={3} depthTest={false} renderOrder={100} />
      )}
      {tools.picks.map((p,i)=>(
        <React.Fragment key={i}>
          {p.edge && <Line points={p.edge} color="#e85024" lineWidth={3} depthTest={false} renderOrder={100} />}
          {p.circle && <Line points={[...p.circle.ring,p.circle.ring[0]]} color="#e85024" lineWidth={3} depthTest={false} renderOrder={100} />}
          {p.circle && <Line points={[p.circle.center,p.circle.ring[0]]} color="#e85024" lineWidth={2} depthTest={false} renderOrder={100} />}
          <Html position={p.point} center style={{pointerEvents:"none"}}>
            <span className="whitespace-nowrap rounded border border-orange-600 bg-white px-1.5 py-0.5 text-xs font-semibold text-orange-800">
              {i+1} · {p.kind==="vertex"?"Köşe":p.kind==="edge"?"Kenar":p.kind==="circle"?"Merkez":"Yüzey"}
            </span>
          </Html>
        </React.Fragment>
      ))}
      <hemisphereLight args={["#f4f8ff", "#bcc6d1", studio && highQuality ? 0.45 : 1.55]} />
      <directionalLight intensity={studio && highQuality ? 2.8 : 2.1} position={[4, 9, 6]} />
      <directionalLight intensity={studio && highQuality ? 1.5 : 1.15} position={[-6, 2, -4]} />
      <primitive object={scene} />
      <OrbitControls
        ref={controlsRef}
        mouseButtons={buttons}
        enableDamping={false}
        onStart={onStartMotion}
        onChange={onCameraChange}
        onEnd={onEndMotion}
      />
    </>
  );
}

export interface ViewerCanvasProps {
  fileId?: string;
  fullscreen?: boolean;
  assembly?: Object3D;
  onClear?: () => void;
  onPopup?: (popup: CadPopup) => void;
  direction?: Direction;
  viewer: Pick<
    ViewerModel,
    "state" | "stateMessage" | "modelUrl" | "contentUrl" | "nodes"
  > & { file: Pick<ViewerModel["file"], "kind" | "originalName"> };
  selectedOccurrenceIds: string[];
  hiddenOccurrenceIds: string[];
  isolatedOccurrenceId: string | null;
  onSelectOccurrence: (occurrenceId: string) => void;
  fitMode: "model" | "selection" | "reset" | null;
  fitSequence: number;
}

export function ViewerCanvas({
  fileId,
  fullscreen = false,
  assembly,
  onClear,
  onPopup,
  direction,
  fitMode,
  fitSequence,
  hiddenOccurrenceIds,
  isolatedOccurrenceId,
  onSelectOccurrence,
  selectedOccurrenceIds,
  viewer,
}: ViewerCanvasProps) {
  const [measuring, toggle] = React.useState(false);
  const [measureMode,setMeasureMode] = React.useState<MeasureMode>("distance");
  const [picks,setPicks] = React.useState<CadPick[]>([]);
  const [measureHint,setMeasureHint] = React.useState("");
  const [viewRequest,setViewRequest] = React.useState<{direction:Direction;sequence:number}|null>(null);
  const [orthographic,setOrthographic] = React.useState(true);
  const [darkScene,setDarkScene] = React.useState(true);
  const [finish,setFinish] = React.useState<"source"|"neutral"|null>(null);
  const [explosion,setExplosion] = React.useState<Explosion>(emptyExplosion);
  const [spreadScope,setSpreadScope] = React.useState<"all"|"part">("all");
  const [showLabels,setShowLabels] = React.useState(false);
  const [renderRequested,setRenderRequested] = React.useState(false);
  const separateAssembly = Boolean(assembly && /\.ste?p$/i.test(viewer.file.originalName) && assembly.children.filter(o=>o instanceof Mesh).length>1);
  const exploded = separateAssembly && isExploded(explosion);
  const selectedPartId = React.useMemo(()=>{
    if(!separateAssembly||selectedOccurrenceIds.length!==1)return undefined;
    const id=selectedOccurrenceIds[0];
    const names=collectNodeNames(viewer.nodes,[id]);
    return assembly?.children.some(o=>o instanceof Mesh&&names.has(o.name))?id:undefined;
  },[assembly,separateAssembly,selectedOccurrenceIds,viewer.nodes]);
  const activePartId=spreadScope==="part"?selectedPartId:undefined;
  const spreadValue=partSpread(explosion,activePartId);
  const dialDrag=React.useRef<{pointer:number;angle:number;value:number}|null>(null);
  const dialAngle=(e:React.PointerEvent<HTMLDivElement>)=>{
    const box=e.currentTarget.getBoundingClientRect();
    return Math.atan2(e.clientY-box.top-box.height/2,e.clientX-box.left-box.width/2);
  };
  React.useEffect(()=>{setExplosion(emptyExplosion());setSpreadScope("all");setShowLabels(false);setRenderRequested(false);},[assembly,viewer.modelUrl]);
  const [panel,setPanel] = React.useState<"view"|"style"|"explode"|"more"|null>(null);
  const [fitRequest,setFitRequest] = React.useState<{sequence:number;mode:"model"|"selection"|"reset"|null;direction?:Direction}>({sequence:fitSequence,mode:fitMode,direction});
  React.useEffect(()=>{setRenderRequested(false);setFitRequest(old=>({sequence:old.sequence+1,mode:fitMode,direction}));},[fitSequence,fitMode,direction]);
  const fitModel=()=>{setRenderRequested(false);setFitRequest(old=>({sequence:old.sequence+1,mode:"model"}));};
  const changeSpread=(value:number)=>{
    setRenderRequested(false);toggle(false);setPicks([]);setMeasureHint("");
    setExplosion(old=>setSpread(old,value,activePartId));
  };
  const resetAssembly=()=>{setRenderRequested(false);setExplosion(emptyExplosion());setSpreadScope("all");fitModel();};
  const toggleMeasure=()=>{
    if(exploded){setExplosion(emptyExplosion());fitModel();}
    setRenderRequested(false);toggle(!measuring);setPicks([]);setMeasureHint("");setPanel(null);
  };
  const cube=React.useRef<CadOrientationHandle>(null);
  const reportOrientation=React.useCallback((q:Quaternion)=>cube.current?.update(q),[]);
  const chooseView=React.useCallback((d:Direction)=>{
    setRenderRequested(false);
    setOrthographic(true);
    setViewRequest(old=>({direction:d,sequence:(old?.sequence??0)+1}));
    setPanel(null);
  },[]);
  const [display,setDisplay] = React.useState<DisplayMode|null>(null);
  const studio = renderRequested;
  const displayMode = display ?? "edges";
  const neutralFinish = (finish ?? (!assembly && /\.ste?p$/i.test(viewer.file.originalName) ? "neutral" : "source")) === "neutral";
  const studioActive = studio && displayMode !== "wire";
  const knownMillimeters = Boolean(assembly && /\.ste?p$/i.test(viewer.file.originalName));
  const [unitOverride,setUnitOverride] = React.useState<"model"|"mm"|"meter"|"inch"|null>(null);
  const measureUnit = unitOverride ?? (knownMillimeters?"mm":"model");
  const unitFactor = measureUnit==="meter"?1000:measureUnit==="inch"?25.4:1;
  const formatLength = (v:number) => (v*unitFactor).toFixed(3)+" "+(measureUnit==="model"?"model birimi":"mm");
  const measureCount = measureMode==="edge"||measureMode==="diameter"?1:2;
  const measureResult = (() => {
    if (picks.length!==measureCount) return "";
    const a=picks[0],b=picks[1];
    if (measureMode==="edge"&&a.edge) return "Kenar: "+formatLength(distance(...a.edge));
    if (measureMode==="diameter"&&a.circle) return "Ø "+formatLength(a.circle.radius*2)+" · R "+formatLength(a.circle.radius);
    if (measureMode==="angle"&&a.edge&&b.edge) {
      const angle=edgeAngle(a.edge,b.edge);return angle===null?"Açı bulunamadı":"Küçük açı: "+angle.toFixed(2)+"°";
    }
    if (!b) return "";
    return (measureMode==="centers"?"Merkezler: ":"Mesafe: ")+formatLength(distance(a.point,b.point))+
      " · ΔX "+formatLength(Math.abs(a.point[0]-b.point[0]))+" · ΔY "+formatLength(Math.abs(a.point[1]-b.point[1]))+" · ΔZ "+formatLength(Math.abs(a.point[2]-b.point[2]));
  })();
  React.useEffect(()=>{setPicks([]);setMeasureHint("");setUnitOverride(null);},[assembly,viewer.modelUrl]);
  React.useEffect(() => setRenderRequested(false), [fullscreen]);
  const [ready, setReady] = React.useState(false);
  const adaptive = useAdaptiveRender(studioActive, ready);
  const startMotion=React.useCallback(()=>{setRenderRequested(false);adaptive.start();},[adaptive.start]);
  const renderButton=()=>{
    if(!ready)return;
    setPanel(null);toggle(false);setPicks([]);setMeasureHint("");
    if(displayMode==="wire")setDisplay("edges");
    setRenderRequested(v=>!v);
  };
  const [message, setMessage] = React.useState("");
  const [rendering, setRendering] = React.useState(false);
  const [serverAvailable, setServerAvailable] = React.useState(false);
  const capture = React.useRef<(() => Promise<Blob>) | null>(null);
  const renderAbort = React.useRef<AbortController | null>(null);
  const bindCapture = React.useCallback((fn: (() => Promise<Blob>) | null) => {
    capture.current = fn;
    setReady(Boolean(fn));
  }, []);
  React.useEffect(() => {
    setServerAvailable(false);
    if (!fileId || !viewer.modelUrl || viewer.state !== "ready") return;
    const controller = new AbortController();
    apiFetch("/files/" + encodeURIComponent(fileId) + "/render/capabilities", { signal: controller.signal })
      .then(async (response) => response.ok ? await response.json() : null)
      .then((value) => {
        if (!controller.signal.aborted) setServerAvailable(value?.available === true && value?.engine === "cycles");
      })
      .catch(() => {});
    return () => { controller.abort(); renderAbort.current?.abort(); };
  }, [fileId, viewer.modelUrl, viewer.state]);
  async function screenshot() {
    if (!capture.current || (studioActive && !adaptive.highQuality)) return;
    try { downloadCopy(await capture.current(), "stellcodex-render.png"); }
    catch { setMessage("Görüntü kaydedilemedi."); }
  }
  async function serverRender() {
    if (!fileId || !serverAvailable || rendering || exploded || (studioActive && !adaptive.highQuality)) return;
    const controller = new AbortController();
    renderAbort.current = controller;
    setRendering(true);
    setMessage("Blender render hazırlanıyor…");
    const path = "/files/" + encodeURIComponent(fileId) + "/render";
    try {
      // Reuse an already rendered version before scheduling new CPU work.
      let response = await apiFetch(path + "/studio_soft", { signal: controller.signal });
      if (response.status === 404) {
        await apiJson(path, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preset: "studio_soft" }), signal: controller.signal,
        });
        for (let attempt = 0; attempt < 45; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          if (controller.signal.aborted) return;
          response = await apiFetch(path + "/studio_soft", { signal: controller.signal });
          if (response.status !== 404) break;
        }
      }
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/jpeg"))
        throw new Error("Render unavailable");
      downloadCopy(await response.blob(), "stellcodex-studio.jpg");
      setMessage("Blender render hazır.");
    } catch {
      if (!controller.signal.aborted) setMessage("Render henüz hazır değil veya başarısız oldu. Tekrar deneyin.");
    } finally {
      if (!controller.signal.aborted) setRendering(false);
    }
  }
  const source = React.useRef<Object3D | null>(null);
  const bindScene = React.useCallback((o: Object3D | null) => {
    source.current = o;
  }, []);
  async function save(ext: string) {
    if (exploded) {setMessage("Dışa aktarmadan önce montajı birleştirin.");return;}
    if (!source.current) return;
    const group = new Object3D();
    source.current.updateMatrixWorld(true);
    source.current.traverseVisible((o) => {
      if (o instanceof Mesh) {
        const m = o.clone(false);
        m.matrixAutoUpdate = false;
        m.matrix.copy(o.matrixWorld);
        group.add(m);
      }
    });
    if (!group.children.length) return;
    if (ext === "obj") {
      const { OBJExporter } =
        await import("three/examples/jsm/exporters/OBJExporter.js");
      downloadCopy(new Blob([new OBJExporter().parse(group)]), "model.obj");
    } else {
      const { STLExporter } =
        await import("three/examples/jsm/exporters/STLExporter.js");
      const bytes = new STLExporter().parse(group, { binary: true });
      downloadCopy(
        new Blob([new Uint8Array(bytes.buffer).slice()]),
        "model.stl",
      );
    }
  }

  if (viewer.state === "failed") {
    return (
      <ErrorState description={viewer.stateMessage} title="Viewer failed" />
    );
  }

  if (viewer.state === "metadata_missing") {
    return (
      <ErrorState
        description={viewer.stateMessage}
        title="Viewer fail-closed"
      />
    );
  }

  if (viewer.state === "processing") {
    return <EmptyState description={viewer.stateMessage} title="Processing" />;
  }

  if (viewer.file.kind !== "3d") {
    return (
      <div className="h-full min-h-[480px] overflow-hidden rounded-[12px] border border-[#eeeeee] bg-white">
        {viewer.contentUrl ? (
          <iframe
            className="h-full min-h-[480px] w-full border-0"
            src={viewer.contentUrl}
            title={viewer.file.originalName}
          />
        ) : (
          <EmptyState
            description="No preview or content URL is available for this file."
            title="Preview unavailable"
          />
        )}
      </div>
    );
  }

  if (!viewer.modelUrl && !assembly) {
    return (
      <ErrorState
        description="GLTF content is missing for this viewer session."
        title="Model unavailable"
      />
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[#172432]" data-cad-workspace>
      <nav aria-label="CAD araçları" className="relative z-20 grid shrink-0 grid-cols-7 gap-0.5 border-b border-[#344a5f] bg-[#162638] px-1 py-0.5 sm:flex sm:items-center sm:gap-1">
        {([
          ["fit","Sığdır",fitModel,false,false],
          ["view","Yön",()=>{toggle(false);setPicks([]);setPanel(p=>p==="view"?null:"view");},panel==="view",false],
          ["style","Görünüm",()=>{toggle(false);setPicks([]);setPanel(p=>p==="style"?null:"style");},panel==="style",false],
          ["measure","Ölç",toggleMeasure,measuring,false],
          ["explode",separateAssembly?"Patlatma kadranı":"Montaj parçaları henüz okunmadı",()=>{setPanel(p=>p==="explode"?null:"explode");toggle(false);setPicks([]);setRenderRequested(false);},panel==="explode"||exploded,!separateAssembly],
          ["render",renderRequested?(adaptive.highQuality?"Render hazır · kapat":"Render hazırlanıyor · iptal"):"Render",renderButton,renderRequested,!ready],
          ["more","Diğer işlemler",()=>{toggle(false);setPicks([]);setPanel(p=>p==="more"?null:"more");},panel==="more",false],
        ] as [CadIconName,string,()=>void,boolean,boolean][]).map(([icon,label,action,active,disabled])=><button type="button" key={icon} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={action} className={"flex min-h-10 min-w-0 items-center justify-center rounded-lg px-1 text-slate-100 hover:bg-[#293e52] aria-pressed:bg-[#305776] aria-pressed:text-white disabled:opacity-35 sm:min-w-11 sm:px-2.5 "+(icon==="render"?"flex-col gap-0 sm:flex-row sm:gap-1":"gap-1")}>
          <CadIcon name={icon}/>{icon==="render"&&<span className="text-[8px] font-semibold leading-none sm:text-[10px]">Render</span>}
        </button>)}
        <span className="sr-only" role="status">{renderRequested?(adaptive.highQuality?"Render hazır":"Render hazırlanıyor"):""}</span>
      </nav>
      {panel&&<div className="relative z-20 shrink-0 border-b border-[#344a5f] bg-[#1e3245] px-2 py-2 text-xs text-slate-100" data-cad-panel={panel}>
        {panel==="view"&&<div className="flex flex-wrap items-center gap-1.5">
          <span className="sr-only">Görünüm yönü</span>
          {VIEWS.map(v=><button key={v.label} type="button" className="rounded-md border border-[#58718a] bg-[#243a50] px-2 py-2 hover:bg-[#355673]" onClick={()=>chooseView(v.direction)}>{v.label}</button>)}
          <button className="rounded-md border border-[#58718a] px-2 py-2" aria-pressed={orthographic} onClick={()=>{setRenderRequested(false);setOrthographic(v=>!v);setPanel(null);}}>{orthographic?"Ortografik":"Perspektif"}</button>
        </div>}
        {panel==="style"&&<div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">Stil<select aria-label="Görünüm biçimi" className="rounded-md border border-[#58718a] bg-[#243a50] p-1.5" value={displayMode} onChange={e=>{setRenderRequested(false);setDisplay(e.target.value as DisplayMode);setPanel(null);}}>
            <option value="solid">Katı</option><option value="edges">Katı + kenar</option><option value="wire">Tel kafes (ağ)</option></select></label>
          <button className="rounded-md border border-[#58718a] px-2 py-2" aria-pressed={neutralFinish} onClick={()=>{setRenderRequested(false);setFinish(neutralFinish?"source":"neutral");}}>{neutralFinish?"Çelik görünümü":"Kaynak renkleri"}</button>
          <button className="rounded-md border border-[#58718a] px-2 py-2" onClick={()=>{setRenderRequested(false);setDarkScene(v=>!v);}}>{darkScene?"Açık sahne":"Koyu sahne"}</button>
          {separateAssembly&&<>
            <button className="rounded-md border border-[#58718a] px-2 py-2" aria-pressed={showLabels} onClick={()=>{setShowLabels(v=>!v);setPanel(null);}}>Parça adları {showLabels?"açık":"kapalı"}</button>
          </>}
        </div>}
        {panel==="explode"&&separateAssembly&&<div data-explosion-dial className="flex min-w-0 flex-wrap items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-1 rounded-md bg-[#142737] p-0.5">
            <button type="button" className="rounded px-1.5 py-2 text-[11px] aria-pressed:bg-[#305776]" aria-pressed={!activePartId} onClick={()=>setSpreadScope("all")}>Tümü</button>
            <button type="button" className="rounded px-1.5 py-2 text-[11px] aria-pressed:bg-[#305776] disabled:opacity-30" aria-pressed={Boolean(activePartId)} disabled={!selectedPartId} onClick={()=>setSpreadScope("part")}>Seçili</button>
          </div>
          <div className="h-10 w-10 shrink-0 cursor-grab touch-none select-none active:cursor-grabbing" title="Kadranı döndürün" aria-hidden="true"
            onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);dialDrag.current={pointer:e.pointerId,angle:dialAngle(e),value:spreadValue};}}
            onPointerMove={e=>{const drag=dialDrag.current;if(!drag||drag.pointer!==e.pointerId)return;const angle=dialAngle(e);const delta=Math.atan2(Math.sin(angle-drag.angle),Math.cos(angle-drag.angle));drag.angle=angle;drag.value=Math.max(0,Math.min(100,drag.value+delta*100/(2*Math.PI)));changeSpread(drag.value);}}
            onPointerUp={e=>{if(dialDrag.current?.pointer===e.pointerId){dialDrag.current=null;fitModel();}}}
            onPointerCancel={()=>{dialDrag.current=null;fitModel();}}>
          <svg viewBox="0 0 32 32" className="h-full w-full">
            <circle cx="16" cy="16" r="13" fill="none" stroke="#435b70" strokeWidth="3"/>
            <circle cx="16" cy="16" r="13" fill="none" stroke="#74b6ff" strokeWidth="3" strokeLinecap="round" strokeDasharray={String(spreadValue/100*81.68)+" 81.68"} transform="rotate(-90 16 16)"/>
            <text x="16" y="19" fontSize="9" fill="#fff" textAnchor="middle">{spreadValue}</text>
          </svg></div>
          <input type="range" min="0" max="100" step="1" value={spreadValue} aria-label={activePartId?"Seçili parçanın ayrılma miktarı":"Montajın ayrılma miktarı"} aria-valuetext={spreadValue+" yüzde"} className="min-w-[72px] flex-1 accent-[#74b6ff]" onChange={e=>changeSpread(Number(e.target.value))} onPointerUp={fitModel} onPointerCancel={fitModel} onKeyUp={e=>{if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","PageUp","PageDown"].includes(e.key))fitModel();}}/>
          {activePartId&&<button type="button" title="Seçili parçayı ortak kadrana döndür" aria-label="Parça ayarını sıfırla" className="rounded p-1.5 hover:bg-[#305776]" onClick={()=>{setExplosion(old=>resetPart(old,activePartId));fitModel();}}><CadIcon name="reset" className="h-4 w-4"/></button>}
          <button type="button" title="Montajı birleştir" aria-label="Tüm parçaları birleştir" className="rounded p-1.5 hover:bg-[#305776]" onClick={resetAssembly}><CadIcon name="collapse" className="h-4 w-4"/></button>
          <button type="button" title="Kadranı kapat" aria-label="Kadranı kapat" className="rounded p-1.5 hover:bg-[#305776]" onClick={()=>setPanel(null)}><CadIcon name="check" className="h-4 w-4"/></button>
        </div>}
        {panel==="more"&&<div className="flex flex-wrap items-center gap-2">
          <button className="rounded-md border border-[#58718a] px-2 py-2" onClick={()=>{void save("stl");setPanel(null);}}>STL indir</button>
          <button className="rounded-md border border-[#58718a] px-2 py-2" onClick={()=>{void save("obj");setPanel(null);}}>OBJ indir</button>
          <button className="rounded-md border border-[#58718a] px-2 py-2 disabled:opacity-50" disabled={!ready||(studioActive&&!adaptive.highQuality)} title={studioActive&&!adaptive.highQuality?"Görüntü sabitlenince PNG hazır olur":"PNG indir"} onClick={()=>{void screenshot();setPanel(null);}}>PNG indir</button>
          {serverAvailable&&!exploded&&<button className="rounded-md border border-[#58718a] px-2 py-2 disabled:opacity-50" disabled={rendering||(studioActive&&!adaptive.highQuality)} onClick={() => void serverRender()}>{rendering?"Render…":"Blender render"}</button>}
        </div>}
      </div>}
      {measuring&&<div className="shrink-0 border-b border-[#344a5f] bg-[#1e3245] px-2 py-1.5 text-xs text-slate-100">
        <div className="flex flex-wrap items-center gap-1.5">
          <select aria-label="Ölçüm türü" value={measureMode} className="min-w-0 flex-1 rounded border border-[#58718a] bg-[#243a50] p-1.5" onChange={e=>{setMeasureMode(e.target.value as MeasureMode);setPicks([]);setMeasureHint("");}}>
            <option value="distance">Nokta / köşe mesafesi</option><option value="edge">Kenar uzunluğu</option><option value="diameter">Çap / radyüs</option><option value="centers">Merkezler arası</option><option value="angle">Kenar açısı</option>
          </select>
          <select aria-label="Ölçü birimi" className="max-w-[110px] rounded border border-[#58718a] bg-[#243a50] p-1.5" value={measureUnit} onChange={e=>setUnitOverride(e.target.value as typeof measureUnit)}>
            <option value="model">Model birimi</option><option value="mm">mm (1:1)</option><option value="meter">m → mm</option><option value="inch">inç → mm</option>
          </select>
          <button className="rounded border border-[#58718a] px-2 py-1.5" onClick={()=>{setPicks([]);setMeasureHint("");}}>Sil</button>
        </div>
        <p className="mt-1 text-[10px] text-slate-300"><span>Ağ tabanlı · yaklaşık ölçüm · {picks.length}/{measureCount} · </span>{measureMode==="distance"?"İki köşe, kenar veya yüzey seçin.":measureMode==="edge"?"Geometrik kenar seçin.":measureMode==="angle"?"İki kenar seçin.":measureMode==="centers"?"İki dairesel kenar seçin.":"Delik veya dış çapın dairesel kenarını seçin."}</p>
      </div>}
      <div className="relative min-h-0 flex-1 overflow-hidden" data-cad-viewport>
        <CadOrientation ref={cube} onView={chooseView}/>
      <Canvas
        frameloop="demand"
        dpr={adaptive.dpr}
        gl={{ antialias: true, alpha: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace, powerPreference: "default" }}
        camera={{ position: [10, 10, 10], fov: 45 }}
      >
        {orthographic ? <OrthoView makeDefault position={[10,10,10]} /> : <PerspectiveView makeDefault position={[10,10,10]} fov={45} />}
        <React.Suspense fallback={<Html center><span className="whitespace-nowrap rounded bg-[#142737] px-3 py-2 text-xs text-slate-100">Model yükleniyor…</span></Html>}>
          <ModelScene
            studio={studioActive}
            displayMode={displayMode}
            darkScene={darkScene}
            neutralFinish={neutralFinish}
            explosion={explosion}
            separateAssembly={separateAssembly}
            showLabels={showLabels&&separateAssembly}
            reportOrientation={reportOrientation}
            viewRequest={viewRequest}
            highQuality={adaptive.highQuality}
            onStartMotion={startMotion}
            onCameraChange={adaptive.change}
            onEndMotion={adaptive.end}
            onViewportResize={adaptive.resize}
            bindCapture={bindCapture}
            tools={{
              source: bindScene,
              picks,
              measuring,
              mode:measureMode,
              reject:setMeasureHint,
              pick: (p) => {setMeasureHint("");setPicks(old=>old.length>=measureCount?[p]:[...old,p]);},
            }}
            onPopup={onPopup}
            direction={fitRequest.direction}
            onClear={onClear}
            assembly={assembly}
            fitMode={fitRequest.mode}
            fitSequence={fitRequest.sequence}
            hiddenOccurrenceIds={hiddenOccurrenceIds}
            isolatedOccurrenceId={isolatedOccurrenceId}
            modelUrl={viewer.modelUrl ?? ""}
            nodes={viewer.nodes}
            onSelectOccurrence={onSelectOccurrence}
            selectedOccurrenceIds={selectedOccurrenceIds}
          />
        </React.Suspense>
      </Canvas>
      </div>
      {(measuring&&(measureResult||measureHint)||message)&&<div className="shrink-0 border-t border-[#344a5f] bg-[#162638] px-2 py-1 text-[10px] text-slate-300" data-cad-status>
        {measuring&&measureResult&&<output className="block rounded bg-[#264762] px-2 py-1.5 text-xs font-semibold text-sky-100" aria-live="polite">{measureResult}</output>}
        {measuring&&measureHint&&<span role="status" className="block text-amber-200">{measureHint}</span>}
        {message&&<div className="flex items-center gap-1"><span role="status" className="flex-1 text-sky-100">{message}</span><button type="button" aria-label="Mesajı kapat" onClick={()=>setMessage("")}><CadIcon name="close" className="h-4 w-4"/></button></div>}
      </div>}
    </div>
  );
}
