process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { processPost, postInput } = require("../src/server/socialPublish");
const { overview } = require("../src/server/connectionVault");
const { begin, checkIdentity } = require("../src/server/socialAccounts");
const { channels } = require("../src/lib/admin/social");
(async () => {
  const p = {
    id: "p",
    label: "test",
    keys: {},
    social: {},
    meta: {
      token: "secret-meta",
      expires: Date.now() + 1e8,
      publishing: true,
      pages: [{ id: "100", instagramId: "200", name: "Page", instagram: "IG" }],
    },
  };
  const store = { profiles: [p] };
  let requests = 0,
    locked = false;
  const mock = async (url, opts) => {
    assert(locked);
    requests++;
    if (opts.method === "PUT") return Response.json({ id: "youtube_id" });
    if (url.includes("upload/youtube"))
      return new Response(null, {
        headers: {
          location:
            "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=SECRET",
        },
      });
    if (url.includes("fields=access_token"))
      return Response.json({
        access_token: "secret-page",
        instagram_business_account: { id: "200" },
      });
    if (url.includes("fields=status_code"))
      return Response.json({ status_code: "FINISHED" });
    if (url.includes("tiktok"))
      return Response.json({
        error: { code: "ok" },
        data: { publish_id: "v:xyz" },
      });
    return Response.json({ id: "123", data: { id: "123" } });
  };
  const run = (input, request = mock) =>
    processPost(
      store,
      p,
      postInput.parse(input),
      async () => {
        locked = p.posts[0].status === "sending";
      },
      request,
    );
  for (const channel of channels) {
    if (!["facebook", "instagram"].includes(channel)) {
      const auth = new URL(
        begin(
          channel,
          "https://stellcodex.com/owner-connections/callback",
          { id: "fake", secret: "synthetic" },
          true,
        ).url,
      );
      assert.match(
        auth.searchParams.get("scope"),
        /tweet.write|video.upload|youtube.upload|w_member_social/,
      );
      p.social[channel] = {
        subject: "abc",
        token: "secret-token",
        expires: Date.now() + 1e8,
        publishing: true,
        label: "user",
      };
    }
    const before = requests;
    await run({
      kind: "save",
      channel,
      text: "hello",
      title: "video",
      visibility: "private",
      media: "https://example.com/video.mp4",
    });
    assert.equal(requests, before);
    const post = p.posts[0];
    const approval = {
      kind: "publish",
      id: post.id,
      destination:
        channel === "facebook"
          ? "100"
          : channel === "instagram"
            ? "200"
            : "abc",
      approved: true,
      revision: post.id,
      chunks:
        channel === "youtube"
          ? [
              require("node:crypto")
                .createHash("sha256")
                .update("abc")
                .digest("hex"),
            ]
          : undefined,
      size: 3,
    };
    assert(!postInput.safeParse({ ...approval, approved: false }).success);
    assert((await run({ ...approval, destination: "wrong" })).error);
    assert.equal(requests, before);
    await run(approval);
    assert.equal(
      post.status,
      channel === "youtube"
        ? "uploading"
        : channel === "tiktok"
          ? "inbox"
          : "published",
    );
    assert(!JSON.stringify(overview(store, p)).match(/SECRET|secret-/));
    if (channel === "youtube") {
      assert(
        (await run({ kind: "chunk", offset: 1, id: post.id, data: "YWJj" }))
          .error,
      );
      const beforeChunk = requests;
      assert(
        (await run({ kind: "chunk", offset: 0, id: post.id, data: "ZGVm" }))
          .error,
      );
      assert.equal(requests, beforeChunk);
      await run({ kind: "chunk", offset: 0, id: post.id, data: "YWJj" });
      assert.equal(post.status, "uploaded");
    }
    const count = requests;
    assert((await run(approval)).error);
    assert.equal(requests, count);
  }
  await run({
    kind: "save",
    channel: "x",
    text: "later",
    planned: Date.now() + 60000,
  });
  const post = p.posts[0],
    id = post.id;
  const schedule = {
    kind: "publish",
    approved: true,
    schedule: true,
    revision: id,
    destination: "abc",
    id,
  };
  await run(schedule);
  assert.equal(post.status, "scheduled");
  assert((await run({ kind: "dispatch", id })).error);
  await run({ kind: "cancel", id });
  assert.equal(post.status, "draft");
  assert((await run(schedule)).error);
  assert.equal(post.history.length, 2);
  await run({ ...schedule, revision: post.revision });
  const clock = Date.now,
    due = post.planned,
    count = requests;
  Date.now = () => due + 1;
  for (const [field, changed] of Object.entries({
    planned: due - 1,
    text: "changed",
    channel: "linkedin",
    media: "https://example.com/other",
    scheduledFor: "other",
    approvalHash: undefined,
  })) {
    const old = post[field];
    post[field] = changed;
    assert((await run({ kind: "dispatch", id })).error, field);
    post[field] = old;
  }
  assert.equal(requests, count);
  await run({ kind: "dispatch", id });
  Date.now = clock;
  assert.equal(post.status, "published");
  assert((await run({ kind: "dispatch", id })).error);
  await run({ kind: "save", channel: "x", text: "timeout" });
  const next = p.posts[0];
  await run(
    { ...schedule, id: next.id, revision: next.id, schedule: false },
    async () => {
      throw Error("offline");
    },
  );
  assert.equal(next.status, "uncertain");
  const { readInbox } = require("../src/server/socialInbox");
  p.meta.comments = true;
  for (const feed of ["x", "youtube", "facebook", "instagram"]) {
    const rows = await readInbox(
      store,
      p,
      feed,
      "100",
      async () => {},
      async (url, opts) => {
        assert.equal(opts.redirect, "error");
        if (url.includes("fields=access_token"))
          return Response.json({
            access_token: "secret-page",
            instagram_business_account: { id: "200" },
          });
        if (feed === "x") return Response.json({ data: [{ text: "ok" }] });
        if (feed === "youtube")
          return Response.json({
            items: [
              {
                snippet: {
                  topLevelComment: { snippet: { textDisplay: "ok" } },
                },
              },
            ],
          });
        return Response.json({
          data: [{ comments: { data: [{ text: "ok", message: "ok" }] } }],
        });
      },
    );
    assert.equal(rows[0].text, "ok");
    assert(!JSON.stringify(rows).includes("secret"));
  }
  const a = { refresh: "old", expires: 0, client: "fake", label: "test" };
  let persisted = false;
  await checkIdentity(
    "x",
    a,
    { id: "fake", secret: "secret" },
    async () => {
      persisted = true;
    },
    async (url, opts) => {
      if (opts.method === "POST")
        return Response.json({
          access_token: "rotated",
          refresh_token: "new",
          expires_in: 7200,
        });
      assert(persisted);
      return Response.json({
        data: {
          id: "abc",
          username: "test",
          public_metrics: { followers_count: 100 },
        },
      });
    },
  );
  assert.equal(a.refresh, "new");
  assert(a.metrics.includes("100"));
  console.log(
    "All six social adapters, approval checks, scheduling, rotation and duplicate prevention OK",
  );
})();
