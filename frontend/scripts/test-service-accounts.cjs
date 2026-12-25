process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { inspectAccount } = require("../src/server/infrastructure");
const { providerBalance } = require("../src/server/providerBalance");
const { identity, begin } = require("../src/server/socialAccounts");
(async () => {
  const fixtures = {
    github: { login: "owner" },
    vercel: { user: { username: "owner" } },
    render: [{ owner: { name: "owner" } }],
    neon: { name: "owner" },
    cloudflare: { success: true, result: { status: "active" } },
    kaggle: { active: true, username: "owner" },
    huggingface: { name: "owner" },
    aws: "<Account>123456789012</Account>",
  };
  for (const [vendor, fixture] of Object.entries(fixtures)) {
    const r = await inspectAccount(
      vendor,
      { token: "fake-test-token", accessId: "EXAMPLEACCESSKEY" },
      async (req, opts) => {
        assert.equal(opts.redirect, "error");
        assert.equal(opts.cache, "no-store");
        if (vendor === "aws") {
          assert(
            req.headers.get("Authorization").startsWith("AWS4-HMAC-SHA256"),
          );
          return new Response(fixture);
        }
        assert.equal(opts.headers.Authorization, "Bearer fake-test-token");
        return Response.json(fixture);
      },
    );
    assert(r.label && !r.label.includes("fake-test-token"));
    await assert.rejects(
      inspectAccount(
        vendor,
        { token: "fake-test-token", accessId: "EXAMPLEACCESSKEY" },
        async () => new Response("", { status: 401 }),
      ),
    );
  }
  const bal = await providerBalance("openrouter", "fake", async (url) =>
    Response.json({
      data: url.endsWith("credits")
        ? { total_credits: 12, total_usage: 2.5 }
        : { usage: 3, limit_remaining: 7, usage_daily: 0.2, usage_monthly: 2 },
    }),
  );
  assert(
    bal.text.includes("9.5 USD") &&
      bal.text.includes("7 USD") &&
      bal.text.includes("0.2 USD"),
  );
  const drive = begin(
    "drive",
    "https://stellcodex.com/owner-connections/callback",
    { id: "fake", secret: "test" },
  );
  assert.equal(new URL(drive.url).searchParams.get("access_type"), "offline");
  assert(
    (
      await identity("drive", "test", async () =>
        Response.json({
          user: { displayName: "demo" },
          storageQuota: { usage: "1000000000", limit: "15000000000" },
        }),
      )
    ).includes("1 GB / 15 GB"),
  );
  console.log("Service measurements and OAuth OK");
})();
