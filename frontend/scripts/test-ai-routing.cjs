process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { providerBalance } = require("../src/server/providerBalance");
const { rank } = require("../src/server/usageRouting");
(async () => {
  const mock = (data) => async (url, opts) => {
    assert.equal(opts.redirect, "error");
    assert.equal(opts.cache, "no-store");
    return Response.json(data);
  };
  const balance = await providerBalance(
    "deepseek",
    "test",
    mock({
      is_available: false,
      balance_infos: [{ total_balance: "0.00", currency: "USD" }],
    }),
  );
  assert.equal(balance.empty, true);
  assert.equal(
    (
      await providerBalance(
        "openrouter",
        "test",
        mock({ data: { limit_remaining: null, usage: 3 } }),
      )
    ).empty,
    false,
  );
  await assert.rejects(
    providerBalance("openrouter", "test", mock({ data: { usage: 0 } })),
  );
  const rule = (rate) => ({ preferred: [], enabled: true, rate });
  const store = {
    profiles: [
      {
        id: "a",
        keys: { openai: "x", deepseek: "y", gemini: "z" },
        rules: { openai: rule(5), deepseek: rule(1), gemini: rule(0) },
        usage: { deepseek: { balance } },
      },
    ],
  };
  const order = (time, economy) =>
    rank(store, "general", time, economy).map((e) => e.service);
  assert.deepEqual(order(balance.at, true), ["openai", "gemini"]);
  assert.deepEqual(order(balance.at + 300001, true), [
    "deepseek",
    "openai",
    "gemini",
  ]);
  assert.equal(order(balance.at + 300001, false)[0], "openai");
  const { connect } = require("../src/server/ownerConnections");
  assert.deepEqual(
    await connect(
      { action: "models", service: "openrouter", key: "test-key-example" },
      async (url) => {
        assert.equal(url, "https://openrouter.ai/api/v1/models/user");
        return Response.json({ data: [{ id: "vendor/model" }] });
      },
      5000,
      true,
    ),
    { models: ["vendor/model"] },
  );
  // Codex Responses and ordinary chat must stay distinct; no real request.
  const { routeChat } = require("../src/server/usageRouting");
  const key = "synthetic-codex-key";
  const messages = [
    { role: "user", content: "first turn" },
    { role: "assistant", content: "first answer" },
    { role: "user", content: "next turn" },
  ];
  const codex = {
    action: "chat", service: "openai", key, model: "gpt-5.3-codex", messages,
  };
  const checkRequest = (url, opts) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(opts.method, "POST");
    assert.equal(opts.headers.Authorization, "Bearer " + key);
    assert.equal(opts.redirect, "error");
    assert.equal(opts.cache, "no-store");
    assert.deepEqual(JSON.parse(opts.body), {
      model: codex.model, input: messages, store: false, max_output_tokens: 8192,
    });
  };
  const completed = {
    status: "completed",
    output: [
      { type: "reasoning", summary: [{ text: "not user-visible" }] },
      { type: "message", content: [
        { type: "output_text", text: "first " + key },
        { type: "refusal", refusal: "not output text" },
        { type: "output_text", text: "second" },
      ] },
      { type: "function_call", arguments: "{}" },
      { type: "message", content: [{ type: "output_text", text: "third" }] },
    ],
    usage: { total_tokens: 37 },
  };
  let codexCalls = 0;
  const codexProvider = async (url, opts) => {
    checkRequest(url, opts);
    codexCalls++;
    return Response.json(completed);
  };
  const out = await connect(codex, codexProvider);
  assert.equal(out.reply, "first [gizli]\nsecond\nthird");
  assert.equal(out.tokens, 37);
  assert.equal(codexCalls, 1);

  // Incomplete, failed and non-text results must never look successful.
  for (const response of [
    { ...completed, status: "incomplete" },
    { ...completed, status: "failed" },
    { ...completed, output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] },
    { ...completed, output: null },
  ]) {
    const value = await connect(codex, async (url, opts) => {
      checkRequest(url, opts);
      return Response.json(response);
    });
    assert(value.error && !value.reply);
  }
  const regular = await connect(
    { ...codex, model: "gpt-4o-mini" },
    async (url, opts) => {
      assert.equal(url, "https://api.openai.com/v1/chat/completions");
      assert.deepEqual(JSON.parse(opts.body), {
        model: "gpt-4o-mini", messages, max_completion_tokens: 4096,
      });
      return Response.json({
        choices: [{ message: { content: "ordinary" } }],
        usage: { total_tokens: 12 },
      });
    },
  );
  assert.equal(regular.reply, "ordinary");
  assert.equal(regular.tokens, 12);

  const owner = {
    id: "codex-owner", label: "Mock", keys: { openai: key },
    rules: { openai: {
      model: codex.model, enabled: true, preferred: ["code"],
      daily: 2, monthly: 3, rate: 2,
    } },
  };
  const routed = { profiles: [owner] };
  let writes = 0;
  const commit = async () => { writes++; };
  for (const options of [
    { task: "code", messages },
    { service: "openai", model: codex.model, messages },
  ]) {
    const previous = codexCalls;
    const result = await routeChat(routed, owner, options, commit, async (url, opts) => {
      assert.equal(owner.usage.openai.day.requests, previous);
      return codexProvider(url, opts);
    });
    assert.equal(result.reply, out.reply);
  }
  assert.equal(writes, 4);
  assert.equal(codexCalls, 3);
  assert.equal(owner.usage.openai.day.tokens, 74);
  assert.equal(owner.usage.openai.day.requests, 2);
  assert(Math.abs(owner.usage.openai.day.cost - 74 * 2 / 1e6) < 1e-12);
  const blocked = await routeChat(routed, owner, {
    service: "openai", model: codex.model, messages,
  }, commit, codexProvider);
  assert(blocked.error && !blocked.reply);
  assert.equal(codexCalls, 3);

  // An incomplete paid attempt must be reserved once, never retried as success.
  owner.usage = {};
  let incompleteCalls = 0;
  const incomplete = await routeChat(routed, owner, {
    service: "openai", model: codex.model, messages,
  }, commit, async (url, opts) => {
    checkRequest(url, opts);
    incompleteCalls++;
    return Response.json({ ...completed, status: "incomplete" });
  });
  assert(incomplete.error && !incomplete.reply);
  assert.equal(incompleteCalls, 1);
  assert.equal(owner.usage.openai.day.requests, 1);
  for (const period of [owner.usage.openai.day, owner.usage.openai.month]) {
    assert.equal(period.tokens, 37);
    assert.equal(period.measured, 1);
    assert(Math.abs(period.cost - 37 * 2 / 1e6) < 1e-12);
  }
  console.log("Codex response parsing, legacy route, redaction, quota and no-retry OK");
  console.log("AI routing OK");
})();
