const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createAdaptiveRenderController, adaptiveDpr } = require("../src/components/viewer/adaptiveRender.ts");

function harness() {
  let time = 0, id = 0, phase = "fast";
  const tasks = new Map(), history = [];
  const c = createAdaptiveRenderController({
    onPhase: (next) => { phase = next; history.push(next); },
    schedule: (callback, delay) => { const token = ++id; tasks.set(token, { callback, at: time + delay }); return token; },
    cancel: (token) => tasks.delete(token),
  });
  function advance(ms) {
    const target = time + ms;
    while (true) {
      const pending = [...tasks].filter(([, t]) => t.at <= target).sort((a,b) => a[1].at - b[1].at)[0];
      if (!pending) break;
      const [token, task] = pending;
      tasks.delete(token);
      time = task.at;
      task.callback();
    }
    time = target;
  }
  return { c, advance, get phase() { return phase; }, get pending() { return tasks.size; }, history };
}

// First quality frame after exactly 1 second, then no recurrent work.
{
  const h = harness();
  h.c.setEnabled(true); assert.equal(h.phase, "settling");
  h.advance(999); assert.equal(h.phase, "settling");
  h.advance(1); assert.equal(h.phase, "studio"); assert.equal(h.pending, 0);
  h.advance(60_000); assert.deepEqual(h.history, ["settling", "studio"]);
}
// Active orbit/touch drag cancels high quality until drag ends and full idle period passes.
{
  const h = harness();
  h.c.setEnabled(true); h.advance(1000);
  h.c.start(); assert.equal(h.phase, "fast"); assert.equal(h.pending, 0);
  h.c.change(); h.advance(5000); assert.equal(h.phase, "fast");
  h.c.end(); h.advance(999); assert.equal(h.phase, "settling");
  h.advance(1); assert.equal(h.phase, "studio");
}
// Wheel burst, programmatic fit and resize restart the single timer.
{
  const h = harness();
  h.c.setEnabled(true); h.advance(850); h.c.change();
  h.advance(850); h.c.change(); h.advance(999);
  assert.equal(h.phase, "settling"); assert.equal(h.pending, 1);
  h.advance(1); assert.equal(h.phase, "studio");
  h.c.start(); h.c.end(); h.advance(600); h.c.start(); h.c.change(); h.c.end();
  h.advance(999); assert.equal(h.phase, "settling");
  h.advance(1); assert.equal(h.phase, "studio");
}
// Hidden page, disabling, unmount: all pending work cancelled.
{
  const h = harness();
  h.c.setEnabled(true); h.advance(800);
  h.c.setVisible(false); assert.equal(h.phase, "paused"); assert.equal(h.pending, 0);
  h.advance(10000); h.c.setVisible(true); assert.equal(h.phase, "settling");
  h.advance(1000); assert.equal(h.phase, "studio");
  h.c.setEnabled(false); assert.equal(h.phase, "fast"); assert.equal(h.pending, 0);
  h.c.setEnabled(true); h.c.dispose(); h.advance(10000);
  assert.equal(h.pending, 0);
  const length = h.history.length; h.c.change(); h.c.setEnabled(true); h.advance(10000);
  assert.equal(h.history.length, length);
}
// DPI constraints: economy under 0.9 MP, idle under 3 MP.
for (const [w,h,dpr] of [[390,844,3], [1920,1080,1], [2560,1440,2], [3840,2160,2], [7680,4320,1]]) {
  const fast = adaptiveDpr(w,h,dpr,false), studio = adaptiveDpr(w,h,dpr,true);
  assert.ok(fast > 0 && studio > fast);
  assert.ok(w*h*fast*fast <= 900000 + 0.001);
  assert.ok(w*h*studio*studio <= 3000000 + 0.001);
}
// Contract guards: actual shared viewer wiring, no continuous frame loop, no auto-server call.
const read = (p) => fs.readFileSync(path.join(__dirname,"../src",p),"utf8");
const canvas = read("components/viewer/ViewerCanvas.tsx");
const workspace = read("components/product/ViewerWorkspace.tsx");
const screen = read("components/viewer/ViewerScreen.tsx");
assert.match(canvas, /frameloop="demand"/);
assert.match(canvas, /onStart=\{onStartMotion\}/);
assert.match(canvas, /onChange=\{onCameraChange\}/);
assert.match(canvas, /onEnd=\{onEndMotion\}/);
assert.match(canvas, /dpr=\{adaptive.dpr\}/);
assert.match(canvas, /if \(!studio \|\| !highQuality\) return/);
assert.match(canvas, /if \(!cachedEnvironment.current\)/);
assert.match(canvas, /const \[renderRequested,setRenderRequested\] = React.useState\(false\)/);
assert.match(canvas, /const studio = renderRequested/);
assert.match(canvas, /React.useEffect\(\(\) => setRenderRequested\(false\), \[fullscreen\]\)/);
assert.match(canvas, /setRenderRequested\(false\);adaptive.start\(\)/);
assert.match(canvas, /setRenderRequested\(v=>!v\)/);
assert.doesNotMatch(canvas, /fullscreen\s*\?\s*"adaptive"/);
assert.match(canvas, /onClick=\{\(\) => void serverRender\(\)\}/);
assert.match(workspace, /<ViewerCanvas\s+fullscreen=\{full \|\| expanded\}/);
assert.match(screen, /<ViewerCanvas\s+fullscreen=\{fullscreen.active\}/);
console.log("adaptive-render: 4 scheduler scenarios, 5 DPI profiles, integration contracts PASS");
