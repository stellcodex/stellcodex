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
  console.log("AI routing OK");
})();
