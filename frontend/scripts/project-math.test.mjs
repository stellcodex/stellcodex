import test from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../src/lib/admin/projectMath.ts";

const today = new Date("2027-01-30T17:00:00Z");
const phase = (changes = {}) => ({
  baseline_sp: 8,
  added_sp: 2,
  done_sp: 5,
  blocker_open: false,
  pert: { o: 1, m: 4, p: 7 },
  ...changes,
});

test("baseline and dynamic scope have distinct denominators", () => {
  assert.deepEqual(calculate([phase()], 2, today), {
    baseline: 8,
    added: 2,
    scope: 10,
    done: 5,
    remaining: 5,
    baselinePct: 62.5,
    dynamicPct: 50,
    displayPct: 50,
    blockers: 0,
    expectedDays: 4,
    velocityDays: 2.5,
    p50: "2027-02-03",
    p84: "2027-02-04",
    p95: "2027-02-05",
  });
});

test("a blocker caps display only and completed phases need no estimate", () => {
  const r = calculate(
    [phase({ done_sp: 10, blocker_open: true, pert: null })],
    null,
    today,
  );
  assert.deepEqual(
    [r.blockers, r.dynamicPct, r.displayPct, r.expectedDays, r.p95],
    [1, 100, 95, 0, "2027-01-30"],
  );
  assert.equal(
    calculate([phase({ blocker_open: true })], null, today).displayPct,
    50,
  );
});

test("incomplete or unordered PERT prevents partial forecasts", () => {
  for (const pert of [null, { o: 3, m: 1, p: 5 }]) {
    const r = calculate([phase(), phase({ pert })], 2, today);
    assert.deepEqual(
      [r.expectedDays, r.velocityDays, r.p50, r.p84, r.p95],
      [null, 5, null, null, null],
    );
  }
});

test("sum variances before rounding and preserve the supplied date", () => {
  const r = calculate([phase(), phase()], null, today);
  assert.deepEqual(
    [r.p50, r.p84, r.p95],
    ["2027-02-07", "2027-02-09", "2027-02-10"],
  );
  const fractional = phase({ pert: { o: 0, m: 0.25, p: 0.5 } });
  assert.equal(
    calculate([fractional, fractional], null, today).p50,
    "2027-01-31",
  );
  assert.equal(today.toISOString(), "2027-01-30T17:00:00.000Z");
});

test("zero scope and excess points cannot inflate completion", () => {
  const empty = calculate([], null, today);
  assert.deepEqual(
    [empty.baselinePct, empty.dynamicPct, empty.displayPct],
    [0, 0, 0],
  );
  assert.equal(
    calculate([phase({ done_sp: 30 }), phase()], 2, today).remaining,
    5,
  );
  assert.equal(calculate([phase()], 0, today).velocityDays, null);
  assert.throws(
    () => calculate([phase({ done_sp: -1 })], 2, today),
    RangeError,
  );
});
test("scope example 74 of 100 plus 20 with independent PERT", () => {
 const start=phase({baseline_sp:100,added_sp:0,done_sp:74})
 const extra=phase({baseline_sp:0,added_sp:20,done_sp:0,pert:{o:4,m:7,p:12}})
 const r=calculate([start,extra],2,today)
 assert.equal(r.baselinePct,74)
 assert.equal(r.dynamicPct.toFixed(1),"61.7")
 assert.equal((r.dynamicPct-74).toFixed(1),"-12.3")
 assert.equal(r.expectedDays,4+44/6)
 assert.deepEqual([r.p50,r.p84,r.p95],["2027-02-11","2027-02-12","2027-02-14"])
})
