"use client";

import * as React from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { downloadCopy } from "./FileTools";
import { Line, Html, OrbitControls } from "@react-three/drei";
import {
  Box3,
  EdgesGeometry,
  LineSegments,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Vector3,
  Vector2,
  Raycaster,
  MOUSE,
  Matrix3,
  Plane,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

import { ErrorState } from "@/components/primitives/ErrorState";
import { EmptyState } from "@/components/primitives/EmptyState";
import type { ViewerModel, ViewerNodeRecord } from "@/lib/contracts/ui";
import { defaultUnit, drawingSvg, lengthLabel, sectionPlane, visiblePoint, type Section, type Unit } from "./inspectionMath";
import { drawingGeometry, measuredBounds, sceneBounds, selectionMeshes } from "./inspectionGeometry";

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

function belongsToNames(object: Object3D, names: Set<string>) {
  for (let node: Object3D | null = object; node; node = node.parent) if (names.has(node.name)) return true;
  return false;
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
    if (targetNames && targetNames.size > 0 && !belongsToNames(object, targetNames))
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

type Tools = {
  measuring: boolean;
  points: Vector3[];
  pick: (p: Vector3) => void;
  source: (object: Object3D | null) => void;
  clip: ReturnType<typeof sectionPlane> | null;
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
}: {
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
      const mat = Array.isArray(mesh.material)
        ? mesh.material[0]
        : mesh.material;
      if (!(mat instanceof MeshStandardMaterial)) continue;
      const material = mat.clone();
      mesh.material = material;
      mesh.userData.base = material.color.clone();
      material.metalness = 0.12;
      material.roughness = 0.56;
      if (edges) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = 1;
        material.polygonOffsetUnits = 1;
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
        if (o instanceof Mesh && o.userData.base) o.material.dispose();
      });
    },
    [scene],
  );
  const controlsRef = React.useRef<OrbitControlsImpl | null>(null);
  const { camera, size, gl, invalidate } = useThree();

  const clip = tools.clip;
  React.useEffect(() => {
    const previous = gl.clippingPlanes;
    gl.clippingPlanes = clip ? [new Plane(new Vector3(...clip.normal), clip.constant)] : [];
    invalidate();
    return () => { gl.clippingPlanes = previous; invalidate(); };
  }, [gl, clip, invalidate]);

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
      if (object instanceof Mesh && object.material) {
        const material = Array.isArray(object.material)
          ? object.material[0]
          : object.material;
        if (!(material instanceof MeshStandardMaterial)) return;
        const selected = belongsToNames(object, selectedNodeNames);
        if (selected) material.color.set("#409ff2");
        else if (object.userData.base)
          material.color.copy(object.userData.base);
        material.emissive.set(selected ? "#0853a0" : "#000000");
        material.emissiveIntensity = selected ? 0.36 : 0;
      }
    });
  }, [
    hiddenNodeNames,
    isolatedNodeNames,
    nodeNameToOccurrence,
    scene,
    selectedNodeNames,
  ]);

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
      const hit = ray.intersectObjects(targets, false).find(h => visiblePoint(h.point.toArray(), tools.clip));
      if (tools.measuring && first.button === 0) {
        if (hit) tools.pick(hit.point.clone());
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
    );
  }, [camera, scene, size.width, size.height]);

  const reportScene = tools.source;
  React.useEffect(() => {
    reportScene(scene);
    return () => reportScene(null);
  }, [scene, reportScene]);
  return (
    <>
      {tools.points.length === 2 && (
        <Line
          points={tools.points}
          color="#ef4444"
          lineWidth={3}
          depthTest={false}
          renderOrder={100}
        />
      )}
      {tools.points.map((p, i) => (
        <Html key={i} position={p} center style={{ pointerEvents: "none" }}>
          <span className="rounded-full bg-red-600 px-1 text-white">
            {i + 1}
          </span>
        </Html>
      ))}
      <hemisphereLight args={["#f4f8ff", "#bcc6d1", 1.55]} />
      <directionalLight intensity={2.1} position={[4, 9, 6]} />
      <directionalLight intensity={1.15} position={[-6, 2, -4]} />
      <primitive object={scene} />
      <OrbitControls
        ref={controlsRef}
        mouseButtons={buttons}
        enableDamping={false}
      />
    </>
  );
}

