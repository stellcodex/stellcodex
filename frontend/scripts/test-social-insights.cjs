process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { recentProbe } = require("../src/lib/admin/social");
const {
  activity,
  csv,
  workbook,
  topicShares,
} = require("../src/lib/admin/socialReport");
const { unzipSync, strFromU8 } = require("fflate");
const now = Date.now();
assert(recentProbe(now - 86400000, now));
for (const v of [now + 1, NaN, 0, now - 27 * 3600000])
  assert(!recentProbe(v, now));
const rows = activity(
  [
    {
      channel: "x",
      created: now - 60000,
      completed: now - 1,
      status: "published",
    },
    { channel: "x", created: now, status: "published" },
  ],
  [
    {
      source: "x",
      time: new Date(now - 60000).toISOString(),
      text: "berbat",
      answeredAt: now - 1,
    },
  ],
  now - 60000,
  now,
);
assert.deepEqual(
  rows.find((r) => r[0] === "X"),
  ["X", 1, 1, 1, 0, 1, 1, 1],
);
assert.equal(
  topicShares([{ topic: "x" }, { topic: "x" }, { topic: "y" }])[0].share,
  66.7,
);
assert.match(csv([["=1+1"]]), /'=1/);
const sheet = strFromU8(
  unzipSync(workbook([["A&B", 1], ...rows]))["xl/worksheets/sheet1.xml"],
);
assert(sheet.includes("A&amp;B") && sheet.includes("<v>1</v>"));
console.log("Social report, exports and probe boundaries OK");
