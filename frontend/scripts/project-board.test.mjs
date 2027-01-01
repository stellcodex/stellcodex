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
  assert.equal(calculate(b.phases, null).displayPct, 30);
  assert.throws(() => apply(b, a));
  b = apply(b, {
    kind: "note",
    id: b.phases.at(-1).id,
    action: "Tamamladım",
    what_i_did: "A",
    stopped_at: "B",
    next_step: "C",
  });
  assert.equal(calculate(b.phases, null).baselinePct, 60);
  assert.equal(b.history.length, 3);
});
test("open blockers and sensitive labels are rejected", () => {
  assert.throws(() =>
    apply(initial(), {
      kind: "note",
      id: "backup",
      action: "Tamamladım",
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
