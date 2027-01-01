import test from "node:test";
import assert from "node:assert/strict";
import { initial, change, envelope } from "../src/lib/admin/projectBoard.ts";
import { calculate } from "../src/lib/admin/projectMath.ts";
function apply(b, action) {
  return change(b, envelope.parse({ actor: "Codex", revision: "", action }));
}
test("scope approval is unique and preserves baseline", () => {
  let b = initial();
  b = apply(b, {
    kind: "request",
    title: "A",
    description: "B",
    category: "Tasarım",
    priority: "Normal",
    target_deadline: "",
    related_phase_id: "",
    attachment_or_ref: "",
    expected_outcome: "",
  });
  const requestId = b.owner_requests[0].id;
  b = apply(b, { kind: "assign", id: requestId, status: "Üstlenildi" });
  assert.equal(b.handoff_board[0].agent_identity, "Codex");
  const a = {
    kind: "scope",
    title: "A",
    reason: "B",
    requestId,
    sp: 5,
    pert: { o: 1, m: 2, p: 3 },
  };
  b = apply(b, a);
  assert.equal(calculate(b.phases, null).displayPct, 500 / 22);
  assert.throws(() => apply(b, a));
  b = apply(b, {
    kind: "note",
    id: b.phases.at(-1).id,
    action: "Tamamladım",
    evidence: "https://github.com/stellcodex/stellcodex/pull/214",
    what_i_did: "A",
    stopped_at: "B",
    next_step: "C",
  });
  assert.equal(calculate(b.phases, null).baselinePct, 500 / 17);
  assert.equal(b.history.length, 3);
});
test("open blockers and sensitive labels are rejected", () => {
  assert.throws(() =>
    apply(initial(), {
      kind: "note",
      id: "backup",
      action: "Tamamladım",
      evidence: "https://github.com/stellcodex/stellcodex/pull/214",
      what_i_did: "A",
      stopped_at: "B",
      next_step: "C",
    }),
  );
  assert.equal(
    envelope.safeParse({
      actor: "example@example.org",
      revision: "",
      action: { kind: "speed", velocity: 1 },
    }).success,
    false,
  );
});
test("15 areas with separate CAD and backup checks, only documented results score", () => {
  const b = initial();
  assert.equal(new Set(b.phases.map((p) => p.id)).size, 17);
  assert.deepEqual(
    b.phases.filter((p) => p.done_sp).map((p) => p.id),
    ["chat", "cad", "objects", "documents", "copy"],
  );
  const m = calculate(b.phases, null);
  assert.equal(m.p95, null);
  assert.equal(m.velocityDays, null);
  assert.deepEqual(b.history, [
    { date: b.baseline_date, scope: m.scope, done: m.done },
  ]);
  assert.throws(() =>
    apply(b, {
      kind: "phase",
      id: "aws",
      done: 1,
      owner: "Codex",
      tier: "Gümüş",
      blocked: false,
      pert: null,
      evidence: "",
    }),
  );
  assert.throws(() =>
    apply(b, {
      kind: "note",
      id: "aws",
      action: "Tamamladım",
      what_i_did: "A",
      stopped_at: "B",
      next_step: "C",
    }),
  );
});
