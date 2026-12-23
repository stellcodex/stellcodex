import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import { classify } from "../validators/origin_classifier";
type Reader = {
  ReadStepFile: (
    data: Uint8Array,
    options: null,
  ) => {
    success: boolean;
    meshes: {
      attributes: { position: { array: number[] } };
      index: { array: number[] };
    }[];
  };
};
let reader: Promise<Reader> | undefined;
function loadReader() {
  return (reader ??= new Promise<Reader>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/occt/occt-import-js.js";
    script.onerror = () => reject(Error("OCCT yüklenemedi"));
    script.onload = () =>
      resolve(
        (window as Window & { occtimportjs?: () => Promise<Reader> })
          .occtimportjs!(),
      );
    document.head.append(script);
  }).catch((e) => {
    reader = undefined;
    throw e;
  }));
}
export async function readPreview(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error("Önizleme sınırı 10 MB");
  const bytes = await file.arrayBuffer();
  const parts: BufferGeometry[] = [];
  function append(g: BufferGeometry) {
    const part = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(part.attributes))
      if (name !== "position") part.deleteAttribute(name);
    parts.push(part);
  }
  if (/\.stl$/i.test(file.name)) append(new STLLoader().parse(bytes));
  else if (/\.3mf$/i.test(file.name)) {
    const group = new ThreeMFLoader().parse(bytes);
    group.updateMatrixWorld();
    group.traverse((o) => {
      if (o instanceof Mesh)
        append(o.geometry.clone().applyMatrix4(o.matrixWorld));
    });
  } else if (/\.st(e)?p$/i.test(file.name)) {
    const result = (await loadReader()).ReadStepFile(
      new Uint8Array(bytes),
      null,
    );
    if (result.success)
      for (const part of result.meshes) {
        append(
          new BufferGeometry()
            .setAttribute(
              "position",
              new Float32BufferAttribute(part.attributes.position.array, 3),
            )
            .setIndex(part.index.array),
        );
      }
  }
  if (!parts.length) throw Error("Model okunamadı");
  const geometry = mergeGeometries(parts);
  geometry.computeVertexNormals();
  return { geometry, name: file.name, ...classify(geometry) };
}
export type Preview = Awaited<ReturnType<typeof readPreview>>;
