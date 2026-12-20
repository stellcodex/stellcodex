const fs = require("node:fs");
const path = require("node:path");
const source = path.dirname(require.resolve("occt-import-js"));
fs.mkdirSync("public/occt", {recursive:true});
for (const name of ["occt-import-js.js","occt-import-js.wasm","license.occt-import-js.txt","license.occt.txt"]) {
  fs.copyFileSync(path.join(source,name), path.join("public/occt",name));
}
const meshopt = path.dirname(require.resolve("meshoptimizer"));
for (const name of ["meshopt_simplifier.js", "LICENSE.md"]) {
  fs.copyFileSync(path.join(meshopt, name), path.join("public/occt", name));
}
