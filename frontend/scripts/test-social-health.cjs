process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const {
  readNotice,
  slotMs,
  coverage,
  finishRun,
} = require("../src/lib/admin/socialHealth");
const end = 500 * slotMs;
const log = { since: end - 48 * slotMs };
assert.equal(coverage(log, end).missing, 48);
for (let i = 1; i <= 48; i++) finishRun(log, end - i * slotMs, 0);
finishRun(log, end - 1, 2);
finishRun(log, end + 100, 3);
const result = coverage(log, end + 500);
assert.equal(result.observed, 48);
assert.equal(result.failures, 2);
assert.equal(result.windows.at(-1).slot.runs, 2);
assert.equal(coverage({ since: end - 2 * slotMs }, end).missing, 2);
for (let i = 0; i < 400; i++) finishRun(log, end + i * slotMs, 0);
assert.equal(log.slots.length, 337);
for (const action of ["checkNext", "socialCheck", "refresh", "socialInbox"])
  assert(readNotice({ action }));
for (const kind of ["watch", "sync", "collect", "scan"])
  assert(readNotice({ action: "listen", listen: { kind, enabled: true } }));
for (const kind of ["watch", "sync", "mark", "clear"])
  assert(!readNotice({ action: "listen", listen: { kind, enabled: false } }));
assert(!readNotice({ action: "unlock" }));
console.log(
  "Coverage boundaries, repeated runs, retention and approval rules OK",
);