export interface ViewerCanvasProps {
  assembly?: Object3D;
  directGeometry?: boolean;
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
  assembly,
  directGeometry = false,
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
  const [measuring, toggle] = React.useState(false),
    [points, set] = React.useState<Vector3[]>([]);
  const source = React.useRef<Object3D | null>(null);
  const [scene, setScene] = React.useState<Object3D | null>(null);
  const [section, setSection] = React.useState<Section | null>(null);
  const [unit, setUnit] = React.useState<Unit>(() => defaultUnit(viewer.file.originalName, directGeometry));
  const [notice, setNotice] = React.useState("");
  const [drawingBusy, setDrawingBusy] = React.useState(false);
  const bindScene = React.useCallback((o: Object3D | null) => {
    source.current = o;
    setScene(o);
    set([]);
  }, []);
  React.useEffect(() => {
    setUnit(defaultUnit(viewer.file.originalName, directGeometry));
    setSection(null);
    setNotice("");
  }, [viewer.file.originalName, directGeometry]);
  const fullBounds = React.useMemo(() => scene ? sceneBounds(scene) : null, [scene]);
  const clip = React.useMemo(() => section && fullBounds ? sectionPlane(fullBounds, section) : null, [fullBounds, section]);
  const selectedId = selectedOccurrenceIds.length === 1 ? selectedOccurrenceIds[0] : "";
  const selectedMeshes = React.useMemo(() => scene ? selectionMeshes(scene, viewer.nodes, selectedId) : [], [scene, viewer.nodes, selectedId]);
  const bounds = React.useMemo(() => measuredBounds(selectedMeshes), [selectedMeshes]);
  const label = flattenNodes(viewer.nodes).find(n => n.occurrenceId === selectedId)?.label ?? "";
  const currentSelection = React.useRef({ id: selectedId, unit });
  currentSelection.current = { id: selectedId, unit };
  const isCurrent = () => source.current === scene && currentSelection.current.id === selectedId && currentSelection.current.unit === unit;
  function changeSection(value: Section | null) {
    setSection(value);
    set([]);
  }
  async function downloadDrawing(ext: "svg" | "png") {
    if (drawingBusy || !bounds || !scene || !isCurrent() || !selectedId) return;
    setDrawingBusy(true);
    setNotice("");
    try {
      const { bounds, segments, silhouettes } = drawingGeometry(selectedMeshes);
      const svg = drawingSvg(label, bounds, segments, unit, silhouettes);
      const file = (label || "parca").replace(/[^\p{L}\p{N}_.-]+/gu, "_").slice(0, 80) + "-olculu";
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      if (ext === "svg") downloadCopy(blob, file + ".svg");
      else {
        const url = URL.createObjectURL(blob);
        try {
          const image = new Image();
          await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject; image.src = url; });
          if (!isCurrent()) throw new Error("Seçim veya model değişti; yeniden deneyin.");
          const canvas = document.createElement("canvas");
          canvas.width = 2400; canvas.height = 1320;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Resim oluşturulamadı.");
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
          if (!png || !isCurrent()) throw new Error("Resim oluşturulamadı veya model değişti.");
          downloadCopy(png, file + ".png");
        } finally { URL.revokeObjectURL(url); }
      }
      setNotice("Seçili parçanın üç görünüşlü dış ölçü çıktısı hazırlandı.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Ölçülü resim oluşturulamadı.");
    } finally { setDrawingBusy(false); }
  }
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
      <div className="absolute left-2 right-2 top-2 z-10 max-h-[45%] w-fit max-w-[calc(100%-1rem)] overflow-auto rounded-lg border bg-white px-3 py-2 text-sm shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="rounded border px-2 py-1 aria-pressed:bg-blue-100" aria-pressed={measuring} onClick={() => { toggle(!measuring); set([]); }}>
            {measuring ? "Ölçümü bitir" : "Ölç"}
          </button>
          <button type="button" className="rounded border px-2 py-1 aria-pressed:bg-blue-100 disabled:opacity-50" aria-pressed={section !== null} disabled={!fullBounds} onClick={() => changeSection(section ? null : { axis: "x", percent: 50, reversed: false })}>
            Kesit
          </button>
          <label className="flex items-center gap-1">Birim
            <select aria-label="Model birimi" className="max-w-40 rounded border px-1 py-1" value={unit} onChange={e => setUnit(e.target.value as Unit)}>
              <option value="native">Model birimi</option>
              <option value="mm">1 birim = 1 mm</option>
              <option value="cm">1 birim = 1 cm</option>
              <option value="m">1 birim = 1 m</option>
              <option value="inch">1 birim = 1 inç</option>
            </select>
          </label>
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={!bounds || drawingBusy} onClick={() => void downloadDrawing("png")}>Ölçülü resim (PNG)</button>
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={!bounds || drawingBusy} onClick={() => void downloadDrawing("svg")}>SVG</button>
          <button type="button" className="px-1" onClick={() => void save("stl")}>STL indir</button>
          <button type="button" className="px-1" onClick={() => void save("obj")}>OBJ indir</button>
        </div>
        {measuring && (
          <p className="mt-1 text-blue-800" role="status">{points.length === 2 ? "Mesafe: " + lengthLabel(points[0].distanceTo(points[1]), unit) : "Görünür yüzeyde iki nokta seçin."}</p>
        )}
        {section && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label>Kesit ekseni <select aria-label="Kesit ekseni" className="rounded border px-1" value={section.axis} onChange={e => changeSection({ ...section, axis: e.target.value as Section["axis"] })}>
              <option value="x">X · YZ</option><option value="y">Y · XZ</option><option value="z">Z · XY</option>
            </select></label>
            <label className="flex items-center gap-1">Konum <input aria-label="Kesit konumu" type="range" min={0} max={100} value={section.percent} onChange={e => changeSection({ ...section, percent: Number(e.target.value) })} /> {section.percent}%</label>
            <button type="button" className="rounded border px-2 py-1" aria-pressed={section.reversed} onClick={() => changeSection({ ...section, reversed: !section.reversed })}>Ters yön</button>
            <span className="text-xs text-slate-600">Görsel kesit; kesit yüzeyi dolgu içermez.</span>
          </div>
        )}
        {bounds ? (
          <p className="mt-1 text-xs text-slate-700" role="status">{["X","Y","Z"].map((axis,i) => axis + ": " + lengthLabel(bounds.max[i] - bounds.min[i], unit)).join(" · ")} · Dış ölçüler (tam parça)</p>
        ) : <p className="mt-1 text-xs text-slate-600">Ölçülü çıktı için ağaçtan ölçülebilir tek bir parça seçin.</p>}
        {notice && <p className="mt-1 text-xs" role="status">{notice}</p>}
      </div>
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true }}
        camera={{ position: [10, 10, 10], fov: 45 }}
      >
        <React.Suspense fallback={<Html center>Loading model...</Html>}>
          <ModelScene
            tools={{
              source: bindScene,
              points,
              measuring,
              clip,
              pick: (p) => set((old) => (old.length === 1 ? [old[0], p] : [p])),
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
