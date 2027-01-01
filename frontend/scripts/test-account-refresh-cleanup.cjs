"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { removeBrowserFixture } = require("./account-refresh-cleanup.cjs");
const failure = (code) => Object.assign(new Error(code), { code });

test("transient Chromium profile contention retries and removes only the fixture", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "stell-cleanup-test-"));
  const profile = path.join(parent, "profile");
  const unrelated = path.join(parent, "keep");
  try {
    await fs.mkdir(profile);
    await fs.writeFile(path.join(profile, "Default"), "fixture");
    await fs.writeFile(unrelated, "keep");
    const errors = ["ENOTEMPTY", "EBUSY", "EPERM"];
    const delays = [];
    let attempts = 0;
    await removeBrowserFixture(profile, async (directory, options) => {
      assert.equal(directory, profile);
      assert.deepEqual(options, { recursive: true, force: true });
      const index = attempts++;
      if (index < errors.length) throw failure(errors[index]);
      await fs.rm(directory, options);
    }, async (ms) => { delays.push(ms); });
    assert.equal(attempts, 4);
    assert.deepEqual(delays, [200, 400, 600]);
    await assert.rejects(fs.stat(profile), { code: "ENOENT" });
    assert.equal(await fs.readFile(unrelated, "utf8"), "keep");
    await removeBrowserFixture(profile);
  } finally {
    await fs.rm(parent, { recursive: true, force: true });
  }
});

test("persistent contention fails after a bounded wait", async () => {
  const error = failure("ENOTEMPTY");
  let attempts = 0;
  const delays = [];
  await assert.rejects(removeBrowserFixture("fixture", async () => {
    attempts++;
    throw error;
  }, async (ms) => { delays.push(ms); }), (e) => e === error);
  assert.equal(attempts, 11);
  assert.equal(delays.length, 10);
  assert.equal(delays.reduce((a, b) => a + b, 0), 11000);
});

test("unrelated errors are not retried or swallowed", async () => {
  const error = failure("EACCES");
  let attempts = 0;
  await assert.rejects(removeBrowserFixture("fixture", async () => {
    attempts++;
    throw error;
  }, async () => assert.fail("unexpected retry")), (e) => e === error);
  assert.equal(attempts, 1);
});
