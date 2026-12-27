"use client";

import * as React from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { downloadCopy } from "./FileTools";
import { Line, Html, OrbitControls } from "@react-three/drei";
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
  Vector3,
  Vector2,
  Raycaster,
  MOUSE,
  Matrix3,
} from "three";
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
  highQuality,
  onStartMotion,
  onCameraChange,
  onEndMotion,
  onViewportResize,
  bindCapture,
}: {
  studio: boolean;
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
      if (object.name === "__cad_edges") object.visible = !studio;
      if (object instanceof Mesh && object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const selected = selectedNodeNames.has(object.name);
        materials.forEach((material, index) => {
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
    studio,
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
      const hit = ray.intersectObjects(targets, false)[0];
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
  }, [camera, scene]);

  React.useEffect(() => {
    tools.source(scene);
    return () => {
      tools.source(null);
    };
  }, [scene, tools]);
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
  const [measuring, toggle] = React.useState(false),
    [points, set] = React.useState<Vector3[]>([]);
  const [mode, setMode] = React.useState<"cad" | "adaptive" | null>(null);
  const studio = (mode ?? (fullscreen ? "adaptive" : "cad")) === "adaptive";
  React.useEffect(() => setMode(null), [fullscreen]);
  const [ready, setReady] = React.useState(false);
  const adaptive = useAdaptiveRender(studio, ready);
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
    if (!capture.current || (studio && !adaptive.highQuality)) return;
    try { downloadCopy(await capture.current(), "stellcodex-render.png"); }
    catch { setMessage("Görüntü kaydedilemedi."); }
  }
  async function serverRender() {
    if (!fileId || !serverAvailable || rendering || (studio && !adaptive.highQuality)) return;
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
      <div className="absolute inset-x-2 top-2 z-10 flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center gap-3 rounded-lg border bg-white px-3 py-2 text-sm">
        <button
          onClick={() => {
            toggle(!measuring);
            set([]);
          }}
        >
          {measuring ? "Ölçümü bitir" : "Ölç"}
        </button>
        {measuring ? (
          <span>
            {points.length === 2
              ? points[0].distanceTo(points[1]).toFixed(3) + " model birimi"
              : "Yüzeyde iki nokta seçin"}
          </span>
        ) : (
          <>
            <button onClick={() => save("stl")}>STL indir</button>
            <button onClick={() => save("obj")}>OBJ indir</button>
            <button aria-pressed={studio} onClick={() => setMode(studio ? "cad" : "adaptive")}>{studio ? "Hızlı CAD" : "Adaptif render"}</button>
            <button disabled={!ready || (studio && !adaptive.highQuality)} title={studio && !adaptive.highQuality ? "Model sabitlenince kaliteli PNG hazır olur" : "PNG indir"} onClick={() => void screenshot()}>PNG indir</button>
            {serverAvailable && <button disabled={rendering || (studio && !adaptive.highQuality)} onClick={() => void serverRender()}>{rendering ? "Render…" : "Blender render"}</button>}
          </>
        )}
        {studio && ready && <span className="text-xs text-slate-600" role="status" data-render-phase={adaptive.phase}>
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
        <React.Suspense fallback={<Html center>Loading model...</Html>}>
          <ModelScene
            studio={studio}
            highQuality={adaptive.highQuality}
            onStartMotion={adaptive.start}
            onCameraChange={adaptive.change}
            onEndMotion={adaptive.end}
            onViewportResize={adaptive.resize}
            bindCapture={bindCapture}
            tools={{
              source: bindScene,
              points,
              measuring,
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
