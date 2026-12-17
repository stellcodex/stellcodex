import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import ts from "typescript";
import { createRequire } from "node:module";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BoxGeometry, Mesh, Group } from "three";
const req=createRequire(import.meta.url), ex={exports:{}};
const code=await readFile(new URL("../src/components/sample/CadSampleCpuProjection.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.deepEqual(compiled.diagnostics,[]);
new Function("require","module","exports",compiled.outputText)(req,ex,ex.exports);
const {projectDemo}=ex.exports;
const cases=await Promise.all(["plate-36f2ad9b.glb","assembly-07146cfb.glb"].map(async name=>[name,(await readFile(new URL("../public/demo-cad/"+name,import.meta.url))).toString("base64")]));
const measure=(points)=>Math.max(...points.flatMap(p=>p.points.map(p=>p[0])))-Math.min(...points.flatMap(p=>p.points.map(p=>p[0])));
for(const [name,b64] of cases){
 const b=Buffer.from(b64,"base64");
 const g=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),"");
 const assembly=name.startsWith("assembly");
 const start={mode:assembly?"assembly":"part",turn:0,zoom:1,section:null,selected:null};
 const base=projectDemo(g.scene,start);
 assert.deepEqual(base.dimensions.map(Math.round),assembly?[88,30,10]:[40,30,10]);
 assert.equal(base.facets.length,assembly?240:120);
 assert(base.facets.every((p,i,a)=>!i || a[i-1].depth>=p.depth));
 const turned=projectDemo(g.scene,{...start,turn:Math.PI/6});
 assert.notDeepEqual(turned.facets,base.facets);
 const zoomed=projectDemo(g.scene,{...start,zoom:1.4});
 assert(measure(zoomed.facets)>measure(base.facets)*1.2);
 const clipped=projectDemo(g.scene,{...start,section:50});
 assert(clipped.facets.length<base.facets.length);
 assert.deepEqual(clipped.dimensions,base.dimensions);
 if(assembly) {
   const selected=projectDemo(g.scene,{...start,selected:"Plaka-1"});
   assert.equal(selected.facets.filter(x=>x.selected).length,120);
   assert.equal(selected.facets.filter(x=>!x.selected).length,120);
   // At the centered WebGL +X plane, only Plaka-2 survives, even when rotated.
   for (const turn of [0,Math.PI/6]) {
     const negative = projectDemo(g.scene,{...start,turn,section:50,selected:"Plaka-1"});
     const positive = projectDemo(g.scene,{...start,turn,section:50,selected:"Plaka-2"});
     assert.equal(negative.facets.length,120);
     assert(negative.facets.every(x=>!x.selected));
     assert.equal(positive.facets.length,120);
     assert(positive.facets.every(x=>x.selected));
   }
 }
 assert.throws(()=>projectDemo(g.scene,{...start,zoom:Infinity}),/Invalid demo view/);
 assert.throws(()=>projectDemo(new Group(),start),/Empty demo model/);
 const tooMany=new Group();for(let i=0;i<140;i++)tooMany.add(new Mesh(new BoxGeometry(1,1,1)));
 assert.throws(()=>projectDemo(tooMany,start),/Demo triangle budget exceeded/);
 console.log(name,"triangles",base.facets.length,"clipped",clipped.facets.length,"dimensions",base.dimensions.map(Math.round),"measured geometry, rotation, zoom, section, highlighting and bounded fail-closed cases");
}
