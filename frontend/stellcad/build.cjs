const fs = require("node:fs");
const out = "public/stellcad-engine";
fs.mkdirSync(out, { recursive: true });
for (const [pkg, files] of Object.entries({
  "occt-wasm": [
    "dist/occt-wasm.wasm",
    "LICENSE-APACHE",
    "LICENSE-MIT",
    "LICENSE_LGPL_21.txt",
    "OCCT_LGPL_EXCEPTION.txt",
    "SOURCE.txt",
    "LICENSE_RAPIDJSON.txt",
  ],
  "manifold-3d": ["manifold.wasm", "LICENSE"],
})) {
  for (const f of files)
    fs.copyFileSync(
      "node_modules/" + pkg + "/" + f,
      out + "/" + f.split("/").pop(),
    );
}
require("esbuild").buildSync({
  entryPoints: ["stellcad/core-engine/worker.ts"],
  outfile: out + "/worker.js",
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  external: ["node:*", "fs", "module", "path", "url"],
});
