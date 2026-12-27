const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname,"../src/components",p),"utf8");
const canvas = read("viewer/ViewerCanvas.tsx");
const product = read("product/ViewerWorkspace.tsx");
const cube = read("viewer/CadNavigation.tsx");
// Model always owns the remaining height. Menus are in flow, not an overlay covering the model.
assert.match(canvas, /data-cad-workspace/);
assert.match(canvas, /<nav aria-label="CAD araçları"[^>]*grid-cols-5/);
assert.match(canvas, /className="relative min-h-0 flex-1 overflow-hidden" data-cad-viewport/);
assert.match(canvas, /data-cad-status/);
assert.ok(canvas.indexOf("data-cad-panel") < canvas.indexOf("data-cad-viewport"));
assert.ok(canvas.indexOf("data-cad-status") > canvas.indexOf("</Canvas>"));
assert.doesNotMatch(canvas, /absolute inset-x-2 top-2 z-10 flex w-fit/);
// Part tree is closed by default and a drawer on mobile, not a permanent bottom panel.
assert.match(product, /\[showParts, setShowParts\] = React.useState\(false\)/);
assert.match(product, /data-cad-parts className="absolute inset-y-0 left-0/);
assert.match(product, /data-cad-header className="flex shrink-0 flex-nowrap/);
assert.match(product, /h-\[max\(420px,calc\(100dvh_-_9rem\)\)\]/);
assert.doesNotMatch(product, /h-\[35%\]/);
// Orientation reflects the live quaternion; face clicks issue actual view operations outside the canvas.
assert.match(cube, /orientation.clone\(\).invert\(\)/);
assert.match(cube, /onClick=\{\(\)=>onView\(f.normal\)\}/);
assert.match(canvas, /controls\?\.addEventListener\("change",report\)/);
assert.match(canvas, /<CadOrientation ref=\{cube\} onView=\{chooseView\}/);
assert.match(canvas, /<gridHelper/);
assert.match(canvas, /material.roughness = neutralFinish \? 0.42 : base.roughness/);
assert.match(canvas, /material.color.copy\(base.color\)/);
// Only decomposed STEP bodies are eligible; visual separation does not leak into CAD export or measurement.
assert.match(canvas, /separateAssembly = Boolean\(assembly && \/\\\.ste\?p\$/);
assert.match(canvas, /p.mesh.position.copy\(p.base\).addScaledVector/);
assert.match(canvas, /return \(\)=>\{for\(const p of separatedParts\)p.mesh.position.copy\(p.base\)/);
assert.match(canvas, /if \(exploded\) \{setMessage\("Dışa aktarmadan önce montajı birleştirin/);
assert.match(canvas, /if\(exploded\)setExploded\(false\);toggle\(!measuring\)/);
assert.match(canvas, /setExploded\(v=>!v\);toggle\(false\);setPicks\(\[\]\)/);
assert.match(canvas, /if\(!node\)return null/);
assert.match(canvas, /frameloop="demand"/);
console.log("cad-workspace: responsive shell, orientation control, render preservation and visual-only assembly guards PASS");
