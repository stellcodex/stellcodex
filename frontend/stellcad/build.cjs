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
  "occt-import-js": [
    "dist/occt-import-js.js",
    "dist/occt-import-js.wasm",
    "dist/license.occt-import-js.txt",
    "dist/license.occt.txt",
  ],
  "manifold-3d": ["manifold.wasm", "LICENSE"],
})) {
  for (const f of files) {
    if (f.endsWith(".wasm")) {
      const bytes = fs.readFileSync("node_modules/" + pkg + "/" + f);
      fs.writeFileSync(
        out + "/" + f.split("/").pop(),
        require("./memory.cjs")(bytes),
      );
      continue;
    }
    fs.copyFileSync(
      "node_modules/" + pkg + "/" + f,
      out + "/" + f.split("/").pop(),
    );
  }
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
fs.writeFileSync(
  out + "/NOTICE.txt",
  "STELLCAD modifies the WASM memory maximum of occt-import-js, occt-wasm and manifold-3d to 512 MiB per module. See frontend/stellcad/memory.cjs and adjacent licenses.",
);
require("esbuild").buildSync({
  entryPoints: ["stellcad/core-engine/iges.ts"],
  outfile: out + "/iges.js",
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
});
