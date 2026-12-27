process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { processPost, postInput } = require("../src/server/socialPublish");
(async () => {
  const p = { id: "profile", posts: [] };
  let writes = 0,
    calls = 0;
  const run = (input) =>
    processPost(
      { profiles: [p] },
      p,
      postInput.parse(input),
      async () => {
        writes++;
      },
      async () => {
        calls++;
        throw Error("blocked");
      },
    );
  const draft = {
    channel: "x",
    text: "Test",
    campaign: "Mart",
    planned: Date.now() + 3600000,
  };
  const batch = (items) => run({ kind: "batch", items });
  assert(
    !postInput.safeParse({
      kind: "batch",
      items: [{ ...draft, approved: true }],
    }).success,
  );
  assert((await batch([draft, { channel: "youtube", text: "video" }])).error);
  assert.equal(writes, 0);
  await batch([draft, { ...draft, planned: draft.planned + 86400000 }]);
  assert.equal(writes, 1);
  assert.equal(p.posts.length, 2);
  assert(
    p.posts.every(
      (x) => x.status === "draft" && !x.approved && !x.scheduledFor,
    ),
  );
  const id = p.posts[0].id;
  const revise = (revision, text) =>
    run({ kind: "revise", id, revision, draft: { ...draft, text } });
  await revise(id, "v1");
  assert((await revise(id, "stale")).error);
  assert.equal(p.posts[0].versions[0].text, "Test");
  assert(
    (
      await run({
        kind: "publish",
        approved: true,
        id,
        revision: id,
        destination: "x",
      })
    ).error,
  );
  for (let i = 2; i <= 8; i++) await revise(p.posts[0].revision, "v" + i);
  assert.equal(p.posts[0].versions.length, 5);
  assert.equal(p.posts[0].versions[0].text, "v7");
  p.posts[0].status = "scheduled";
  assert((await revise(p.posts[0].revision, "blocked")).error);
  const { conflicts } = require("../src/server/socialPublish");
  p.posts[0].scheduledFor = "one";
  assert(conflicts({ profiles: [p] }, draft, "one"));
  assert(!conflicts({ profiles: [p] }, draft, "two"));
  assert(
    !conflicts(
      { profiles: [p] },
      { ...draft, planned: draft.planned + 60000 },
      "one",
    ),
  );
  const recover = {
    kind: "recoverable",
    id,
    draft,
    variants: { linkedin: "LinkedIn" },
  };
  const original = JSON.stringify(p.posts);
  for (let i = 0; i < 7; i++)
    await run({ ...recover, id: require("node:crypto").randomUUID() });
  await run(recover);
  await run(recover);
  assert.equal(p.recovery.length, 5);
  assert.equal(p.recovery[0].variants.linkedin, "LinkedIn");
  assert(
    !postInput.safeParse({ ...recover, draft: { ...draft, approved: true } })
      .success,
  );
  await run({ kind: "discardRecovery", id });
  assert.equal(p.recovery.length, 4);
  assert.equal(JSON.stringify(p.posts), original);
  assert.equal(calls, 0);
  console.log(
    "Atomic drafts, history, stale approvals and schedule isolation OK",
  );
})();
