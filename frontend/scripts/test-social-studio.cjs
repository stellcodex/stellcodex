process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { compose } = require("../src/server/socialStudio");
(async () => {
  const p = { id: "current", keys: { openai: "synthetic-only" } },
    other = { id: "other", keys: { gemini: "synthetic-only" } };
  const input = {
    service: "openai",
    model: "gpt-4.1-mini",
    id: randomUUID(),
    prompt: "Bir fikir",
    issued: Date.now(),
    approved: true,
  };
  let calls = 0,
    commits = 0;
  const run = (patch) =>
    compose(
      { profiles: [p, other] },
      p,
      { ...input, ...patch },
      async () => {
        commits++;
      },
      async (url, opts) => {
        calls++;
        assert.equal(commits, 1);
        assert.equal(url, "https://api.openai.com/v1/chat/completions");
        assert.equal(JSON.parse(opts.body).messages.length, 1);
        return Response.json({ choices: [{ message: { content: "Öneri" } }] });
      },
    );
  for (const patch of [
    { approved: false },
    { issued: Date.now() - 360000 },
    { model: "different" },
    { service: "gemini", model: "gemini-2.5-flash" },
    { tool: "publish" },
  ])
    assert((await run(patch)).error);
  assert.equal(calls, 0);
  assert.equal((await run({})).reply, "Öneri");
  assert((await run({})).error);
  assert.equal(calls, 1);
  assert(!p.posts);
  console.log(
    "Studio approval, expiry, replay, profile scope and no publishing OK",
  );
})();
