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
for (const format of ["step", "stl", "3mf", "glb"] as const)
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

import type { Sketch } from "./core-engine/commands/sketch";
const sketchInput = (
  method: Sketch["method"],
  tool: Sketch["tool"] = "Rectangle",
  plane: Sketch["plane"] = "XY",
) => {
  const profile = JSON.stringify({
    plane,
    method,
    tool,
    width: 20,
    height: 16,
    points: [
      [0, 0],
      [20, 0],
      [0, 16],
    ],
    extra: method === "Loft" ? 50 : 4,
  });
  return {
    bytes: new Uint8Array(),
    format: "step",
    command: {
      id: "1",
      bodyId: "sketch",
      operation: "Sketch",
      params: { profile, size: 10 },
    },
  } as const;
};
for (const [method, volume] of [
  ["Extrude", 3200],
  ["Revolve", 12800 * Math.PI],
  ["Loft", (3200 * 7) / 12],
  ["Sweep", 3200],
  ["Surface", 0],
] as const)
  test("OCCT sketch " + method, async () => {
    const input = sketchInput(method);
    const r = await run(input);
    assert.equal(r.badge, method === "Surface" ? "SF" : "S");
    assert.ok(Math.abs(r.after - volume) < 0.001, String(r.after));
    if (method === "Extrude") {
      const doc = display("Profil.step", r, ["XY", method]);
      doc.features.push({
        action: "Sketch",
        index: 1,
        size: 10,
        profile: input.command.params.profile,
      });
      const replay = await rebuild(doc, "Sketch", 14, 1, run);
      assert.ok(Math.abs(replay.result.after - 4480) < 0.001);
      const shell = await rebuild(
        doc,
        "Shell",
        1,
        undefined,
        run,
        r.topology!.surfaces[5].key,
      );
      assert.ok(shell.result.after > 0 && shell.result.after < 3200);
    }
  });
for (const [shape, volume] of [
  ["Arc", 500 * Math.PI],
  ["Circle", 1000 * Math.PI],
  ["Polyline", 1600],
] as const)
  test("closed " + shape, async () => {
    const r = await run(sketchInput("Extrude", shape, "XZ"));
    assert.ok(Math.abs(r.after - volume) < 0.001);
  });

import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
test("3MF mirrored component and cycle guard", async () => {
  const files = unzipSync(encode(mesh, "3mf"));
  const key = Object.keys(files).find((k) => k.endsWith(".model"))!;
  const xml = strFromU8(files[key]);
  function assembly(id: number) {
    files[key] = strToU8(
      xml
        .replace(
          "</resources>",
          '<object id="2" type="model"><components><component objectid="' +
            id +
            '" transform="-1 0 0 0 1 0 0 0 1 60 0 0"/></components></object></resources>',
        )
        .replace("</build>", '<item objectid="2"/></build>'),
    );
    return run({ format: "3mf", bytes: zipSync(files) });
  }
  assert.equal((await assembly(1)).after, 6400);
  await assert.rejects(assembly(2));
});
test("STEP compound", async () => {
  const k = await OcctKernel.init();
  try {
    const a = k.makeBox(20, 16, 10);
    const r = await run({
      format: "step",
      bytes: new TextEncoder().encode(
        k.exportStep(k.makeCompound([a, k.translate(a, 40, 0, 0)])),
      ),
    });
    assert.equal(r.topology?.solidCount, 2);
    writeFileSync(join(folder, "pair.step"), r.bytes);
    for (const solid of [0, 1]) {
      const drilled = await run({
        format: "step",
        bytes: r.bytes,
        command: { ...command, params: { diameter: 4, solid } },
      });
      const rows = drilled.topology!.solids!;
      assert.ok(Math.abs(rows[solid][0] - 3200 + 40 * Math.PI) < 0.001);
      assert.ok(Math.abs(rows[1 - solid][0] - 3200) < 0.001);
    }
    await assert.rejects(
      run({
        format: "step",
        bytes: r.bytes,
        command: { ...command, params: { solid: 2, diameter: 4 } },
      }),
    );
    assert.ok(Math.abs(r.after - 6400) < 0.001);
  } finally {
    k[Symbol.dispose]();
  }
});
test("STL → faceted STEP → STL", async () => {
  const a = await run({
    bytes: encode(mesh, "stl"),
    format: "stl",
    convert: "exchange",
  });
  assert.equal(a.badge, "S");
  const b = await run({ bytes: a.bytes, format: "step", convert: "exchange" });
  assert.ok(Math.abs(b.after - 3200) < 0.001);
});
test("explicit mesh repair", async () => {
  const positions = mesh.positions.slice();
  positions[0] += 0.003;
  const input = {
    bytes: encode({ ...mesh, positions }, "stl"),
    format: "stl" as const,
  };
  assert.equal((await run(input)).editable, false);
  const r = await run({ ...input, convert: "repair" });
  assert.ok(r.editable && r.reports.length);
});
test("STEP compound selects local faces and edges and rejects foreign targets", async () => {
  const bytes = new Uint8Array(readFileSync(join(folder, "pair.step")));
  const t = (await run({ format: "step", bytes })).topology!;
  for (const [operation, groups] of [
    ["Pull", t.surfaces],
    ["Fillet", t.curves],
  ] as const) {
    const target = groups.find((g) => g.solid === 1)!.key;
    const apply = (solid: number) =>
      run({
        format: "step",
        bytes,
        command: { ...command, operation, params: { target, solid, size: 1 } },
      });
    await assert.rejects(apply(0));
    const result = await apply(1);
    const rows = result.topology!.solids!;
    assert.ok(Math.abs(rows[0][0] - 3200) < 0.001);
    assert.ok(operation === "Pull" ? rows[1][0] > 3200 : rows[1][0] < 3200);
  }
});

test("AP242 identity follows a reordered occurrence; a missing ID cannot fall back to an ordinal", async () => {
  const k = await OcctKernel.init();
  try {
    function file(reverse: boolean) {
      const doc = k.createXCAFDocument();
      try {
        const root = doc.addShape(k.makeCompound([]), { name: "Frame" });
        const part = doc.addShape(k.makeBox(20, 16, 10), { name: "Rail" });
        for (const n of reverse ? [1, 0] : [0, 1])
          doc.addReference(root, part, {
            name: "Part" + n,
            matrix: [1, 0, 0, n * 40, 0, 1, 0, 0, 0, 0, 1, 0],
          });
        return new TextEncoder().encode(doc.exportSTEP({ schema: "AP242" }));
      } finally {
        doc.close();
      }
    }
    const original = await run({ format: "step", bytes: file(false) });
    const bytes = file(true);
    const reordered = await run({ format: "step", bytes });
    const ids = original.topology!.assembly!.ids;
    assert.deepEqual(reordered.topology!.assembly!.ids, [...ids].reverse());
    const drill = (occurrence: string) =>
      run({
        format: "step",
        bytes,
        command: { ...command, params: { solid: 0, occurrence, diameter: 4 } },
      });
    const edited = await drill(ids[0]);
    assert.ok(Math.abs(edited.topology!.solids![0][0] - 3200) < 0.001);
    assert.ok(
      Math.abs(edited.topology!.solids![1][0] - 3200 + 40 * Math.PI) < 0.001,
    );
    assert.deepEqual(edited.topology!.assembly, reordered.topology!.assembly);
    await assert.rejects(drill("f".repeat(32)));
  } finally {
    k[Symbol.dispose]();
  }
});
