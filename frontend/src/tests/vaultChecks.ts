import { addProfile, overview, type Store } from "../server/connectionVault";
import assert from "node:assert/strict";
import {
  seal,
  unseal,
  summary,
  vaultPath,
  validState,
} from "../server/connectionVault";
import { exchange, loginUrl, callback } from "../server/metaConnections";
export const vaultChecks: Array<[string, () => Promise<void>]> = [
  [
    "multi-account-isolation",
    async () => {
      const store: Store = { profiles: [] };
      for (let i = 0; i < 25; i++) {
        const p = addProfile(store, "Hesap " + i)!;
        p.keys.openai = "secret-" + i;
        p.meta = { token: "token-" + i, expires: 100, pages: [] };
        p.pending = { state: "state-" + i, expires: Date.now() + 10000 };
      }
      assert.equal(new Set(store.profiles.map((p) => p.id)).size, 25);
      assert.equal(addProfile(store, "overflow"), undefined);
      const v = await unseal(
        vaultPath("owner"),
        "multi-account-test",
        await seal(vaultPath("owner"), "multi-account-test", store),
      );
      delete v.profiles[0].keys.openai;
      assert.equal(v.profiles[9].keys.openai, "secret-9");
      assert.equal(v.profiles[9].meta.token, "token-9");
      assert.ok(!validState(v.profiles[9], "state-0"));
      assert.ok(
        !JSON.stringify(overview(v, v.profiles[9])).includes("secret-"),
      );
    },
  ],
  [
    "vault-owner-bound-round-trip",
    async () => {
      const password = "test-only-long-passphrase";
      const path = vaultPath("owner1");
      const value = {
        keys: { openai: "sample-credential" },
        app: { id: "12345", secret: "example-app-secret" },
        meta: { token: "example-access-token", pages: [], expires: 1 },
      };
      const store = { profiles: [{ ...value, id: "1", label: "first" }] };
      const encrypted = await seal(path, password, store);
      assert.notEqual(encrypted, await seal(path, password, store));
      assert.deepEqual(await unseal(path, password, encrypted), store);
      const publicData = JSON.stringify(summary(value));
      for (const secret of [
        value.keys.openai,
        value.app.secret,
        value.meta.token,
        password,
      ]) {
        assert.ok(!publicData.includes(secret));
        assert.ok(!Buffer.from(encrypted, "base64").includes(secret));
      }
      assert.deepEqual(summary(value).saved, ["openai"]);
      await assert.rejects(unseal(path, "another-password", encrypted));
      await assert.rejects(unseal(vaultPath("owner2"), password, encrypted));
      const broken = Buffer.from(encrypted, "base64");
      broken[broken.length - 1] ^= 1;
      await assert.rejects(unseal(path, password, broken.toString("base64")));
    },
  ],
  [
    "meta-state-and-permissions",
    async () => {
      const state = "f".repeat(64);
      const v = { keys: {}, pending: { state, expires: Date.now() + 10000 } };
      assert.ok(validState(v, state));
      assert.ok(!validState(v, "b".repeat(64)));
      assert.ok(!validState({ keys: {} }, state));
      v.pending.expires = 0;
      assert.ok(!validState(v, state));
      const url = new URL(loginUrl("12345", state));
      assert.equal(url.origin, "https://www.facebook.com");
      assert.equal(url.searchParams.get("redirect_uri"), callback);
      assert.equal(url.searchParams.get("state"), state);
      assert.equal(
        url.searchParams.get("scope"),
        "pages_show_list,pages_read_engagement,instagram_basic",
      );
    },
  ],
  [
    "meta-exchange-and-page-discovery",
    async () => {
      let calls = 0;
      const mock: typeof fetch = async (url, options) => {
        const target = new URL(String(url));
        assert.equal(target.origin, "https://graph.facebook.com");
        assert.equal(options.redirect, "error");
        assert.ok(!target.search.includes("secret"));
        calls++;
        if (calls <= 2) {
          const body = new URLSearchParams(String(options.body));
          assert.equal(body.get("client_secret"), "app-secret");
          assert.equal(
            body.get(calls === 1 ? "code" : "fb_exchange_token"),
            calls === 1 ? "sample-code" : "short",
          );
          return Response.json({
            access_token: calls === 1 ? "short" : "long",
            expires_in: 3600,
          });
        }
        assert.equal(
          new Headers(options.headers).get("authorization"),
          "Bearer long",
        );
        if (calls === 3)
          return Response.json({
            data: [
              {
                id: "42",
                name: "Page",
                instagram_business_account: { username: "demo" },
              },
            ],
            paging: {
              next: "https://example.invalid",
              cursors: { after: "next" },
            },
          });
        assert.equal(target.searchParams.get("after"), "next");
        return Response.json({ data: [{ id: "43", name: "Second" }] });
      };
      const app = { id: "12345", secret: "app-secret" };
      const result = await exchange(app, "sample-code", mock);
      assert.equal(result.pages.length, 2);
      assert.equal(result.pages[0].instagram, "demo");
      assert.equal(result.token, "long");
      await assert.rejects(
        exchange(app, "bad", async () => new Response(null, { status: 400 })),
      );
    },
  ],
];
