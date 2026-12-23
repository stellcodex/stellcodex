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

import { cadOwner } from "./owner";
import type { RawSessionState } from "../src/lib/contracts/auth";

test("CAD pilot requires an active Google session and an explicit matching address", () => {
  const before = process.env.STELLCAD_OWNER_EMAIL;
  const user = {
    id: "test", email: "pilot@example.test", is_active: true,
    auth_provider: "google", role: "admin", full_name: null,
    created_at: null, last_login_at: null,
  } as const;
  const session: RawSessionState = { authenticated: true, role: "admin", user };
  try {
    delete process.env.STELLCAD_OWNER_EMAIL;
    assert.equal(cadOwner(session), false);
    process.env.STELLCAD_OWNER_EMAIL = " Pilot@example.test ";
    assert.equal(cadOwner(session), true);
    assert.equal(cadOwner({ ...session, authenticated: false }), false);
    assert.equal(cadOwner({ ...session, user: null }), false);
    for (const change of [{ email: "other@example.test" }, { is_active: false }, { auth_provider: "local" as const }]) {
      assert.equal(cadOwner({ ...session, user: { ...user, ...change } }), false);
    }
  } finally {
    if (before === undefined) delete process.env.STELLCAD_OWNER_EMAIL;
    else process.env.STELLCAD_OWNER_EMAIL = before;
  }
});

import { cadFile, readDriveFile } from "./drive";

test("Diskim only offers supported CAD files outside the trash", () => {
  const item = { kind: "file", id: "scx_001", name: "part.STEP" };
  for (const ext of ["STEP", "stp", "stl", "3MF", "glb", "igs", "iges"])
    assert.ok(cadFile({ ...item, name: "part." + ext }));
  assert.ok(!cadFile({ ...item, trashed: true }));
  assert.ok(!cadFile({ ...item, kind: "folder" }));
  assert.ok(!cadFile({ ...item, name: "part.step.exe" }));
});

test("Diskim rejects unlisted files, paths and oversized entries before reading content", async () => {
  const signal = new AbortController().signal;
  const original = globalThis.fetch;
  const items = [
    { kind: "file", id: "huge", name: "part.step", size: 10485761 },
    { kind: "file", id: "../other", name: "part.step" },
    { kind: "file", id: "scx_1", name: "part.stl" },
  ];
  let reads = 0;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(options?.credentials, "same-origin");
      assert.equal(options?.cache, "no-store");
      if (url === "/api/v1/drive") return Response.json({ items });
      reads++;
      assert.equal(url, "/api/v1/files/scx_1/content");
      return new Response("STL");
    };
    for (const id of ["missing", "huge", "../other"])
      await assert.rejects(readDriveFile(id, signal));
    assert.equal(reads, 0);
    const file = await readDriveFile("scx_1", signal);
    assert.equal(file.name, "part.stl");
    assert.equal(await file.text(), "STL");
    assert.equal(reads, 1);
  } finally {
    globalThis.fetch = original;
  }
});
