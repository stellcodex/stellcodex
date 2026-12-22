import { OcctKernel } from "occt-wasm";
import init from "manifold-3d";
import { OCCT } from "./adapters/brep_adapter";
import { ManifoldAdapter } from "./adapters/mesh_adapter";
import { preview, type Kernel, type Command } from "./commands";
import type { Exchange } from "./io";
import { decode, type Triangles } from "./io/triangles";

export type Input = {
  bytes: Uint8Array;
  format: "step" | "stl" | "3mf";
  command?: Command;
};
async function processBody<T, F extends Input["format"]>(
  adapter: Kernel<T> &
    Exchange<T, NoInfer<F>> & {
      volume: (b: T) => number;
      triangles: (b: T) => Triangles;
    },
  format: F,
  bytes: Uint8Array,
  c?: Command,
) {
  function readOnly(t: Triangles, badge: string) {
    return {
      ...t,
      badge,
      format,
      bytes,
      reports: [] as string[],
      before: 0,
      after: 0,
      editable: false,
    };
  }
  let original: T;
  try {
    original = await adapter.read(bytes, format);
  } catch (e) {
    if (c || format === "step") throw e;
    return readOnly(decode(bytes, format as "stl" | "3mf"), "M");
  }
  const initial = adapter.inspect(original);
  if (!initial.validSolid || !initial.watertight || !initial.manifold) {
    if (c) throw Error("Kapalı, geçerli katı gerekli");
    return readOnly(adapter.triangles(original), adapter.mesh ? "M" : "SF");
  }
  const before = adapter.volume(original);
  const result = c
    ? await preview(adapter, c)
    : {
        body: original,
        check: initial,
        reports: [],
        badge: adapter.mesh ? "M" : "S",
      };
  const { check, body, reports, badge } = result;
  if (
    !check.validSolid ||
    !check.watertight ||
    !check.manifold ||
    check.freeEdges
  )
    throw Error("Sonuç kapalı değil");
  const after = adapter.volume(body);
  if (
    !Number.isFinite(before + after) ||
    after <= 0 ||
    ((c?.operation === "Pull" ||
      (c?.operation === "Extrude" && c.params.target)) &&
      after <= before + 1e-8) ||
    ((c?.operation === "Hole" || c?.operation === "Push") &&
      after >= before - 1e-8)
  )
    throw Error("Geçerli kesişim yok");
  return {
    editable: true,
    before,
    after,
    badge,
    reports,
    format,
    ...adapter.triangles(body),
    bytes: c ? await adapter.write(body, format) : bytes,
  };
}
// A dedicated worker owns one job, including all temporary native handles.
export async function run(input: Input) {
  const result = await execute(input);
  if (
    result.bytes.byteLength > 10 * 1024 * 1024 ||
    result.positions.byteLength + result.indices.byteLength > 24 * 1024 * 1024
  )
    throw Error("CAD çıktı sınırı aşıldı");
  return result;
}
async function execute({ format, bytes, command }: Input) {
  if (bytes.length > 10 * 1024 * 1024) throw Error("10 MB sınırı");
  if (format === "step") {
    const kernel = await OcctKernel.init();
    try {
      const adapter = new OCCT(kernel);
      const result = await processBody(adapter, format, bytes, command);
      if (!command) return result;
      // Picking and replay must reference the serialized shape used by the next job.
      if (result.bytes.length > 10 * 1024 * 1024) throw Error("STEP sınırı");
      const reopened = await processBody(adapter, format, result.bytes);
      if (
        !reopened.editable ||
        Math.abs(reopened.after - result.after) >
          Math.max(1e-5, result.after * 1e-6)
      )
        throw Error("STEP yeniden açma doğrulaması başarısız");
      return { ...reopened, before: result.before, reports: result.reports };
    } finally {
      kernel[Symbol.dispose]();
    }
  }
  const module = await init();
  module.setup();
  return processBody(new ManifoldAdapter(module), format, bytes, command);
}
export type Result = Awaited<ReturnType<typeof run>>;
