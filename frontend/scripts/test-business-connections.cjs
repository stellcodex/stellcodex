process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const {
  begin,
  finish,
  checkIdentity,
  renewAccess,
} = require("../src/server/socialAccounts");
const { overview } = require("../src/server/connectionVault");
const { postInput } = require("../src/server/socialPublish");
(async () => {
  const app = { id: "test-app", secret: "synthetic-secret" };
  for (const network of ["business", "pinterest"]) {
    const google = network === "business";
    const { url, pending } = begin(
      network,
      "https://www.stellcodex.com/owner-connections/callback",
      app,
      true,
      true,
    );
    const oauth = new URL(url);
    assert.equal(
      oauth.searchParams.get("scope"),
      google
        ? "https://www.googleapis.com/auth/business.manage"
        : "user_accounts:read",
    );
    assert.equal(pending.publishing, false);
    assert.equal(pending.engage, false);
    assert.equal(pending.state.length, 64);
    assert(!url.includes(app.secret));
    let calls = 0;
    const mock = async (url, opts) => {
      calls++;
      assert.equal(opts.redirect, "error");
      if (opts.method === "POST") {
        assert.equal(
          url,
          google
            ? "https://oauth2.googleapis.com/token"
            : "https://api.pinterest.com/v5/oauth/token",
        );
        if (google && opts.body.has("code"))
          assert.equal(opts.body.get("code_verifier"), pending.verifier);
        if (!google) {
          assert(opts.headers.Authorization.startsWith("Basic "));
          assert(!opts.body.has("client_secret"));
        }
        return Response.json({
          access_token: "synthetic-token",
          refresh_token: "synthetic-refresh",
          expires_in: 3600,
        });
      }
      assert.equal(
        new URL(url).hostname,
        google
          ? "mybusinessaccountmanagement.googleapis.com"
          : "api.pinterest.com",
      );
      assert.equal(opts.headers.Authorization, "Bearer synthetic-token");
      return Response.json(
        google
          ? { accounts: [{ accountName: "Demo", name: "accounts/123" }] }
          : { id: "987", username: "Demo", follower_count: 21 },
      );
    };
    const a = await finish(pending, "code", mock, app);
    assert.equal(calls, 2);
    assert.equal(a.label, "Demo");
    assert(!a.publishing);
    assert(a.metrics.includes(google ? "1" : "21"));
    const p = { id: "p", label: "demo", keys: {}, social: { [network]: a } };
    const info = overview({ profiles: [p] }, p);
    assert.equal(info.identities[0].accounts[0].targets[network], 1);
    assert(!JSON.stringify(info).includes("synthetic"));
    assert(
      !postInput.safeParse({ kind: "save", text: "no", channel: network })
        .success,
    );
    a.expires = 0;
    let writes = 0;
    await renewAccess(
      network,
      a,
      app,
      async () => {
        writes++;
      },
      mock,
    );
    assert.equal(writes, 1);
    assert(!a.publishing);
    await assert.rejects(
      checkIdentity(
        network,
        a,
        app,
        async () => {},
        async () =>
          Response.json(
            google
              ? { accounts: [{ accountName: "Other", name: "accounts/111" }] }
              : { id: "888", username: "Other" },
          ),
      ),
    );
  }
  console.log(
    "Pinterest and Business Profile OAuth, isolation, refresh and read-only contracts OK",
  );
})();
