process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { rank, routeChat, entries } = require("../src/server/usageRouting");
const { services } = require("../src/lib/admin/connections");
const { periodCounters } = require("../src/lib/admin/routing");
(async () => {
  const { detectTask } = require("../src/lib/admin/routing");
  for (const [msg, type] of [
    ["Instagram metni", "social"],
    ["Python kodu", "code"],
    ["Fiyatları karşılaştır", "analysis"],
    ["Metni düzenle", "writing"],
    ["Hızlı cevap", "fast"],
    ["Merhaba", "general"],
  ])
    assert.equal(detectTask(msg), type);
  const defaults = entries({ profiles: [{ keys: { qwen: "example" } }] })[0]
    .policy;
  assert(
    defaults.enabled && defaults.daily === 100 && defaults.monthly === 2000,
  );
  const { checkIdentity } = require("../src/server/socialAccounts");
  const account = {
    token: "expired",
    refresh: "old-refresh",
    client: "demo",
    expires: 1,
  };
  let persisted = false;
  assert.equal(
    await checkIdentity(
      "youtube",
      account,
      { id: "demo", secret: "test-secret" },
      async () => {
        persisted = true;
      },
      async (url, opts) => {
        if (opts.method === "POST") {
          assert.equal(opts.body.get("refresh_token"), "old-refresh");
          return Response.json({
            access_token: "new",
            expires_in: 3600,
            refresh_token: "rotated",
          });
        }
        assert(persisted);
        assert.equal(opts.headers.Authorization, "Bearer new");
        return Response.json({ items: [{ snippet: { title: "Channel" } }] });
      },
    ),
    "Channel",
  );
  assert.equal(account.refresh, "rotated");
  const { requestWindow } = require("../src/server/ownerConnections");
  const quota = requestWindow(
    new Headers({
      "x-ratelimit-limit-requests": "100",
      "x-ratelimit-remaining-requests": "0",
      "x-ratelimit-reset-requests": "1m1.5s",
    }),
    1000,
  );
  assert.deepEqual(quota, { remaining: 0, limit: 100, reset: 62500 });
  assert.equal(requestWindow(new Headers()), undefined);
  const profiles = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    label: "P" + i,
    keys: {},
    rules: {},
  }));
  const store = { profiles };
  for (const p of profiles)
    for (const service of Object.keys(services)) {
      p.keys[service] = "test-only-key-" + p.id;
      p.rules[service] = {
        enabled: true,
        model: services[service][2],
        preferred: [],
        daily: 3,
        monthly: 30,
        rate: 1,
      };
    }
  assert.equal(entries(store).length, Object.keys(services).length * 10);
  assert.equal(rank(store, "code")[0].service, "anthropic");
  profiles[9].rules.qwen.preferred = ["code"];
  assert.equal(rank(store, "code")[0].profile, "9");
  let calls = 0,
    writes = 0;
  const input = { task: "code", messages: [{ role: "user", content: "test" }] };
  const current = {id:"user",label:"Ana",keys:{deepseek:"test-only-deepseek",qwen:"test-only-qwen"}};
  const manual = {service:"deepseek",model:"deepseek-chat",balanceFallback:true,messages:input.messages};
  const isolated = {profiles:[current,profiles[0]]};
  const seen = [];
  async function mock(url, init) {
    seen.push(JSON.parse(init.body).model);
    if(url.includes("api.deepseek.com")) return new Response("",{status:402});
    assert.match(url,/dashscope-intl/);
    return Response.json({choices:[{message:{content:"ok"}}]});
  }
  for (let i=0;i<2;i++){
    const answer=await routeChat(isolated,current,manual,async()=>{},mock);
    assert.equal(answer.reply,"ok");
  }
  assert.deepEqual(seen,["deepseek-chat","qwen-plus","qwen-plus"]);
  const off=await routeChat(isolated,current,{...manual,balanceFallback:false},async()=>{},mock);
  assert(off.error);
  assert.equal(seen.length,3);
  const result = await routeChat(
    store,
    profiles[0],
    input,
    async () => {
      writes++;
    },
    async (url) => {
      calls++;
      if (calls === 1) {
        assert.match(url, /dashscope/);
        return new Response("", {
          status: 429,
          headers: { "retry-after": "180" },
        });
      }
      assert.match(url, /anthropic/);
      return Response.json({
        content: [{ text: "answer" }],
        usage: { input_tokens: 12, output_tokens: 8 },
      });
    },
  );
  assert.equal(result.reply, "answer");
  assert.equal(calls, 2);
  assert.equal(writes, 4);
  assert.equal(profiles[0].usage.anthropic.day.tokens, 20);
  assert.equal(profiles[0].usage.anthropic.day.cost, 0.00002);
  assert(rank(store, "code").every((e) => e.service !== "qwen"));
  assert.equal(rank(store, "code")[0].profile, "1");
  assert.equal(rank(store, "code", Date.now() + 181000)[0].service, "qwen");
  const next = periodCounters(
    profiles[0].usage.anthropic,
    Date.now() + 86400000,
  );
  assert.equal(next.day.requests, 0);
  await assert.rejects(
    routeChat(
      store,
      profiles[0],
      input,
      async () => {
        throw Error("conflict");
      },
      async () => {
        calls++;
      },
    ),
  );
  assert.equal(calls, 2);
  const timeout = await routeChat(
    store,
    profiles[0],
    input,
    async () => {},
    async () => {
      calls++;
      throw Error("timeout");
    },
  );
  assert(timeout.error);
  assert.equal(calls, 3);
  console.log(
    "OK: 10 profiles per AI, priority, cooldown, costs, rollover, conflict and timeout",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
