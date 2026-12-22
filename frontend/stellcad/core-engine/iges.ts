import { Matrix4 } from "three";
import { Assembly } from "./io/assembly";
import { encode } from "./io/triangles";
declare function importScripts(url: string): void;
declare function occtimportjs(): Promise<{
  ReadIgesFile(
    bytes: Uint8Array,
    options: null,
  ): {
    success: boolean;
    meshes: {
      attributes: { position: { array: number[] } };
      index: { array: number[] };
    }[];
  };
}>;
importScripts("/stellcad-engine/occt-import-js.js");
self.onmessage = async ({ data }) => {
  try {
    const api = await occtimportjs();
    const model = api.ReadIgesFile(data.bytes, null);
    if (!model.success) throw Error();
    const a = new Assembly();
    for (const m of model.meshes)
      a.add(
        {
          positions: new Float32Array(m.attributes.position.array),
          indices: new Uint32Array(m.index.array),
        },
        new Matrix4(),
        1,
      );
    const bytes = encode(a.finish(), "stl");
    if (bytes.length > 10485760) throw Error();
    self.postMessage({ result: bytes }, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage({ error: "IGES üçgen ağı okunamadı" });
  }
};
