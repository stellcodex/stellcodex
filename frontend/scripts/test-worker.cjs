process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
process.env.VERCEL_ENV = "production";
process.env.STELL_SOCIAL_WORKER_KEY = "synthetic-worker";
const blobs = new Map(),
  jobs = [];
for (const [pkg, mock] of Object.entries({
  "@vercel/blob": {
    get: async (k) =>
      blobs.has(k) ? { stream: new Response(blobs.get(k)).body } : null,
    put: async (k, v, opts) => {
      assert.equal(opts.access, "private");
      if (blobs.has(k) && !opts.allowOverwrite) throw Error("conflict");
      blobs.set(k, v);
    },
    list: async ({ prefix }) => ({
      blobs: [...blobs.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((pathname) => ({ pathname })),
    }),
    del: async (k) => blobs.delete(k),
  },
  "@vercel/queue": {
    send: async (topic, msg, opts) => jobs.push({ topic, msg, opts }),
  },
})) {
  require(pkg);
  require.cache[require.resolve(pkg)].exports = mock;
}
const {
  namespace,
  revisions,
  encode,
  decode,
  workerState,
} = require("../src/server/socialRuntime");
const { tick } = require("../src/server/socialWorker");
const { listenAction, scan } = require("../src/server/socialListening");
const { sentiment } = require("../src/lib/admin/listening");
(async () => {
  const id = namespace("test"),
    r = revisions(id, "test");
  const make = (status, approved) => ({
    id: randomUUID(),
    channel: "x",
    status,
    approved,
    scheduledFor: "person",
    text: "scheduled",
    planned: Date.now() - 100,
  });
  const p = {
    id: "test",
    label: "hidden",
    keys: { openai: "hidden-key" },
    social: {
      drive: { token: "hidden-drive" },
      x: {
        subject: "person",
        publishing: true,
        token: "dummy-x",
        expires: Date.now() + 1e7,
      },
    },
    posts: [
      make("scheduled", Date.now() - 5000),
      make("draft"),
      make("scheduled"),
    ],
  };
  const { approvalHash } = require("../src/server/socialPublish");
  p.posts[0].approvalHash = approvalHash(p.id, p.posts[0], "person");
  const expired = make("scheduled", Date.now() - 2000000);
  expired.planned -= 1000000;
  expired.approvalHash = approvalHash(p.id, expired, "person");
  p.posts.push(expired);
  const store = {
    profiles: [p],
    background: { since: Date.now() },
    threads: [{ id: "private-chat" }],
  };
  await r.save(1, await encode(r.slot(1), id, store, "demo"));
  const worker = await workerState(id);
  assert(!/private-chat|hidden/.test(JSON.stringify(worker.store)));
  let sent = 0;
  global.fetch = async (url, opts) => {
    if (url.includes("search/recent"))
      return Response.json({
        data: [{ id: "tweet", text: "harika", created_at: "2026-12-25" }],
      });
    assert.equal(url, "https://api.x.com/2/tweets");
    assert.equal(opts.method, "POST");
    sent++;
    return Response.json({ data: { id: "accepted" } });
  };
  await tick(id);
  await tick(id);
  assert.equal(sent, 1);
  assert(!JSON.stringify(jobs).includes("dummy-x"));
  const latest = await r.read(),
    full = await decode(latest.file, id, latest.encrypted, "demo");
  assert.equal(
    full.profiles[0].posts.find((x) => x.id === expired.id).status,
    "blocked",
  );
  assert.equal(full.profiles[0].posts[0].status, "published");
  assert.equal(full.background.events.length, 2);
  assert.equal(
    full.background.slots.reduce((n, s) => n + s.runs, 0),
    2,
  );
  assert.equal(
    full.background.slots.reduce((n, s) => n + s.failures, 0),
    1,
  );
  assert.deepEqual(
    full.background.events.map((e) => e.ok),
    [true, false],
  );
  assert(full.background.next > full.background.last);
  assert(full.background.success && full.profiles[0].posts[0].completed);
  assert.equal(full.profiles[0].keys.openai, "hidden-key");
  assert.equal(full.profiles[0].social.drive.token, "hidden-drive");
  p.monitor = { terms: ["brand"], enabled: true, sources: ["x"], rows: [] };
  await scan(store, p, async () => {});
  assert.equal(sentiment(p.monitor.rows[0].text), "Olumlu");
  p.interactions = [
    { account: "person", id: "x:person:public:123", source: "x", text: "test" },
  ];
  const { listenInput } = require("../src/server/socialListening");
  for (const flag of ["read", "priority", "archived"]) {
    const mark = { kind: "mark", id: p.interactions[0].id, flag, value: true };
    assert(!listenInput.safeParse({ ...mark, flag: "answer" }).success);
    assert(
      (await listenAction(store, { interactions: [] }, mark, async () => {}))
        .error,
    );
    await listenAction(store, p, listenInput.parse(mark), async () => {});
    assert.equal(p.interactions[0][flag], true);
    await listenAction(store, p, { ...mark, value: false }, async () => {});
    assert.equal(p.interactions[0][flag], false);
  }
  assert.equal(sent, 1);
  const reply = {
    kind: "reply",
    approved: true,
    text: "hello",
    id: p.interactions[0].id,
  };
  assert(
    (
      await listenAction(
        store,
        p,
        { ...reply, approved: false },
        async () => {},
      )
    ).error,
  );
  assert.equal(sent, 1);
  await listenAction(store, p, reply, async () => {});
  assert(p.interactions[0].answeredAt);
  await listenAction(store, p, reply, async () => {});
  assert.equal(sent, 2);
  console.log(
    "Worker isolation, approval, deduplication, monitoring and reply tests passed",
  );
})();
