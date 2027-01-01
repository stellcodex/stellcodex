import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";

test("owner route: deny, persist request and handoff, reject stale writes and outages", async (t) => {
  const hooks = registerHooks({
    resolve(s, ctx, next) {
      if (s === "server-only")
        return {
          shortCircuit: true,
          url: "data:text/javascript,export default {}",
        };
      if (s === "@/server/projectStorage")
        return {
          shortCircuit: true,
          url: new URL("../src/server/projectStorage.ts", import.meta.url).href,
        };
      if (s === "@/lib/server/studioOwner")
        return {
          shortCircuit: true,
          url: "data:text/javascript,export const studioOwner = r => r.headers.get('test-owner')",
        };
      if (s === "@/lib/admin/projectBoard")
        return {
          shortCircuit: true,
          url: new URL("../src/lib/admin/projectBoard.ts", import.meta.url)
            .href,
        };
      return next(s, ctx);
    },
  });
  t.after(() => hooks.deregister());
  const { POST } = await import(
    "../src/app/owner-connections/progress/route.ts"
  );
  const send = (body, owner = "owner") =>
    POST(
      new Request("https://example.org/", {
        method: "POST",
        headers: { "test-owner": owner },
        body: JSON.stringify(body),
      }),
    );
  process.env.STELL_PROGRESS_API_ORIGIN = "http://backend:8000";
  process.env.STELL_PROGRESS_SERVICE_TOKEN = randomUUID();
  let state = { board: null, revision: "" };
  const transport = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url.pathname, "/api/v1/project-progress");
    assert.equal(
      opts.headers.Authorization,
      "Bearer " + process.env.STELL_PROGRESS_SERVICE_TOKEN,
    );
    const data = JSON.parse(opts.body);
    assert.match(data.owner, /^[0-9a-f]{64}$/);
    if (!data.read)
      state = { board: data.board, revision: randomUUID().replaceAll("-", "") };
    return Response.json(state);
  });
  const read = { read: true };
  assert.equal((await send(read, "")).status, 403);
  assert.equal(transport.mock.callCount(), 0);
  assert.equal((await send(read)).status, 200);
  const write = {
    actor: "C06",
    revision: "",
    action: {
      kind: "request",
      title: "Deneme",
      description: "Kontrol",
      category: "Panel",
      priority: "Normal",
      target_deadline: "",
      related_phase_id: "",
      attachment_or_ref: "",
      expected_outcome: "",
    },
  };
  assert.equal((await send(write)).status, 200);
  assert.equal((await send(write)).status, 409);
  assert.equal(
    (
      await send({
        ...write,
        revision: state.revision,
        action: {
          kind: "note",
          id: "aws",
          action: "Devrediyorum",
          what_i_did: "Kontrol",
          stopped_at: "Yayın",
          next_step: "Test",
        },
      })
    ).status,
    200,
  );
  const { board } = await (await send(read)).json();
  assert.ok(board.owner_requests.some((x) => x.title === "Deneme"));
  assert.ok(board.handoff_board.some((x) => x.agent_identity === "C06"));
  delete process.env.STELL_PROGRESS_SERVICE_TOKEN;
  assert.equal((await send(read)).status, 503);
  delete process.env.STELL_PROGRESS_API_ORIGIN;
  transport.mock.mockImplementation(async (url, opts) => {
    assert.equal(url, "https://13.62.18.174/stell-owner/progress");
    assert.equal(opts.redirect, "error");
    assert.deepEqual(opts.headers, {
      Origin: "https://www.stellcodex.com",
      Cookie: "stellcodex_session=synthetic",
      "Content-Type": "application/json",
    });
    return Response.json(state);
  });
  const relay = (origin, cookie) =>
    POST(
      new Request("https://www.stellcodex.com/owner-connections/progress", {
        method: "POST",
        headers: { "test-owner": "owner", origin, cookie },
        body: JSON.stringify(read),
      }),
    );
  assert.equal(
    (await relay("https://foreign.invalid", "stellcodex_session=synthetic"))
      .status,
    403,
  );
  assert.equal(
    (await relay("https://www.stellcodex.com", "unrelated=x")).status,
    403,
  );
  assert.equal(
    (
      await relay(
        "https://www.stellcodex.com",
        "unrelated=x; stellcodex_session=old; stellcodex_session=synthetic; other=y",
      )
    ).status,
    200,
  );
  transport.mock.mockImplementation(
    async () => new Response(null, { status: 409 }),
  );
  assert.equal(
    (await relay("https://www.stellcodex.com", "stellcodex_session=synthetic"))
      .status,
    409,
  );
});
