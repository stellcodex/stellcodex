process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const pkg = require.resolve("@vercel/blob");
const storage = new Map();
require(pkg);
require.cache[pkg].exports = {
  put: async (k, v, o) => {
    assert.equal(o.access, "private");
    assert(!storage.has(k));
    assert(!v.includes("eski sohbet"));
    storage.set(k, v);
  },
  get: async (k) =>
    storage.has(k) ? { stream: new Response(storage.get(k)).body } : null,
  del: async (keys) => [keys].flat().forEach((k) => storage.delete(k)),
};
const { archive } = require("../src/server/chatArchive");
(async () => {
  const a = archive("test-vault", "synthetic-password");
  const expected = [
    { role: "user", content: "eski sohbet" },
    { role: "assistant", content: "ilk" },
  ];
  let t = { id: "thread", version: 1, messages: expected.slice() };
  assert.deepEqual((await a.open(t)).messages, expected);
  for (let i = 0; i < 9; i++) {
    const pair = [
      { role: "user", content: i + "ğ".repeat(31999) },
      { role: "assistant", content: "ş".repeat(32000) },
    ];
    await a.append(t, pair, async (next) => {
      t = next;
    });
    expected.push(...pair);
  }
  assert(Buffer.byteLength(JSON.stringify(expected)) > 1e6);
  assert.equal(t.title, "eski sohbet");
  assert(t.pages.length > 1);
  let page = await a.open(t),
    all = page.messages;
  assert(page.before > 0);
  while (page.before) {
    page = await a.open(t, page.before);
    all = [...page.messages, ...all];
  }
  assert.deepEqual(all, expected);
  await a.remove(t);
  assert.equal(storage.size, 0);
  await assert.rejects(a.open(t));
  console.log(
    "Encrypted archive over 1 MB, paging, legacy migration and deletion OK",
  );
})();
