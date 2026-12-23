import type { Feature } from "./history";
import type { Input, Result } from "../core-engine/run";
import { geometryOf } from "../core-engine/io/triangles";
import { classify } from "../core-engine/validators/origin_classifier";
function job<T>(input: Input, iges = false) {
  return new Promise<T>((resolve, reject) => {
    const worker = iges
      ? new Worker("/stellcad-engine/iges.js")
      : new Worker("/stellcad-engine/worker.js", { type: "module" });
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
export function display(
  name: string,
  result: Result,
  history: string[],
  generated = false,
) {
  const geometry = geometryOf(result);
  geometry.computeVertexNormals();
  return {
    source: result.bytes,
    generated,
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
      : /\.glb$/i.test(file.name)
        ? "glb"
        : /\.3mf$/i.test(file.name)
          ? "3mf"
          : null;
  if (!format) throw Error("STEP, STL, GLB veya 3MF seçin");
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
export function calculate(input: Input) {
  return job<Result>(input);
}
export async function iges(file: File) {
  if (file.size > 10485760) throw Error("10 MiB sınırı");
  const bytes = await job<Uint8Array>(
    { format: "stl", bytes: new Uint8Array(await file.arrayBuffer()) },
    true,
  );
  const r = await calculate({ format: "stl", bytes });
  r.reports.push("IGES → STL · üçgen ağ, hassas yüzeyler kaybolur");
  return display(file.name + ".stl", r, r.reports, true);
}
