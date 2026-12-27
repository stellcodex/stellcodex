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
const copies = new Map();
const latest = new Map();

const hang = () => new Promise(() => {});
require.cache[pkg].exports = {
  ...sdk,
  del: async (key) => [key].flat().forEach((k) => copies.delete(k)),
  list: async ({ prefix }) => ({
    hasMore: false,
    blobs: [...copies.keys()]
      .filter((k) => k.startsWith(prefix))
      .map((pathname) => ({ pathname })),
  }),
  head: async () => {
    checks++;
    if (mode === "absent") throw new sdk.BlobNotFoundError();
    if (mode === "timeout") return hang();
    if (mode === "error" || mode === "fallback") throw Error("offline");
    return {};
  },
  get: async (key) => {
    if (copies.has(key))
      return {
        stream: new Response(copies.get(key)).body,
        blob: { etag: "v2" },
      };
    reads++;
    if (mode === "error" || mode === "timeout") throw Error("offline");
    if (mode === "read-error") throw Error("offline");
    const stream =
      mode === "stall" ? new ReadableStream({}) : new Response(data).body;
    return { stream, blob: { etag: mode === "no-etag" ? "" : "v1" } };
  },
  put: async (key, body, opts) => {
    if (key.startsWith("owner-revisions/")) {
      assert.equal(opts.access, "private");
      assert.equal(opts.allowOverwrite, false);
      assert.equal(opts.addRandomSuffix, false);
      if (copies.has(key)) throw new sdk.BlobPreconditionFailedError();
      const prefix = key.split("/").slice(0, -1).join("/");
      const previous = latest.get(prefix);
      latest.set(prefix, key);
      writes++;
      if (mode === "race" || mode === "occupied") {
        const current = await vault.unseal(
          previous,
          password,
          copies.get(previous),
        );
        current.profiles[0].label = "Concurrent edit";
        if (mode === "occupied")
          current.profiles[0].keys.mistral = "other-existing-key";
        copies.set(key, await vault.seal(key, password, current));
        mode = "updated";
        throw new sdk.BlobPreconditionFailedError();
      }
      copies.set(key, body);
      return;
    }
    if (
      key.startsWith("owner-chats/") ||
      key.includes(".versions/") ||
      key.startsWith("owner-devices/")
    ) {
      assert.equal(opts.access, "private");
      assert.equal(opts.addRandomSuffix, false);
      if (copies.has(key)) assert.equal(opts.ifMatch, "v2");
      else assert.equal(opts.allowOverwrite, false);
      copies.set(key, body);
      return;
    }
    throw new Error("Original must remain immutable");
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
    origin: "https://stellcodex.com",
  };
  if (cookie)
    headers.cookie =
      typeof cookie === "string" ? "test=1; " + cookie : "test=1";
  const res = await POST(
    new Request("https://stellcodex.com/owner-connections/vault", {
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
  assert.equal(reads, 2);
  await call("fallback", "status", 200);
  await call("stall", "unlock", 503, { password });
  await call("read-error", "unlock", 503, { password });
  await call("existing", "create", 409, { password });
  await call("wrong", "unlock", 403, { password: "wrong-test-password" });
  const summary = await (
    await call("valid", "unlock", 200, { password })
  ).json();
  assert.equal(summary.profiles[0].count, 2);
  assert(!JSON.stringify(summary).includes("synthetic-"));
  const freshPassword = "second-unique-passphrase";
  await call(
    "anonymous",
    "resetVault",
    403,
    { password: freshPassword },
    false,
  );
  await call("short", "resetVault", 422, { password: "short" });
  const fresh = await (
    await call("reset", "resetVault", 200, { password: freshPassword })
  ).json();
  assert.deepEqual(fresh.saved, []);
  assert.deepEqual(
    (await (await call("listing", "versions", 200)).json()).versions,
    [fresh.generation],
  );
  const target = { password: freshPassword, generation: fresh.generation };
  await call("bad-path", "unlock", 422, {
    ...target,
    generation: "../original",
  });
  await call("old-password", "unlock", 403, { ...target, password });
  await call("rename-new", "renameProfile", 200, {
    ...target,
    profile: fresh.profile,
    label: "New",
  });
  assert.equal(
    (await (await call("new", "unlock", 200, target)).json()).profiles[0].label,
    "New",
  );
  assert.equal(data, initial);
  assert.equal(
    (await (await call("old", "unlock", 200, { password })).json()).saved
      .length,
    2,
  );
  const rename = { password, profile: profile.id, label: "Demo 2" };
  assert.equal(writes, 1);
  await call("no-etag", "renameProfile", 200, rename);
  assert.equal(data, initial);
  const currentStore = async () => {
    const key = [...latest.values()].at(-1);
    return vault.unseal(key, password, copies.get(key));
  };
  assert.deepEqual((await currentStore()).profiles[0].keys, profile.keys);
  const opened = await call("device", "unlock", 200, {
    password,
    remember: true,
  });
  const header = opened.headers.get("set-cookie");
  assert(header.includes("HttpOnly") && !header.includes(password));
  const ticket = header.split(";")[0];
  assert(
    (await (await call("resume", "resume", 200, {}, ticket)).json()).active,
  );
  await call(
    "wrong version",
    "selectProfile",
    400,
    { profile: profile.id, generation: "1234567890123-" + "a".repeat(24) },
    ticket,
  );
  await call("forget", "forget", 200, {}, ticket);
  assert.equal(
    (await (await call("revoked", "resume", 200, {}, ticket)).json()).active,
    false,
  );
  const authFetch = global.fetch;
  const fields = { password, profile: profile.id };
  const prepared = await (
    await call("ten", "prepareProfiles", 200, fields)
  ).json();
  assert.equal(prepared.profiles.length, 10);
  assert.equal(prepared.routes.length, 2);
  assert(!JSON.stringify(prepared).includes("synthetic-"));
  const policy = {
    daily: 1,
    monthly: 3,
    model: "demo",
    rate: 2,
    preferred: ["code"],
    enabled: true,
  };
  await call("policy", "setPolicy", 200, {
    ...fields,
    policy,
    target: profile.id,
    service: "openai",
  });
  await call("disabled", "setPolicy", 200, {
    ...fields,
    policy: { ...policy, enabled: false },
    target: profile.id,
    service: "gemini",
  });
  const auto = {
    ...fields,
    task: "code",
    messages: [{ role: "user", content: "test" }],
  };
  let calls = 0;
  global.fetch = async (url, opts) => {
    if (String(url).endsWith("/auth/me")) return authFetch();
    calls++;
    return Response.json({
      usage: { total_tokens: 42 },
      choices: [{ message: { content: "answer" } }],
    });
  };
  const reply = await (
    await call("auto", "automatic", 200, {
      ...auto,
      thread: "227d11f8-c385-4d89-a681-b6f1c6f4ced1",
      revision: 0,
    })
  ).json();
  assert.equal(reply.reply, "answer");
  assert.equal(reply.revision, 1);
  const thread = reply.threads[0].id;
  const openedThread = await (
    await call("history", "openThread", 200, { ...fields, thread })
  ).json();
  assert.equal(openedThread.thread.messages[1].content, "answer");
  await call("stale", "automatic", 409, { ...auto, thread, revision: 0 });
  assert.equal(reply.routes[0].meter.day.tokens, 42);
  assert(!JSON.stringify(reply).includes("synthetic-"));
  assert((await (await call("limit", "automatic", 200, auto)).json()).error);
  assert.equal(calls, 1);

  // A selected model must continue the same encrypted thread, not start a new one.
  await call("enable-manual-model", "setPolicy", 200, {
    ...fields,
    policy: { ...policy, model: "demo-manual" },
    target: profile.id,
    service: "gemini",
  });
  const manual = {
    ...fields,
    service: "gemini",
    model: "demo-manual",
    thread,
    messages: [
      { role: "user", content: "test" },
      { role: "assistant", content: "answer" },
      { role: "user", content: "continue with selected model" },
    ],
  };
  global.fetch = async (url, opts) => {
    if (String(url).endsWith("/auth/me")) return authFetch();
    assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
    assert(String(url).includes("/models/demo-manual:generateContent"));
    const payload = JSON.parse(opts.body);
    assert.deepEqual(payload.contents.map(m => m.parts[0].text), [
      "test", "answer", "continue with selected model",
    ]);
    calls++;
    return Response.json({
      usageMetadata: { totalTokenCount: 30 },
      candidates: [{ content: { parts: [{ text: "manual answer" }] } }],
    });
  };
  await call("stale-manual", "chat", 409, { ...manual, revision: 0 });
  assert.equal(calls, 1);
  const continued = await (
    await call("manual-continuation", "chat", 200, { ...manual, revision: 1 })
  ).json();
  assert.equal(continued.reply, "manual answer");
  assert.equal(continued.revision, 2);
  assert.equal(continued.threads.length, 1);
  assert.equal(continued.threads[0].id, thread);
  assert.equal(continued.routes.find(e => e.service === "gemini").meter.day.tokens, 30);
  assert(!JSON.stringify(continued).includes("synthetic-"));
  assert.equal(calls, 2);
  const restoredThread = await (
    await call("history-after-model-switch", "openThread", 200, { ...fields, thread })
  ).json();
  assert.equal(restoredThread.thread.version, 2);
  assert.deepEqual(restoredThread.thread.messages, [
    ...manual.messages, { role: "assistant", content: "manual answer" },
  ]);
  for (const [key, value] of copies.entries()) {
    if (key.startsWith("owner-chats/")) {
      assert(!value.includes("continue with selected model"));
      assert(!value.includes("manual answer"));
    }
  }
  await call("delete-stale-revision", "deleteThread", 409, { ...fields, thread, revision: 1 });
  const quota = await (
    await call("manual-quota", "chat", 200, { ...manual, revision: 2 })
  ).json();
  assert(quota.error && !quota.reply);
  assert.equal(calls, 2);
  await call("delete", "deleteThread", 200, { ...fields, thread, revision: 2 });
  global.fetch = async (url) =>
    String(url).endsWith("/auth/me")
      ? authFetch()
      : Response.json({ login: "demo" });
  const infra = { ...fields, vendor: "github" };
  const saved = await (
    await call("connect", "infraConnect", 200, {
      ...infra,
      credential: { token: "synthetic-github" },
    })
  ).json();
  assert.equal(saved.integrations.github.label, "demo");
  assert(!JSON.stringify(saved).includes("synthetic-"));
  const measured = await (
    await call("measure", "measure", 200, { ...fields, manual: true })
  ).json();
  assert.equal(measured.integrations.github.label, "demo");
  assert(!JSON.stringify(measured).includes("synthetic-"));
  await call("remove", "infraRemove", 200, infra);
  global.fetch = authFetch;
  for (const [network, identity] of Object.entries({
    business: { accounts: [{ accountName: "demo", name: "accounts/123" }] },
    pinterest: { id: "987", username: "demo" },
    x: { data: { username: "demo" } },
    youtube: { items: [{ snippet: { title: "demo" } }] },
    linkedin: { name: "demo" },
    drive: { user: { displayName: "demo" } },
    tiktok: { data: { user: { display_name: "demo" } } },
  })) {
    const prefix = "STELL_" + network.toUpperCase();
    process.env[prefix + "_CLIENT_ID"] = "test-id";
    process.env[prefix + "_CLIENT_SECRET"] = "test-secret";
    const args = { ...fields, network };
    if (network === "youtube") {
      delete process.env[prefix + "_CLIENT_ID"];
      delete process.env[prefix + "_CLIENT_SECRET"];
      await call(network, "socialStart", 503, args);
      const setup = await (
        await call(network, "socialStart", 200, {
          ...args,
          application: {
            id: "demo.apps.googleusercontent.com",
            secret: "synthetic-secret",
          },
        })
      ).json();
      assert(!JSON.stringify(setup).includes("synthetic-secret"));
      const overview = await (
        await call(network, "unlock", 200, { password })
      ).json();
      assert(overview.available.includes(network));
      assert(!JSON.stringify(overview).includes("synthetic-secret"));
    }
    const start = await (await call(network, "socialStart", 200, args)).json();
    if (network === "youtube")
      assert.equal(
        new URL(start.url).searchParams.get("client_id"),
        "demo.apps.googleusercontent.com",
      );
    assert.equal(
      new URL(start.url).searchParams.get("redirect_uri"),
      "https://stellcodex.com/owner-connections/callback",
    );
    const grant = { ...args, state: start.state, code: "test-code" };
    await call(network, "socialFinish", 409, {
      ...grant,
      state: "0".repeat(64),
    });
    global.fetch = async (url, opts) =>
      String(url).endsWith("/auth/me")
        ? authFetch()
        : Response.json(
            opts.method === "POST"
              ? { access_token: "synthetic-token", expires_in: 3600 }
              : identity,
          );
    const result = await (
      await call(network, "socialFinish", 200, grant)
    ).json();
    assert.equal(result.social[network].label, "demo");
    assert(!JSON.stringify(result).includes("synthetic-"));
    await call(network, "socialFinish", 409, grant);
    if (network !== "drive") {
      await call(network, "socialCheck", 403, args);
      await call(network, "socialMaintain", 403, {
        ...fields,
        platform: network,
      });
      await call(network, "checkNext", 403, { ...fields, platform: network });
    }
    await call(network, "socialCheck", 200, { ...args, readApproved: true });
    const control = { ...fields, platform: network, readApproved: true };
    await call(network, "socialLimit", 200, {
      ...control,
      limit: 2,
      target: profile.id,
    });
    await call(network, "checkNext", 200, control);
    await call(network, "checkNext", 400, control);
    await call(network, "socialRemove", 200, args);
    global.fetch = authFetch;
  }
  const { connect } = require("../src/server/ownerConnections");
  const result = await connect(
    { action: "models", service: "qwen", key: "synthetic-key" },
    async (url) => {
      assert.equal(
        url,
        "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
      );
      return Response.json({ data: [{ id: "qwen-plus" }] });
    },
  );
  assert.deepEqual(result.models, ["qwen-plus"]);
  let validations = 0;
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/me")) return authFetch();
    validations++;
    return Response.json({ data: [{ id: "example" }] });
  };
  const save = { ...fields, key: "example-synthetic-key", service: "qwen" };
  await call("race", "save", 200, save);
  await call("occupied", "save", 409, { ...save, service: "mistral" });
  const updated = (await currentStore()).profiles[0];
  assert.equal(data, initial);
  assert.equal(updated.keys.qwen, save.key);
  assert.equal(updated.keys.mistral, "other-existing-key");
  assert.equal(updated.keys.openai, "synthetic-openai");
  assert.equal(updated.label, "Concurrent edit");
  assert.equal(validations, 2);
  console.log("OK: isolated storage, both synthetic keys preserved");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
