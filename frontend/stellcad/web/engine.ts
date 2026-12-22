import type { Feature } from "./history";
import type { Input, Result } from "../core-engine/run";
import { geometryOf } from "../core-engine/io/triangles";
import { classify } from "../core-engine/validators/origin_classifier";
export function calculate(input: Input) {
  return new Promise<Result>((resolve, reject) => {
    const worker = new Worker("/stellcad-engine/worker.js", { type: "module" });
    const done = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      done();
      reject(Error("İşlem zaman aşımına uğradı"));
    }, 60000);
    worker.onmessageerror = worker.onerror = () => {
      done();
      reject(Error("CAD çekirdeği yüklenemedi"));
    };
    worker.onmessage = ({ data }) => {
      done();
      if (data.result) resolve(data.result);
      else reject(Error(data.error));
    };
    try {
      worker.postMessage(input);
    } catch (error) {
      done();
      reject(error);
    }
  });
}
export function display(name: string, result: Result, history: string[]) {
  const geometry = geometryOf(result);
  geometry.computeVertexNormals();
  return {
    source: result.bytes,
    features: [] as Feature[],
    name,
    geometry,
    ...classify(geometry),
    result,
    history,
  };
}
export type DocumentBody = ReturnType<typeof display>;
export async function openBody(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error("Dosya sınırı 10 MB");
  const format = /\.st(e)?p$/i.test(file.name)
    ? "step"
    : /\.stl$/i.test(file.name)
      ? "stl"
      : /\.3mf$/i.test(file.name)
        ? "3mf"
        : null;
  if (!format) throw Error("STEP, STL veya 3MF seçin");
  const result = await calculate({
    format,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  return display(file.name, result, ["İçe aktar · " + format.toUpperCase()]);
}
export function save(body: DocumentBody) {
  const link = document.createElement("a");
  link.download =
    body.name.replace(/\.[^.]+$/, "") + "-stellcad." + body.result.format;
  link.href = URL.createObjectURL(new Blob([body.result.bytes.slice().buffer]));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
