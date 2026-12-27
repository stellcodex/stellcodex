import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import AccountRouting from "../src/components/admin/AccountRouting";

const root = createRoot(document.getElementById("root")!);
const calls: { profile: string; action: string; manual?: boolean }[] = [];
const cases: string[] = [];
const pending: (() => void)[] = [];
let deferNext = false;
let visibility: DocumentVisibilityState = "visible";

Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => visibility,
});

const clients = new Map();
function clientFor(profile: string) {
  if (!clients.has(profile)) {
    clients.set(profile, {
      info: { profile, routes: [], identities: [], threads: [] },
      call: async (data: { action: string; manual?: boolean; network?: string }) => {
        calls.push({ profile, action: data.action, manual: data.manual });
        if (data.action === "measure") {
          if (deferNext) {
            deferNext = false;
            await new Promise<void>((resolve) => pending.push(resolve));
          }
          return { notice: "fixture measurement", social: { drive: {} } };
        }
        if (data.action === "socialCheck" && data.network === "drive") return {};
        throw new Error("Unexpected fixture operation: " + data.action);
      },
    });
  }
  return clients.get(profile);
}

// The production wrapper's hidden/paused wiring is asserted in npm test.
// This fixture renders the actual AccountRouting component and UI events.
function render(paused: boolean, profile = "fixture-A") {
  flushSync(() => root.render(
    <div id="routing-wrapper" hidden={paused}>
      <AccountRouting key={"routing:" + profile} client={clientFor(profile)} accounts={true} paused={paused} />
    </div>
  ));
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const actions = () => calls.map(({ action }) => action);
function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(label + ": expected " + JSON.stringify(expected) +
      ", got " + JSON.stringify(actual));
}
async function waitFor(predicate: () => boolean, label: string) {
  const deadline = performance.now() + 5000;
  while (!predicate() && performance.now() < deadline) await sleep(20);
  if (!predicate()) throw new Error("Timed out: " + label + "; calls=" + JSON.stringify(calls));
}
function clickRefresh() {
  const b = Array.from(document.querySelectorAll("button")).find(
    (x) => x.textContent?.trim() === "Hesapları şimdi kontrol et"
  );
  if (!b) throw new Error("Actual AccountRouting refresh button missing");
  b.click();
}
function settleMeasure() {
  const resolve = pending.shift();
  if (!resolve) throw new Error("No deferred fixture measurement to settle");
  resolve();
}
function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}
function isWrapperHidden() {
  return getComputedStyle(document.getElementById("routing-wrapper")!).display === "none";
}

async function run() {
  render(true);
  equal(isWrapperHidden(), true, "hidden wrapper");
  await sleep(400);
  equal(actions(), [], "hidden mount");
  cases.push("hidden mount produces no measurement");

  deferNext = true;
  render(false);
  equal(isWrapperHidden(), false, "visible wrapper");
  await waitFor(() => pending.length === 1, "automatic visible measurement");
  equal(actions(), ["measure"], "first visible measurement");
  render(true);
  equal(isWrapperHidden(), true, "paused DOM");
  settleMeasure();
  await sleep(450);
  equal(actions(), ["measure"], "late measure while hidden");
  cases.push("deferred measure while panel hidden cannot dispatch Drive");

  render(false);
  await waitFor(() => calls.length >= 3, "resume measure and Drive");
  equal(actions(), ["measure", "measure", "socialCheck"], "resume");
  cases.push("resume performs one measurement and one Drive check");

  render(true);
  render(false);
  await waitFor(() => calls.length >= 4, "resume within cooldown");
  await sleep(100);
  equal(actions(), ["measure", "measure", "socialCheck", "measure"], "automatic cooldown");
  cases.push("automatic resume honors Drive cooldown");

  deferNext = true;
  clickRefresh();
  clickRefresh();
  await waitFor(() => pending.length === 1, "manual deferred measurement");
  equal(actions(), ["measure", "measure", "socialCheck", "measure", "measure"], "duplicate manual click");
  equal(calls[4].manual, true, "manual flag");
  settleMeasure();
  await waitFor(() => calls.length >= 6, "manual Drive");
  equal(actions(), ["measure", "measure", "socialCheck", "measure", "measure", "socialCheck"], "manual cooldown bypass");
  cases.push("real button event: duplicate blocked, manual bypasses cooldown");

  deferNext = true;
  clickRefresh();
  await waitFor(() => pending.length === 1, "visibility deferred measurement");
  setVisibility("hidden");
  settleMeasure();
  await sleep(120);
  equal(calls.length, 7, "late response when document hidden");
  clickRefresh();
  await sleep(100);
  equal(calls.length, 7, "hidden manual click");
  setVisibility("visible");
  await sleep(100);
  clickRefresh();
  await waitFor(() => calls.length >= 9, "visible manual recovery");
  equal(actions().slice(-3), ["measure", "measure", "socialCheck"], "visibility recovery");
  cases.push("synthetic visibilitychange on real document blocks follow-up and hidden click");

  deferNext = true;
  clickRefresh();
  await waitFor(() => pending.length === 1, "profile-switch deferred measurement");
  render(false, "fixture-B");
  settleMeasure();
  await waitFor(() => calls.some((x) => x.profile === "fixture-B" && x.action === "socialCheck"), "new profile");
  equal(calls.slice(9).map((x) => [x.profile, x.action]), [
    ["fixture-A", "measure"], ["fixture-B", "measure"], ["fixture-B", "socialCheck"],
  ], "profile isolation");
  cases.push("unmount/profile switch cannot dispatch stale Drive action");

  root.unmount();
  return { ok: true, cases, calls };
}
type Report = { ok: boolean; cases: string[]; calls: typeof calls; error?: string };
const target = window as unknown as { __accountBrowserResult?: Report };
run().then((result) => { target.__accountBrowserResult = result; }).catch((error) => {
  target.__accountBrowserResult = {
    ok: false, cases, calls, error: error instanceof Error ? error.stack || error.message : String(error),
  };
});
