import { sketchBody } from "./commands/sketch";
import { OcctKernel } from "occt-wasm";
import init from "manifold-3d";
import { OCCT } from "./adapters/brep_adapter";
import { ManifoldAdapter } from "./adapters/mesh_adapter";
import { preview, type Kernel, type Command } from "./commands";
import type { Exchange } from "./io";
import { encode, decode, type Triangles } from "./io/triangles";

export type Input = {
  bytes: Uint8Array;
  format: "step" | "stl" | "3mf" | "glb";
  command?: Command;
  convert?: "repair" | "exchange";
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
    return readOnly(decode(bytes, format as "stl" | "3mf" | "glb"), "M");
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
async function execute({ format, bytes, command, convert }: Input) {
  if (bytes.length > 10 * 1024 * 1024) throw Error("10 MB sınırı");
  if (convert && command) throw Error("Ayrı işlem gerekli");
  const levels = [0.001, 0.005, 0.01, 0.025, 0.05];
  if (format === "step") {
    const kernel = await OcctKernel.init();
    try {
      const adapter = new OCCT(kernel);
      if (convert === "repair") {
        const src = await adapter.read(bytes, format);
        for (const mm of levels) {
          try {
            const b = adapter.sew(src, mm);
            if (!adapter.inspect(b).validSolid) continue;
            const out = await adapter.write(b, format);
            if (out.length > 10485760) break;
            const r = await processBody(adapter, format, out);
            if (r.editable)
              return { ...r, reports: ["Sew · " + mm + " mm · kapalı katı"] };
          } catch {
            continue;
          }
        }
        throw Error("Dikilemedi");
      }
      if (command?.operation === "Sketch") {
        const { body, surface } = sketchBody(
          kernel,
          String(command.params.profile),
          Number(command.params.size),
        );
        const shape = adapter.inspect(body);
        if (
          !surface &&
          (!shape.validSolid || !shape.manifold || !shape.watertight)
        )
          throw Error("Çizim kapalı değil");
        const output = await adapter.write(body, "step");
        if (output.length > 10 * 1024 * 1024) throw Error("STEP sınırı");
        const saved = await processBody(adapter, format, output);
        if (
          surface
            ? saved.badge !== "SF"
            : !saved.editable ||
              Math.abs(saved.after - adapter.volume(body)) >
                Math.max(0.00001, saved.after * 1e-6)
        )
          throw Error("Geometri değişti");
        return saved;
      }
      const result = await processBody(adapter, format, bytes, command);
      if (convert === "exchange") {
        if (!result.editable) throw Error();
        const out = encode(result, "stl");
        if (out.length > 10485760) throw Error();
        const mod = await init();
        mod.setup();
        const r = await processBody(new ManifoldAdapter(mod), "stl", out);
        if (!r.editable) throw Error();
        return {
          ...r,
          reports: [
            "STEP → STL · ΔV " + (r.after - result.after).toFixed(4) + " mm³",
          ],
        };
      }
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
      if (command.params.solid !== undefined) {
        const expected = result.topology?.solids,
          actual = reopened.topology?.solids;
        if (
          JSON.stringify(result.topology?.assembly) !==
            JSON.stringify(reopened.topology?.assembly) ||
          !expected ||
          !actual ||
          expected.length !== actual.length ||
          expected.some((row, i) =>
            row.some(
              (x, j) =>
                Math.abs(x - actual[i][j]) > Math.max(1e-5, Math.abs(x) * 1e-6),
            ),
          )
        )
          throw Error("STEP gövde sırası veya geometri değişti");
      }
      return { ...reopened, before: result.before, reports: result.reports };
    } finally {
      kernel[Symbol.dispose]();
    }
  }
  const module = await init();
  module.setup();
  const mesh = new ManifoldAdapter(module);
  if (convert === "repair") {
    for (const mm of levels) {
      try {
        const fixed = await mesh.read(bytes, format, mm);
        const out = await mesh.write(fixed, format);
        if (out.length > 10485760) break;
        const r = await processBody(mesh, format, out);
        if (r.editable)
          return {
            ...r,
            reports: ["Mesh · kenar birleştirme " + mm + " mm · kapalı ağ"],
          };
      } catch {
        continue;
      }
    }
    throw Error("Onarılamadı");
  }
  const result = await processBody(mesh, format, bytes, command);
  if (!convert) return result;
  if (!result.editable || result.indices.length > 1500)
    throw Error("En çok 500 üçgen");
  const k = await OcctKernel.init();
  try {
    const a = new OCCT(k),
      faces = [];
    function point(i: number) {
      const j = 3 * result.indices[i],
        p = result.positions;
      return { x: p[j], y: p[j + 1], z: p[j + 2] };
    }
    for (let i = 0; i < result.indices.length; i += 3) {
      faces.push(
        k.makeFace(
          k.makeWire(
            [0, 1, 2].map((j) =>
              k.makeLineEdge(point(i + j), point(i + ((j + 1) % 3))),
            ),
          ),
        ),
      );
    }
    const out = await a.write(k.sewAndSolidify(faces, 0.001), "step");
    if (out.length > 10485760) throw Error();
    const r = await processBody(a, "step", out);
    if (
      !r.editable ||
      Math.abs(r.after - result.after) > Math.max(1e-5, result.after * 1e-6)
    )
      throw Error();
    return {
      ...r,
      reports: [
        "Fasetli STEP · Sew 0.001 mm · ΔV " +
          (r.after - result.after).toFixed(5) +
          " mm³",
      ],
    };
  } finally {
    k[Symbol.dispose]();
  }
}
export type Result = Awaited<ReturnType<typeof run>>;
