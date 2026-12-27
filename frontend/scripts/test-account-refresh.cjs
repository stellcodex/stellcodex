"use strict";

const assert = require("node:assert/strict");
const { refreshOwnerAccounts } = require("../src/lib/admin/account-refresh.ts");

const measureResult = { notice: "ölçüldü", social: { drive: {} } };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const calls = [], notices = [];
  const state = { running: false, lastDrive: 0 };
  let visible = true, time = 7200000;
  let measure = async () => measureResult;
  let drive = async () => ({});
  function client(profile) {
    return {
      info: { profile },
      call: async (data) => {
        calls.push({ profile, ...data });
        if (data.action === "measure") return measure();
        if (data.action === "socialCheck") return drive();
        throw Error("unexpected operation: " + data.action);
      },
    };
  }
  let snapshot = { client: client("fixture-A"), busy: false, paused: false, active: true };
  return {
    calls, notices, state, client,
    change: (patch) => { snapshot = { ...snapshot, ...patch }; },
    visibility: (next) => { visible = next; },
    advance: (ms) => { time += ms; },
    measure: (fn) => { measure = fn; },
    drive: (fn) => { drive = fn; },
    refresh: (manual = false) => refreshOwnerAccounts({
      state, read: () => snapshot, visible: () => visible,
      status: (value) => notices.push(value), manual, now: () => time,
    }),
  };
}
const operations = (f) => f.calls.map((c) => c.action);
async function runAccountRefreshChecks() {
  const checks = [
    ["blocked states and hidden manual refresh do not call providers", async () => {
      for (const patch of [
        { paused: true }, { busy: true }, { active: false },
      ]) {
        const f = fixture(); f.change(patch);
        await f.refresh(); await f.refresh(true);
        assert.deepEqual(f.calls, []);
        assert.equal(f.state.running, false);
      }
      const f = fixture(); f.visibility(false);
      await f.refresh(); await f.refresh(true);
      assert.deepEqual(f.calls, []);
      assert.equal(f.state.running, false);
    }],
    ["deferred measure cannot dispatch Drive after pause; resume works", async () => {
      const f = fixture(), result = deferred();
      f.measure(() => result.promise);
      const active = f.refresh();
      assert.deepEqual(operations(f), ["measure"]);
      f.change({ paused: true });
      await f.refresh(true);
      result.resolve(measureResult); await active;
      assert.deepEqual(operations(f), ["measure"]);
      assert.equal(f.state.running, false);
      f.change({ paused: false }); f.measure(async () => measureResult);
      await f.refresh();
      assert.deepEqual(operations(f), ["measure", "measure", "socialCheck"]);
    }],
    ["deferred measure after visibility change cannot dispatch Drive", async () => {
      const f = fixture(), result = deferred();
      f.measure(() => result.promise);
      const active = f.refresh();
      f.visibility(false);
      result.resolve(measureResult); await active;
      assert.deepEqual(operations(f), ["measure"]);
      f.visibility(true); f.measure(async () => measureResult);
      await f.refresh();
      assert.deepEqual(operations(f), ["measure", "measure", "socialCheck"]);
    }],
    ["overlapping calls do not duplicate, cooldown holds, visible manual bypasses", async () => {
      const f = fixture(), result = deferred();
      f.measure(() => result.promise);
      const active = f.refresh();
      const duplicateAuto = f.refresh(), duplicateManual = f.refresh(true);
      assert.deepEqual(operations(f), ["measure"]);
      result.resolve(measureResult); await Promise.all([active, duplicateAuto, duplicateManual]);
      assert.deepEqual(operations(f), ["measure", "socialCheck"]);
      f.measure(async () => measureResult); f.advance(1000);
      await f.refresh();
      assert.deepEqual(operations(f), ["measure", "socialCheck", "measure"]);
      await f.refresh(true);
      assert.deepEqual(operations(f), ["measure", "socialCheck", "measure", "measure", "socialCheck"]);
      assert.equal(f.calls[3].manual, true);
    }],
    ["in-flight response cannot cross profile or dispatch after unmount", async () => {
      for (const change of [
        (f) => f.change({ client: f.client("fixture-B") }),
        (f) => f.change({ active: false }),
      ]) {
        const f = fixture(), result = deferred();
        f.measure(() => result.promise); const active = f.refresh();
        change(f); result.resolve(measureResult); await active;
        assert.deepEqual(operations(f), ["measure"]);
        assert.equal(f.notices.length, 1);
        assert.equal(f.state.running, false);
      }
    }],
    ["measurement and Drive errors release the lock; Drive cooldown remains", async () => {
      const f = fixture();
      f.measure(async () => { throw Error("fixture measure error"); });
      await f.refresh();
      assert.match(f.notices.at(-1), /fixture measure error/);
      assert.equal(f.state.running, false);
      f.measure(async () => measureResult);
      f.drive(async () => { throw Error("fixture Drive error"); });
      await f.refresh();
      assert.match(f.notices.at(-1), /fixture Drive error/);
      assert.equal(f.state.running, false);
      f.advance(1000); await f.refresh();
      assert.deepEqual(operations(f), ["measure", "measure", "socialCheck", "measure"]);
    }],
    ["busy state changing during in-flight measurement prevents follow-up", async () => {
      const f = fixture(), result = deferred();
      f.measure(() => result.promise);
      const active = f.refresh();
      f.change({ busy: true });
      result.resolve(measureResult); await active;
      assert.deepEqual(operations(f), ["measure"]);
      assert.equal(f.state.running, false);
    }],
  ];
  for (const [name, check] of checks) {
    await check();
    console.log("ok - account refresh: " + name);
  }
  console.log("account refresh behavioral cases: " + checks.length);
}

module.exports = { runAccountRefreshChecks };
if (require.main === module) {
  runAccountRefreshChecks().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
