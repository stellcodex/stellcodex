process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { executeTool, toolSchema } = require("../src/server/aiTools");
(async () => {
  const store = {
    profiles: [
      {
        id: "a",
        keys: { openai: "fake-test-openai", gemini: "fake-test-gemini" },
      },
    ],
  };
  let writes = 0;
  async function run(tool, data) {
    return executeTool(
      store,
      "a",
      toolSchema.parse(tool),
      async () => writes++,
      async (url, opts) => {
        assert.equal(opts.redirect, "error");
        if (opts.method === "POST") assert(writes > 0);
        if (tool.mode === "read")
          assert.equal(
            JSON.parse(opts.body).input[0].content[1].type,
            "input_file",
          );
        if (tool.mode === "download") return new Response("video");
        return Response.json(data);
      },
    );
  }
  assert(
    !toolSchema.safeParse({ mode: "download", asset: "https://example.org" })
      .success,
  );
  assert(
    !toolSchema.safeParse({ mode: "read", file: "data:text/html;base64,AAAA" })
      .success,
  );
  for (const mode of ["read", "agent", "web", "draw"]) {
    const r = await run(
      { mode, prompt: "test", file: "data:application/pdf;base64,AAAA" },
      {
        output: [
          {
            content: [
              {
                text: "reply",
                annotations: [
                  { url: "javascript:test" },
                  { url: "https://example.org" },
                ],
              },
            ],
          },
        ],
        usage: { total_tokens: 12 },
      },
    );
    assert.equal(r.reply, "reply");
    assert.equal(r.sources.length, 1);
  }
  const job = "models/veo-3.1-fast-generate-preview/operations/test";
  assert.equal(
    (await run({ mode: "video", prompt: "test" }, { name: job })).job,
    job,
  );
  assert.equal(
    (
      await run(
        { mode: "poll", job },
        {
          done: true,
          response: {
            generateVideoResponse: {
              generatedSamples: [
                {
                  video: {
                    uri: "https://generativelanguage.googleapis.com/v1beta/files/abcd:download?alt=media",
                  },
                },
              ],
            },
          },
        },
      )
    ).asset,
    "abcd",
  );
  assert.equal(
    await (await run({ mode: "download", asset: "abcd" })).text(),
    "video",
  );
  assert.equal(store.profiles[0].usage.openai.day.tokens, 48);
  assert.equal(store.profiles[0].usage.gemini.day.requests, 1);
  console.log("AI tools OK");
})();
