import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OcctKernel } from "occt-wasm";
import { BoxGeometry } from "three";
import { run } from "./core-engine/run";
import { encode } from "./core-engine/io/triangles";

const command = {
  id: "test",
  bodyId: "plate",
  operation: "Hole",
  params: { diameter: 4 },
} as const;
const folder =
  process.env.STELLCAD_TEST_DIR ?? mkdtempSync(join(tmpdir(), "stellcad-"));
test.after(() => {
  if (!process.env.STELLCAD_TEST_DIR) rmSync(folder, { recursive: true });
});
const box = new BoxGeometry(20, 16, 10).translate(10, 8, 5);
const mesh = {
  positions: new Float32Array(box.attributes.position.array),
  indices: new Uint32Array(box.index!.array),
};
for (const format of ["step", "stl", "3mf"] as const)
  test(format + " file → through hole → export → reopen", async () => {
    const path = join(folder, "plate." + format),
      out = join(folder, "drilled." + format);
    if (format === "step") {
      const k = await OcctKernel.init();
      writeFileSync(path, k.exportStep(k.makeBox(20, 16, 10)));
      k[Symbol.dispose]();
    } else writeFileSync(path, encode(mesh, format));
    const bytes = new Uint8Array(readFileSync(path));
    const result = await run({ bytes, format, command });
    console.log(format, result.before, result.after, result.badge);
    assert.equal(result.badge, format === "step" ? "S" : "M");
    assert.ok(Math.abs(result.before - 3200) < 0.001);
    assert.ok(Math.abs(result.after - (3200 - 40 * Math.PI)) < 0.06);
    writeFileSync(out, result.bytes);
    const reopened = await run({
      bytes: new Uint8Array(readFileSync(out)),
      format,
    });
    assert.ok(Math.abs(reopened.after - result.after) < 0.001);
    await assert.rejects(
      run({
        bytes,
        format,
        command: { ...command, params: { diameter: 4, x: 1000 } },
      }),
    );
  });
for (const operation of ["Fillet", "Chamfer", "Boolean", "Extrude"] as const)
  test("OCCT " + operation, async () => {
    const bytes = new Uint8Array(readFileSync(join(folder, "plate.step")));
    const result = await run({
      bytes,
      format: "step",
      command: {
        ...command,
        operation,
        params: {
          diameter: 4,
          mode: "intersection",
          size: 1,
          face: 4,
          height: 5,
        },
      },
    });
    assert.ok(result.after > 0 && result.after < 3200);
    assert.equal(result.badge, "S");
  });
for (const mode of ["intersection", "union"] as const)
  test("Manifold " + mode, async () => {
    const bytes = new Uint8Array(readFileSync(join(folder, "plate.stl")));
    const result = await run({
      bytes,
      format: "stl",
      command: {
        ...command,
        operation: "Boolean",
        params: { diameter: 4, mode },
      },
    });
    assert.ok(mode === "union" ? result.after > 3200 : result.after < 3200);
  });
test("open STL stays read only", async () => {
  const bytes = encode(
    {
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      indices: Uint32Array.of(0, 1, 2),
    },
    "stl",
  );
  assert.equal((await run({ bytes, format: "stl" })).editable, false);
  await assert.rejects(run({ bytes, format: "stl", command }));
});
