"use client";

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
} from "three";
import { buildFeatureTopology, pickFeature, distance, edgeAngle, type MeasureMode, type Pick as CadPick, type Topology } from "./cadMeasure";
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
  const distance = (1.08 * (size.length() || 1)) / (2 * Math.sin(halfAngle));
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
  if (cameraObject instanceof OrthographicCamera) {
    const viewBounds = new Box3();
    for (const x of [bounds.min.x,bounds.max.x])
      for (const y of [bounds.min.y,bounds.max.y])
        for (const z of [bounds.min.z,bounds.max.z])
          viewBounds.expandByPoint(new Vector3(x,y,z).applyMatrix4(cameraObject.matrixWorldInverse));
    const extent = viewBounds.getSize(new Vector3());
    cameraObject.zoom = 0.88 * Math.min(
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
          ? { color: material.color.clone(), emissive: material.emissive.clone(), intensity: material.emissiveIntensity }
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
            color: "#233c57",
            transparent: true,
            opacity: 0.45,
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
        renderScene.background = new Color(studio ? "#dce2ea" : "#edf2f7");
        gl.render(renderScene, camera);
        gl.domElement.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png");
      } catch (error) { reject(error); }
      finally { renderScene.background = previous; invalidate(); }
    }));
    return () => bindCapture(null);
  }, [bindCapture, studio, gl, camera, renderScene, invalidate]);

  const nodeNameToOccurrence = React.useMemo(
    () => buildNodeNameIndex(nodes),
    [nodes],
  );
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
          if (selected) {
            material.color.set("#409ff2");
            material.emissive.set("#0853a0");
            material.emissiveIntensity = 0.36;
          } else {
            material.color.copy(base.color);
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
    displayMode,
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
  }, [camera, fitMode, fitSequence, scene, selectedNodeNames, direction]);

  React.useEffect(() => {
    fitCameraToObjects(
      camera,
      controlsRef.current as OrbitControlsHandle | null,
      scene,
      undefined,
      viewRequest?.direction,
    );
  }, [camera, scene, viewRequest]);

  React.useEffect(() => {
    tools.source(scene);
    return () => {
      tools.source(null);
    };
  }, [scene, tools]);
  return (
    <>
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
  const [orthographic,setOrthographic] = React.useState(false);
  const [display,setDisplay] = React.useState<DisplayMode|null>(null);
  const [mode, setMode] = React.useState<"cad" | "adaptive" | null>(null);
  const studio = (mode ?? (fullscreen ? "adaptive" : "cad")) === "adaptive";
  const displayMode = display ?? (studio ? "solid" : "edges");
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
  React.useEffect(() => setMode(null), [fullscreen]);
  const [ready, setReady] = React.useState(false);
  const adaptive = useAdaptiveRender(studioActive, ready);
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
    if (!fileId || !serverAvailable || rendering || (studioActive && !adaptive.highQuality)) return;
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
    <div className="relative h-full min-h-0 overflow-hidden rounded-[12px] border border-[#eeeeee] bg-gradient-to-b from-slate-100 to-slate-200">
      <div className="absolute inset-x-2 top-2 z-10 flex w-fit max-w-[calc(100%-1rem)] flex-col gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-2 text-sm shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
            Yön
            <select aria-label="Görünüm yönü" className="max-w-[120px] rounded border bg-white px-1.5 py-1 text-sm" value="" onChange={e=>{
              const v=VIEWS.find(v=>v.label===e.target.value);
              if(v){setOrthographic(true);setViewRequest(old=>({direction:v.direction,sequence:(old?.sequence??0)+1}));}
            }}>
              <option value="">Yön seçin</option>{VIEWS.map(v=><option key={v.label}>{v.label}</option>)}
            </select>
          </label>
          <button className="rounded border px-2 py-1 text-xs" aria-pressed={orthographic} onClick={()=>{setOrthographic(v=>!v);}}>{orthographic?"Ortografik":"Perspektif"}</button>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
            Stil
            <select aria-label="Görünüm biçimi" className="rounded border bg-white px-1.5 py-1 text-sm" value={displayMode} onChange={e=>setDisplay(e.target.value as DisplayMode)}>
              <option value="solid">Katı</option><option value="edges">Katı + kenar</option><option value="wire">Tel kafes (ağ)</option>
            </select>
          </label>
          <button className="rounded border px-2 py-1 font-medium aria-pressed:bg-blue-100" aria-pressed={measuring} onClick={()=>{toggle(!measuring);setPicks([]);setMeasureHint("");}}>{measuring?"Ölçümü bitir":"Ölç"}</button>
          {!measuring && <>
            <button onClick={() => save("stl")}>STL indir</button>
            <button onClick={() => save("obj")}>OBJ indir</button>
            <button aria-pressed={studio} onClick={() => {setMode(studio ? "cad" : "adaptive");setDisplay(null);}}>{studio ? "Hızlı CAD" : "Adaptif render"}</button>
            <button disabled={!ready || (studioActive && !adaptive.highQuality)} title={studioActive && !adaptive.highQuality ? "Model sabitlenince kaliteli PNG hazır olur" : "PNG indir"} onClick={() => void screenshot()}>PNG indir</button>
            {serverAvailable && <button disabled={rendering || (studioActive && !adaptive.highQuality)} onClick={() => void serverRender()}>{rendering ? "Render…" : "Blender render"}</button>}
          </>}
        </div>
        {measuring && <div className="flex max-w-[620px] flex-col gap-1.5 border-t pt-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Ölçüm türü" value={measureMode} className="rounded border bg-white p-1" onChange={e=>{setMeasureMode(e.target.value as MeasureMode);setPicks([]);setMeasureHint("");}}>
              <option value="distance">Nokta / köşe mesafesi</option><option value="edge">Kenar uzunluğu</option><option value="diameter">Çap / radyüs</option><option value="centers">Merkezler arası</option><option value="angle">Kenar açısı</option>
            </select>
            <select aria-label="Ölçü birimi" className="rounded border bg-white p-1" value={measureUnit} onChange={e=>setUnitOverride(e.target.value as typeof measureUnit)}>
              <option value="model">Model birimi</option><option value="mm">mm (1 birim = 1 mm)</option><option value="meter">m → mm</option><option value="inch">inç → mm</option>
            </select>
            <button className="rounded border px-2 py-1" onClick={()=>{setPicks([]);setMeasureHint("");}}>Temizle</button>
          </div>
          <span className="text-xs text-slate-600">Ağ tabanlı · yaklaşık ölçüm{knownMillimeters?" · Yerel STEP: mm":""}</span>
          <span className="text-xs text-slate-600">{measureMode==="distance"?"İki köşe, kenar veya yüzey seçin.":measureMode==="edge"?"Düz geometrik kenar seçin.":measureMode==="angle"?"İki geometrik kenar seçin.":measureMode==="centers"?"İki dairesel kenar seçin.":"Delik veya dış çapın kapalı dairesel kenarını seçin."} ({picks.length}/{measureCount})</span>
          {measureResult && <output className="rounded bg-blue-50 p-2 font-semibold text-blue-900" aria-live="polite">{measureResult}</output>}
          {measureHint && <span role="status" className="text-xs text-amber-800">{measureHint}</span>}
        </div>}
        {studioActive && ready && <span className="text-xs text-slate-600" role="status" data-render-phase={adaptive.phase}>
          {adaptive.phase === "studio" ? "Stüdyo hazır" : adaptive.phase === "paused" ? "Beklemede" : adaptive.phase === "settling" ? "Kalite hazırlanıyor…" : "Hızlı görüntüleme"}
        </span>}
        {message && <span role="status" className="text-xs text-slate-600">{message}</span>}
      </div>
      <Canvas
        frameloop="demand"
        dpr={adaptive.dpr}
        gl={{ antialias: true, alpha: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace, powerPreference: "default" }}
        camera={{ position: [10, 10, 10], fov: 45 }}
      >
        {orthographic ? <OrthoView makeDefault position={[10,10,10]} /> : <PerspectiveView makeDefault position={[10,10,10]} fov={45} />}
        <React.Suspense fallback={<Html center>Loading model...</Html>}>
          <ModelScene
            studio={studioActive}
            displayMode={displayMode}
            viewRequest={viewRequest}
            highQuality={adaptive.highQuality}
            onStartMotion={adaptive.start}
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
            direction={direction}
            onClear={onClear}
            assembly={assembly}
            fitMode={fitMode}
            fitSequence={fitSequence}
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
  );
}
