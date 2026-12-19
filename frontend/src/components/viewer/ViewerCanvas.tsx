"use client";

import * as React from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { Box3, Color, Mesh, MeshStandardMaterial, Object3D, Plane, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

import { ErrorState } from "@/components/primitives/ErrorState";
import { EmptyState } from "@/components/primitives/EmptyState";
import type { ViewerModel, ViewerNodeRecord } from "@/lib/contracts/ui";
import { sectionCoordinate, stepZoomDistance, type SectionAxis } from "@/lib/viewer/controls";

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

interface OrbitControlsHandle {
  target: Vector3;
  update: () => void;
}

type Dimensions = readonly [number, number, number];

function fitCameraToObjects(cameraObject: Object3D, controls: OrbitControlsHandle | null, root: Object3D, targetNames?: Set<string>) {
  const bounds = new Box3();
  root.traverse((object) => {
    if (targetNames && targetNames.size > 0 && !targetNames.has(object.name)) return;
    if (!object.visible) return;
    bounds.expandByObject(object);
  });
  if (bounds.isEmpty()) return;
  const size = new Vector3();
  const center = new Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);
  const maxDimension = Math.max(size.x, size.y, size.z) || 1;
  cameraObject.position.set(center.x + maxDimension * 1.4, center.y + maxDimension * 1.4, center.z + maxDimension * 1.4);
  if ("near" in cameraObject) {
    const camera = cameraObject as Object3D & {
      near: number;
      far: number;
      updateProjectionMatrix: () => void;
    };
    camera.near = maxDimension / 100;
    camera.far = maxDimension * 100;
    camera.updateProjectionMatrix();
  }
  controls?.target.copy(center);
  controls?.update();
}

function ModelScene({
  nodes,
  onSelectOccurrence,
  selectedOccurrenceIds,
  hiddenOccurrenceIds,
  isolatedOccurrenceId,
  modelUrl,
  fitSequence,
  fitMode,
  zoomRequest,
  section,
  onMeasure,
}: {
  nodes: ViewerNodeRecord[];
  onSelectOccurrence: (occurrenceId: string) => void;
  selectedOccurrenceIds: string[];
  hiddenOccurrenceIds: string[];
  isolatedOccurrenceId: string | null;
  modelUrl: string;
  fitSequence: number;
  fitMode: "model" | "selection" | "reset" | null;
  zoomRequest: { direction: "in" | "out" } | null;
  section: { enabled: boolean; axis: SectionAxis; position: number };
  onMeasure?: (modelUrl: string, dimensions: Dimensions | null) => void;
}) {
  const gltf = useLoader(GLTFLoader, modelUrl);
  const scene = React.useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const controlsRef = React.useRef<OrbitControlsImpl | null>(null);
  const { camera, gl } = useThree();
  const bounds = React.useMemo(() => new Box3().setFromObject(scene), [scene]);
  const span = React.useMemo(() => bounds.getSize(new Vector3()).length() || 1, [bounds]);

  React.useEffect(() => {
    if (!onMeasure) return;
    const box = new Box3().setFromObject(scene, true);
    const { x, y, z } = box.getSize(new Vector3());
    const dimensions: Dimensions = [x * 1000, y * 1000, z * 1000];
    onMeasure(modelUrl, !box.isEmpty() && dimensions.every(Number.isFinite) ? dimensions : null);
  }, [modelUrl, onMeasure, scene]);

  const nodeNameToOccurrence = React.useMemo(() => buildNodeNameIndex(nodes), [nodes]);
  const selectedNodeNames = React.useMemo(() => collectNodeNames(nodes, selectedOccurrenceIds), [nodes, selectedOccurrenceIds]);
  const hiddenNodeNames = React.useMemo(() => collectNodeNames(nodes, hiddenOccurrenceIds), [hiddenOccurrenceIds, nodes]);
  const isolatedNodeNames = React.useMemo(
    () => (isolatedOccurrenceId ? collectNodeNames(nodes, [isolatedOccurrenceId]) : null),
    [isolatedOccurrenceId, nodes],
  );

  React.useEffect(() => {
    scene.traverse((object) => {
      if (hiddenNodeNames.has(object.name)) {
        object.visible = false;
        return;
      }
      if (isolatedNodeNames && isolatedNodeNames.size > 0 && nodeNameToOccurrence.has(object.name) && !isolatedNodeNames.has(object.name)) {
        object.visible = false;
        return;
      }
      object.visible = true;
      if (object instanceof Mesh && object.material) {
        const material = Array.isArray(object.material) ? object.material[0] : object.material;
        if (!(material instanceof MeshStandardMaterial)) return;
        material.color.copy(selectedNodeNames.has(object.name) ? new Color("#111111") : new Color("#cfcfcf"));
        material.emissive.copy(selectedNodeNames.has(object.name) ? new Color("#1f1f1f") : new Color("#000000"));
        material.emissiveIntensity = selectedNodeNames.has(object.name) ? 0.12 : 0;
        material.metalness = 0.1;
        material.roughness = 0.8;
      }
    });
  }, [hiddenNodeNames, isolatedNodeNames, nodeNameToOccurrence, scene, selectedNodeNames]);

  React.useEffect(() => {
    if (!fitMode) return;
    const targetNames = fitMode === "selection" ? selectedNodeNames : undefined;
    fitCameraToObjects(camera, controlsRef.current as OrbitControlsHandle | null, scene, targetNames);
  }, [camera, fitMode, fitSequence, scene, selectedNodeNames]);

  React.useEffect(() => {
    fitCameraToObjects(camera, controlsRef.current as OrbitControlsHandle | null, scene);
  }, [camera, scene]);

  React.useEffect(() => {
    if (!zoomRequest || !controlsRef.current) return;
    const controls = controlsRef.current;
    const offset = camera.position.clone().sub(controls.target);
    const current = offset.length();
    if (current <= 0) return;
    offset.setLength(stepZoomDistance(current, span, zoomRequest.direction));
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }, [camera, span, zoomRequest]);

  React.useEffect(() => {
    if (!section.enabled || bounds.isEmpty()) return;
    const previous = gl.clippingPlanes;
    const axis = section.axis;
    const normal = new Vector3(axis === "x" ? 1 : 0, axis === "y" ? 1 : 0, axis === "z" ? 1 : 0);
    const coordinate = sectionCoordinate(bounds.min[axis], bounds.max[axis], section.position);
    gl.clippingPlanes = [new Plane(normal, -coordinate)];
    return () => { gl.clippingPlanes = previous; };
  }, [bounds, gl, section]);

  return (
    <>
      <ambientLight intensity={0.9} />
      <directionalLight intensity={1.2} position={[6, 8, 6]} />
      <directionalLight intensity={0.4} position={[-6, 4, -4]} />
      <primitive
        object={scene}
        onClick={(event) => {
          event.stopPropagation();
          const clickedName = event.object.name;
          const occurrenceId = nodeNameToOccurrence.get(clickedName);
          if (occurrenceId) onSelectOccurrence(occurrenceId);
        }}
      />
      <OrbitControls enableZoom minDistance={span * 0.03} maxDistance={span * 20} ref={controlsRef} />
      {section.enabled ? null : <gridHelper args={[200, 20, "#d6d6d6", "#ececec"]} />}
    </>
  );
}

