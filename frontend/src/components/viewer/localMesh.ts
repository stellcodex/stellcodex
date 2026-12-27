import {
  Group,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  DoubleSide,
} from "three";
import type { ViewerNodeRecord } from "@/lib/contracts/ui";

export async function localMesh(
  id: string,
  name: string,
  signal: AbortSignal,
  localUrl?: string,
) {
  const res = await fetch(
    localUrl || "/api/v1/files/" + encodeURIComponent(id) + "/content",
    { signal },
  );
  if (!res.ok) throw Error();
  const data = await res.arrayBuffer();
  if (/\.sld(prt|asm)$/i.test(name)) {
    const { solidFile } = await import("./solidFile");
    return solidFile(data, name.slice(-6).toUpperCase(), signal);
  }
  return parseMesh(data, name);
}

export async function parseMesh(data: ArrayBuffer, name: string) {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith("data:") || url.startsWith("blob:")) return url;
    // 3DS stores texture filenames separately. Keep geometry without fetching
    // external paths supplied by the file. White preserves the diffuse colour.
    if (/\.3ds$/i.test(name)) {
      return "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=";
    }
    throw Error("Harici kaynak");
  });
  const scene = new Group();
  switch (name.split(".").pop()?.toLowerCase()) {
    case "stl": {
      const { STLLoader } =
        await import("three/examples/jsm/loaders/STLLoader.js");
      scene.add(
        new Mesh(
          new STLLoader(manager).parse(data),
          new MeshStandardMaterial({ side: DoubleSide }),
        ),
      );
      break;
    }
    case "obj": {
      const { OBJLoader } =
        await import("three/examples/jsm/loaders/OBJLoader.js");
      scene.add(new OBJLoader(manager).parse(new TextDecoder().decode(data)));
      break;
    }
    case "vtk": {
      // Three reads a fixed 250-byte header even for smaller ASCII POLYDATA files.
      if (
        data.byteLength < 250 &&
        new TextDecoder().decode(data).split("\n")[2]?.trim() === "ASCII"
      ) {
        const padded = new Uint8Array(250).fill(32);
        padded.set(new Uint8Array(data));
        data = padded.buffer;
      }
      const { VTKLoader } =
        await import("three/examples/jsm/loaders/VTKLoader.js");
      scene.add(
        new Mesh(
          new VTKLoader(manager).parse(data, ""),
          new MeshStandardMaterial({ side: DoubleSide }),
        ),
      );
      break;
    }
    case "wrl": {
      const { VRMLLoader } =
        await import("three/examples/jsm/loaders/VRMLLoader.js");
      scene.add(
        new VRMLLoader(manager).parse(new TextDecoder().decode(data), ""),
      );
      break;
    }
    case "dae": {
      const { ColladaLoader } =
        await import("three/examples/jsm/loaders/ColladaLoader.js");
      scene.add(
        new ColladaLoader(manager).parse(new TextDecoder().decode(data), "")
          .scene,
      );
      break;
    }
    case "ply": {
      const { PLYLoader } =
        await import("three/examples/jsm/loaders/PLYLoader.js");
      const g = new PLYLoader(manager).parse(data);
      if (!g.index) throw Error();
      g.computeVertexNormals();
      scene.add(
        new Mesh(
          g,
          new MeshStandardMaterial({
            side: DoubleSide,
            vertexColors: !!g.attributes.color,
          }),
        ),
      );
      break;
    }
    case "3mf": {
      const { ThreeMFLoader } =
        await import("three/examples/jsm/loaders/3MFLoader.js");
      scene.add(new ThreeMFLoader(manager).parse(data));
      break;
    }
    case "amf": {
      const { AMFLoader } =
        await import("three/examples/jsm/loaders/AMFLoader.js");
      scene.add(new AMFLoader(manager).parse(data));
      break;
    }
    case "fbx": {
      const { FBXLoader } =
        await import("three/examples/jsm/loaders/FBXLoader.js");
      scene.add(new FBXLoader(manager).parse(data, ""));
      break;
    }
    case "3ds": {
      const { TDSLoader } =
        await import("three/examples/jsm/loaders/TDSLoader.js");
      scene.add(new TDSLoader(manager).parse(data, ""));
      break;
    }
    default: {
      const { GLTFLoader } =
        await import("three/examples/jsm/loaders/GLTFLoader.js");
      scene.add((await new GLTFLoader(manager).parseAsync(data, "")).scene);
    }
  }
  const nodes: ViewerNodeRecord[] = [];
  const paths: {id: string; name: string}[][] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh) || !o.geometry.attributes.position?.count) return;
    // 3MF can omit normals and rely on the loader material's flat shading.
    const noNormals = !o.geometry.attributes.normal;
    if (noNormals) o.geometry.computeVertexNormals();
    const label = o.name || o.parent?.name || name;
    const path: {id: string; name: string}[] = [];
    for (let parent = o.parent; parent && parent !== scene; parent = parent.parent) {
      if (parent.name.trim()) path.unshift({ id: parent.uuid, name: parent.name });
    }
    paths.push(path);
    const id = "mesh_" + nodes.length;
    o.name = id;
    if (
      !Array.isArray(o.material) &&
      !(o.material instanceof MeshStandardMaterial)
    ) {
      o.material = new MeshStandardMaterial({
        color: o.material.color,
        map: o.material.map,
        flatShading: noNormals || !!o.material.flatShading,
        vertexColors: !!o.material.vertexColors,
        side: DoubleSide,
      });
    }
    nodes.push({
      id,
      partId: id,
      occurrenceId: id,
      label,
      kind: "part",
      partCount: 1,
      gltfNodes: [id],
      children: [],
    });
  });
  if (!nodes.length) throw Error();
  return { scene, nodes, paths, skipped: 0 };
}
