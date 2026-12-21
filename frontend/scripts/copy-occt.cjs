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

for (const file of [
  "dxf/dist/dxf.js","dxf/LICENSE",
  "pdfjs-dist/build/pdf.worker.min.mjs","pdfjs-dist/LICENSE",
  "@mlightcad/libredwg-web/dist/libredwg-web.js",
  "@mlightcad/libredwg-web/wasm/libredwg-web.js",
  "@mlightcad/libredwg-web/wasm/libredwg-web.wasm",
]) {
  const dest=path.join("public/readers",file);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join("node_modules",file),dest);
}

// Pyodide runs only inside the optional, standalone OpenSW converter.
for (const name of ["pyodide.js","pyodide.asm.js","pyodide.asm.wasm","python_stdlib.zip","pyodide-lock.json"]) {
  fs.mkdirSync("public/readers/python",{recursive:true});
  fs.copyFileSync("node_modules/pyodide/"+name,"public/readers/python/"+name);
}

fs.copyFileSync("node_modules/libarchive-wasm/dist/libarchive.wasm","public/readers/libarchive.wasm");
require("esbuild").buildSync({
  entryPoints:["scripts/archive.js"],bundle:true,platform:"browser",
  external:["fs","path","crypto","module","url"],outfile:"public/readers/archive.js"
});
require("esbuild").buildSync({
 entryPoints:["scripts/convert-cad.js"],bundle:true,platform:"browser",
 external:["/readers/*"],minify:true,outfile:"public/readers/convert-cad.js"
});
for(const file of ["@node-projects/acad-ts/LICENSE","gifenc/LICENSE.md","pdf-lib/LICENSE.md"]){
 const dest=path.join("public/readers",file);
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.copyFileSync(path.join("node_modules",file),dest);
}
