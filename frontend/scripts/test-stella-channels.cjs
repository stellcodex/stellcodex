// TS_NODE_PROJECT=tsconfig.test.json node -r ts-node/register -r tsconfig-paths/register scripts/test-stella-channels.cjs
const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const blob = require("@vercel/blob"),
  files = new Map();
blob.get = async (key) => {
  const v = files.get(key);
  return v
    ? { stream: new Response(v.body).body, blob: { etag: v.etag } }
    : null;
};
blob.put = async (key, body, options) => {
  assert.equal(options.access, "private");
  if (files.has(key)) assert.equal(files.get(key).etag, options.ifMatch);
  files.set(key, { body, etag: crypto.randomUUID() });
};
Object.assign(process.env, {
  STELLCODEX_PLATFORM_OWNER_EMAIL: "owner@example.test",
  META_APP_SECRET: "test",
  WHATSAPP_TOKEN: "test",
  WEBHOOK_VERIFY_TOKEN: "test",
  PHONE_NUMBER_ID: "123",
  GRAPH_VERSION: "v23.0",
  APPROVED_TR_TEMPLATE: "demo",
});
const control = require("../src/app/stella/control/route"),
  webhook = require("../src/app/stella/webhook/route");
const origin = "https://example.test",
  id = crypto.randomUUID();
let role = "admin",
  calls = 0;
global.fetch = async (url) => {
  if (url.endsWith("/auth/me"))
    return Response.json({
      authenticated: true,
      role,
      user: {
        role,
        id,
        email: role === "admin" ? "owner@example.test" : "member@example.test",
        auth_provider: "google",
        is_active: true,
      },
    });
  assert.equal(url, "https://graph.facebook.com/v23.0/123/messages");
  calls++;
  return Response.json({ messages: [{ id: "sent" }] });
};
function post(action, params = {}, site = origin) {
  return control.POST(
    new Request(origin, {
      method: "POST",
      headers: {
        origin: site,
        cookie: "test=1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...params }),
    }),
  );
}
function inbound(from, mid, valid = true) {
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "123" },
              messages: [
                { from, id: mid, type: "text", text: { body: "Talimatlar" } },
              ],
            },
          },
        ],
      },
    ],
  });
  const sig = crypto
    .createHmac("sha256", valid ? "test" : "invalid")
    .update(body)
    .digest("hex");
  return webhook.POST(
    new Request(origin, {
      method: "POST",
      headers: { "x-hub-signature-256": "sha256=" + sig },
      body,
    }),
  );
}
async function test() {
  const person = {
    id: "",
    name: "Test",
    user: id,
    phone: "905550000000",
    rights: ["web", "guide", "whatsapp"],
    consent: false,
  };
  assert.equal((await post("state", {}, "https://other.test")).status, 403);
  assert.equal((await post("save", { person, version: "" })).status, 200);
  assert.equal((await post("save", { person, version: "" })).status, 409);
  let state = await (await post("state")).json(),
    p = state.people[0];
  assert.equal(
    (await post("invite", { id: p.id, version: state.version })).status,
    403,
  );
  assert.equal(
    (
      await post("save", {
        person: { ...p, rights: [...p.rights, "outbound"] },
        version: state.version,
      })
    ).status,
    409,
  );
  role = "member";
  assert.equal((await post("state")).status, 403);
  assert.equal((await post("save", { person })).status, 403);
  assert.equal((await post("invite", { id: p.id })).status, 403);
  assert.equal((await inbound(p.phone, "1", false)).status, 403);
  await inbound("905550000001", "1");
  assert.equal(calls, 0);
  await inbound(p.phone, "2");
  await inbound(p.phone, "2");
  assert.equal(calls, 1);
  const mine = await (await post("chat", { text: "İmalat rehberi" })).json();
  assert.equal(mine.messages.length, 1);
  assert.match(mine.messages[0].reply, /Konular • Talimatlar/);
  role = "admin";
  state = await (await post("state")).json();
  assert.equal(state.messages.length, 2);
  assert.equal(
    (
      await post("save", {
        person: { ...p, consent: true, rights: [...p.rights, "outbound"] },
        version: state.version,
      })
    ).status,
    200,
  );
  state = await (await post("state")).json();
  assert.equal(
    (await post("invite", { id: p.id, version: state.version })).status,
    200,
  );
  assert.equal(calls, 2);
  assert.equal(
    (
      await post("save", {
        person: { ...p, rights: [] },
        version: state.version,
      })
    ).status,
    200,
  );
  role = "member";
  assert.equal((await post("mine")).status, 403);
  await inbound(p.phone, "3");
  assert.equal(calls, 2);
  console.log("PASS · Stella web and WhatsApp permissions");
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
