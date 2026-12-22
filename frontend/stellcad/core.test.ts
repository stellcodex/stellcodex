import assert from "node:assert/strict";
import test from "node:test";
import { BoxGeometry, PlaneGeometry } from "three";
import { solidGate, meshEdges } from "./core-engine/validators/solid_gate";
import { budget, report } from "./core-engine/validators/tolerance_engine";
import { classify } from "./core-engine/validators/origin_classifier";
import { readPreview } from "./core-engine/io/preview";
import { plate } from "./web/Viewport3D";
test("sew retries, surfaces and meshes", () => {
  const inspect = (freeEdges: number) => ({
    freeEdges,
    validSolid: true,
    manifold: true,
    watertight: !freeEdges,
  });
  const result = solidGate<number>(3, false, inspect, (b, t) =>
    t >= 0.05 ? 0 : b,
  );
  assert.equal(result.badge, "S");
  assert.equal(result.reports.length, 5);
  assert.equal(solidGate<number>(1, false, inspect, (b) => b).badge, "SF");
  assert.equal(solidGate<number>(0, true, inspect, (b) => b).badge, "M");
  assert.equal(
    solidGate<number>(
      0,
      false,
      () => ({ ...inspect(0), manifold: false }),
      (b) => b,
    ).badge,
    "SF",
  );
});
test("material budget", () => {
  assert.equal(budget("Rijit", 0.01, 0).mm, 0.06);
  assert.equal(budget("Sert", 0.1, 0).inRange, true);
  assert.equal(budget("Esnek", 0.2, 0.8).inRange, false);
  assert.throws(() => budget("Sert", -1, 0));
  assert.match(report(7.94, 8), /7.94 mm → Ø8.00/);
});
test("open boundary and example plate", () => {
  assert.equal(meshEdges(new PlaneGeometry()).free, 4);
  assert.equal(classify(new BoxGeometry()).origin, "CAD");
  for (const corner of ["", "Fillet", "Chamfer"])
    for (const hole of [false, true]) {
      const g = plate({ height: 24.5, hole, corner, label: "" });
      assert.deepEqual(meshEdges(g), { free: 0, nonManifold: 0 });
    }
});
test("STL preview", async () => {
  const file = new File(
    [
      "solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test",
    ],
    "plate.stl",
  );
  assert.equal((await readPreview(file)).count, 1);
  await assert.rejects(readPreview(new File([], "model.x_t")));
});
