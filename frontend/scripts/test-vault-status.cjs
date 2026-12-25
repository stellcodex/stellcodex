// Run in a separate process with node scripts/test-vault-status.cjs
process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert = require("node:assert/strict");
const vault = require("../src/server/connectionVault");
const pkg = require.resolve("@vercel/blob");
const sdk = require(pkg);
let mode,
  data,
  reads = 0,
  writes = 0,
  checks = 0;
const hang = () => new Promise(() => {});
require.cache[pkg].exports = {
  ...sdk,
  head: async () => {
    checks++;
    if (mode === "absent") throw new sdk.BlobNotFoundError();
    if (mode === "timeout") return hang();
    if (mode === "error") throw Error("offline");
    return {};
  },
  get: async () => {
    reads++;
    if (mode === "read-error") throw Error("offline");
    const stream =
      mode === "stall" ? new ReadableStream({}) : new Response(data).body;
    return { stream, blob: { etag: mode === "no-etag" ? "" : "v1" } };
  },
  put: async (_, body, opts) => {
    writes++;
    assert.equal(opts.ifMatch, "v1");
    data = body;
  },
};
process.env.STELLCODEX_PLATFORM_OWNER_EMAIL = "demo@example.org";
global.fetch = async () =>
  mode === "auth"
    ? hang()
    : Response.json({
        authenticated: true,
        role: "admin",
        user: {
          id: "demo",
          email: "demo@example.org",
          auth_provider: "google",
          role: "admin",
          is_active: true,
        },
      });
const { POST } = require("../src/app/owner-connections/vault/route");
const password = "test-only-password";
async function call(scenario, action, code, fields = {}, cookie = true) {
  mode = scenario;
  const headers = {
    "content-type": "application/json",
    origin: "https://example.org",
  };
  if (cookie) headers.cookie = "test=1";
  const res = await POST(
    new Request("https://example.org/owner-connections/vault", {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...fields }),
    }),
  );
  assert.equal(res.status, code, scenario);
  console.log(scenario, action, res.status);
  return res;
}
(async () => {
  const store = { profiles: [] };
  const profile = vault.addProfile(store, "Demo");
  profile.keys = { openai: "synthetic-openai", gemini: "synthetic-gemini" };
  const path = vault.vaultPath("demo");
  data = await vault.seal(path, password, store);
  const initial = data;
  await call("anonymous", "status", 403, {}, false);
  assert.equal(checks, 0);
  for (const [scenario, expected] of [
    ["present", true],
    ["absent", false],
    ["error", undefined],
    ["timeout", undefined],
    ["auth", undefined],
  ]) {
    const result = await call(
      scenario,
      "status",
      expected === undefined ? 503 : 200,
    );
    assert.equal((await result.json()).exists, expected);
  }
  assert.equal(reads, 0);
  await call("stall", "unlock", 503, { password });
  await call("read-error", "unlock", 503, { password });
  await call("existing", "create", 409, { password });
  await call("wrong", "unlock", 403, { password: "wrong-test-password" });
  const summary = await (
    await call("valid", "unlock", 200, { password })
  ).json();
  assert.equal(summary.profiles[0].count, 2);
  assert(!JSON.stringify(summary).includes("synthetic-"));
  const rename = { password, profile: profile.id, label: "Demo 2" };
  await call("no-etag", "renameProfile", 503, rename);
  assert.equal(writes, 0);
  assert.equal(data, initial);
  await call("revision", "renameProfile", 200, rename);
  assert.equal(writes, 1);
  assert.deepEqual(
    (await vault.unseal(path, password, data)).profiles[0].keys,
    profile.keys,
  );
  console.log("OK: isolated storage, both synthetic keys preserved");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