export interface ViewerCanvasProps {
  onFitModel?: () => void;
  onFitSelection?: () => void;
  onResetView?: () => void;
  viewer: ViewerModel;
  selectedOccurrenceIds: string[];
  hiddenOccurrenceIds: string[];
  isolatedOccurrenceId: string | null;
  onSelectOccurrence: (occurrenceId: string) => void;
  fitMode: "model" | "selection" | "reset" | null;
  fitSequence: number;
}

export function ViewerCanvas({
  fitMode,
  fitSequence,
  hiddenOccurrenceIds,
  isolatedOccurrenceId,
  onFitModel,
  onFitSelection,
  onResetView,
  onSelectOccurrence,
  selectedOccurrenceIds,
  viewer,
}: ViewerCanvasProps) {
  const [zoomRequest, setZoomRequest] = React.useState<{ direction: "in" | "out" } | null>(null);
  const [section, setSection] = React.useState({ enabled: false, axis: "z" as SectionAxis, position: 50 });
  const [showDimensions, setShowDimensions] = React.useState(false);
  const [measurement, setMeasurement] = React.useState<{ modelUrl: string; dimensions: Dimensions | null } | null>(null);
  const handleMeasurement = React.useCallback((modelUrl: string, dimensions: Dimensions | null) => {
    setMeasurement({ modelUrl, dimensions });
  }, []);
  const currentMeasurement = measurement?.modelUrl === viewer.modelUrl ? measurement : null;

  if (viewer.state === "failed") {
    return <ErrorState description={viewer.stateMessage} title="Viewer failed" />;
  }

  if (viewer.state === "metadata_missing") {
    return <ErrorState description={viewer.stateMessage} title="Viewer fail-closed" />;
  }

  if (viewer.state === "processing") {
    return <EmptyState description={viewer.stateMessage} title="Processing" />;
  }

  if (viewer.file.kind !== "3d") {
    return (
      <div className="h-full min-h-[480px] overflow-hidden rounded-[12px] border border-[#eeeeee] bg-white">
        {viewer.contentUrl ? (
          <iframe className="h-full min-h-[480px] w-full border-0" src={viewer.contentUrl} title={viewer.file.originalName} />
        ) : (
          <EmptyState description="No preview or content URL is available for this file." title="Preview unavailable" />
        )}
      </div>
    );
  }

  if (!viewer.modelUrl) {
    return <ErrorState description="GLTF content is missing for this viewer session." title="Model unavailable" />;
  }

  return (
    <div className="viewer-canvas-frame flex h-full min-h-[330px] flex-col xl:min-h-0 overflow-hidden rounded-[12px] border border-[#eeeeee] bg-white">
      <div aria-label="3D view controls" role="group" className="viewer-controls flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white p-2 sm:gap-1.5">
        <button aria-label="Zoom in" className="min-h-11 min-w-11 rounded-lg border border-slate-200 bg-slate-50 px-2 text-base font-semibold hover:bg-sky-50" onClick={() => setZoomRequest({ direction: "in" })} type="button">+</button>
        <button aria-label="Zoom out" className="min-h-11 min-w-11 rounded-lg border border-slate-200 bg-slate-50 px-2 text-base font-semibold hover:bg-sky-50" onClick={() => setZoomRequest({ direction: "out" })} type="button">−</button>
        {onFitModel ? <button className="min-h-11 rounded-lg border border-slate-200 px-2.5 text-sm" onClick={onFitModel} type="button">Fit</button> : null}
        <button aria-pressed={section.enabled} className={`min-h-11 rounded-lg border px-2.5 text-sm ${section.enabled ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200"}`} onClick={() => setSection((value) => ({ ...value, enabled: !value.enabled }))} type="button">Section</button>
        <button aria-pressed={showDimensions} className="min-h-11 rounded-lg border border-slate-200 px-2.5 text-sm aria-pressed:bg-blue-50" onClick={() => setShowDimensions((visible) => !visible)} type="button">Dimensions</button>
        {onFitSelection ? <button className="min-h-11 rounded-lg border border-slate-200 px-2.5 text-sm" onClick={onFitSelection} type="button">Fit selection</button> : null}
        {onResetView ? <button aria-label="Reset view" title="Reset view" className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-sky-50" onClick={() => { setSection({ enabled: false, axis: "z", position: 50 }); onResetView(); }} type="button"><svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11a9 9 0 1 1 2.2 7M3 5v6h6" /></svg></button> : null}
        {section.enabled ? (
          <div className="viewer-section-settings flex w-full flex-wrap items-center gap-2">
            <select aria-label="Section axis" className="min-h-11 rounded-lg border px-2" value={section.axis} onChange={(event) => setSection((value) => ({ ...value, axis: event.target.value as SectionAxis }))}>
              <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
            </select>
            <input aria-label="Section position" className="min-h-11 min-w-0 flex-1" max={100} min={0} onChange={(event) => setSection((value) => ({ ...value, position: Number(event.target.value) }))} type="range" value={section.position} />
          </div>
        ) : null}
        {showDimensions ? (
          <output aria-label="Model dimensions" className="w-full text-sm tabular-nums">
            {currentMeasurement?.dimensions
              ? `X × Y × Z: ${currentMeasurement.dimensions.map((value) => value.toLocaleString(undefined, { maximumFractionDigits: 3 })).join(" × ")} mm`
              : currentMeasurement ? "Model dimensions unavailable" : "Measuring model…"}
          </output>
        ) : null}
      </div>
      <div className="viewer-canvas-preview min-h-[clamp(240px,43svh,460px)] flex-1 bg-slate-50 md:min-h-[280px] xl:min-h-0">
      <Canvas camera={{ position: [10, 10, 10], fov: 45 }} fallback={<ErrorState description="Try a browser with WebGL enabled." title="3D graphics unavailable" />} style={{ touchAction: "none" }}>
        <React.Suspense fallback={<Html center>Loading model...</Html>}>
          <ModelScene
            fitMode={fitMode}
            fitSequence={fitSequence}
            hiddenOccurrenceIds={hiddenOccurrenceIds}
            isolatedOccurrenceId={isolatedOccurrenceId}
            modelUrl={viewer.modelUrl}
            nodes={viewer.nodes}
            onMeasure={showDimensions ? handleMeasurement : undefined}
            onSelectOccurrence={onSelectOccurrence}
            selectedOccurrenceIds={selectedOccurrenceIds}
            section={section}
            zoomRequest={zoomRequest}
          />
        </React.Suspense>
      </Canvas>
      </div>
    </div>
  );
}
