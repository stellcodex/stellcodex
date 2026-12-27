// Runs with Node's native type stripping, or the existing ts-node dependency on Node 20.
if (!process.features.typescript) {
  process.env.TS_NODE_PROJECT = "tsconfig.test.json";
  require("ts-node/register/transpile-only");
}
const assert = require("node:assert/strict");
const { conversationRoute, requestConversationVault } = require("../src/lib/admin/conversationRouting.ts");
(async () => {
  assert.equal(conversationRoute("auto", false, false, false, false), "locked");
  assert.equal(conversationRoute("auto", true, true, false, false), "automatic");
  assert.equal(conversationRoute("auto", true, false, false, false), "unavailable");
  assert.equal(conversationRoute("openai", true, false, true, false), "manual");
  assert.equal(conversationRoute("openai", false, false, true, false), "locked");
  assert.equal(conversationRoute("openai", true, false, false, false), "unavailable");
  assert.equal(conversationRoute("stell", false, false, false, false), "stell");
  assert.equal(conversationRoute("stell", true, true, false, true), "unavailable");
  const body = { action: "automatic", profile: "a", generation: "v1", task: "code" };
  let called = 0;
  const remembered = async (data) => { called++; assert.deepEqual(data, body); return "remembered"; };
  const active = { call: async (data) => { assert.deepEqual(data, body); return "in-memory"; } };
  assert.equal(await requestConversationVault(active, body, remembered), "in-memory");
  assert.equal(called, 0);
  await assert.rejects(requestConversationVault(null, body, remembered), /kasayı açın/);
  assert.equal(called, 0);
  assert.equal(await requestConversationVault(undefined, body, remembered), "remembered");
  assert.equal(called, 1);
  console.log("Conversation routing: 8 route cases + 3 session cases passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
