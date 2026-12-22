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

import { display } from "./web/engine";
import { rebuild, plateStep, replayPlate } from "./web/history";
test("plate replay propagates dimensions and rejects invalid cuts", () => {
  const initial = { height: 24.5, corner: "", hole: false, label: "Plaka" };
  const h = plateStep(initial, "Height", 20);
  const cut = plateStep(h, "Cut", 4);
  const steps = [initial, h, cut, plateStep(cut, "Hole", 10)];
  const edited = replayPlate(steps, 1, 16);
  assert.equal(edited[3].height, 12);
  assert.equal(edited[3].diameter, 10);
  assert.throws(() => replayPlate(steps, 1, 3), /3. işlem/);
  assert.equal(steps[3].height, 16);
});
for (const format of ["step", "stl", "3mf"] as const)
  test(
    format + " replay uses original bytes and preserves previous version",
    async () => {
      const bytes = new Uint8Array(
        readFileSync(join(folder, "plate." + format)),
      );
      const source = display("plate." + format, await run({ format, bytes }), [
        "import",
      ]);
      const drilled = await rebuild(source, "Hole", 4, undefined, run);
      const ring = await rebuild(drilled, "intersection", 12, undefined, run);
      const changed = await rebuild(ring, "Hole", 6, 1, run);
      assert.deepEqual(
        changed.features.map((f) => f.size),
        [6, 12],
      );
      assert.ok(Math.abs(changed.result.after - Math.PI * 270) < 0.4);
      assert.deepEqual(changed.source, bytes);
      assert.ok(Math.abs(ring.result.after - Math.PI * 320) < 0.45);
      await assert.rejects(rebuild(ring, "Hole", 14, 1, run), /2. komut/);
      assert.equal(ring.features[0].size, 4);
      await assert.rejects(
        rebuild(
          { ...ring, features: [...ring.features].reverse() },
          "Hole",
          6,
          1,
          run,
        ),
        /geçmişi/,
      );
    },
  );

test("reject oversized worker input and inconsistent binary STL", async () => {
  await assert.rejects(
    run({ format: "step", bytes: new Uint8Array(10 * 1024 * 1024 + 1) }),
    /10 MB/,
  );
  const bytes = new Uint8Array(84);
  bytes.fill(255, 80);
  await assert.rejects(run({ format: "stl", bytes }), /STL boyutu/);
});

test("STEP planar push/pull and selected edge survive serialization", async () => {
  const bytes = new Uint8Array(readFileSync(join(folder, "plate.step")));
  const source = display("plate.step", await run({ format: "step", bytes }), [
    "import",
  ]);
  const topology = source.result.topology!;
  assert.equal(topology.surfaces.length, 6);
  assert.equal(topology.curves.length, 12);
  const face = topology.surfaces[0].key;
  const pull = await rebuild(source, "Pull", 2, undefined, run, face);
  assert.ok(Math.abs(pull.result.after - 3520) < 0.001);
  const prism = await rebuild(source, "Extrude", 2, undefined, run, face);
  assert.ok(Math.abs(prism.result.after - 3520) < 0.001);
  const offset = await rebuild(source, "Hole", 4, undefined, run, undefined, {
    x: 5,
    y: 5,
  });
  assert.ok(Math.abs(offset.result.after - (3200 - 40 * Math.PI)) < 0.001);
  assert.equal(offset.features[0].x, 5);
  const push = await rebuild(source, "Push", 2, undefined, run, face);
  assert.ok(Math.abs(push.result.after - 2880) < 0.001);
  const edited = await rebuild(pull, "Pull", 3, 1, run);
  assert.ok(Math.abs(edited.result.after - 3680) < 0.001);
  for (const action of ["Fillet", "Chamfer"] as const) {
    const edge = topology.curves[0].key;
    const rounded = await rebuild(source, action, 1, undefined, run, edge);
    assert.ok(rounded.result.after > 3189 && rounded.result.after < 3200);
  }
  await assert.rejects(
    rebuild(source, "Pull", 2, undefined, run, face + "invalid"),
  );
});
