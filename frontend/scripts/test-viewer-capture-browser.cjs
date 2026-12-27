"use strict";
// Browser test using already installed Chromium and the repo lockfile.
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const {spawn,spawnSync}=require("node:child_process");
const esbuild=require("esbuild");
const frontend=path.resolve(__dirname,".."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"stell-cad-capture-"));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=20000){
  const end=Date.now()+ms;
  while(Date.now()<end){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}
  throw Error("Timeout: "+label);
}
function chrome(){
  if(process.env.CHROME_BIN&&fs.existsSync(process.env.CHROME_BIN))return process.env.CHROME_BIN;
  for(const n of ["google-chrome-stable","google-chrome","chromium","chromium-browser"]){
    const p=spawnSync("which",[n],{encoding:"utf8"});
    if(p.status===0&&p.stdout.trim())return p.stdout.trim().split(/\r?\n/)[0];
  }
  throw Error("Chromium missing; test cannot be skipped.");
}
async function connect(url){
  const ws=new WebSocket(url);let id=0;const pending=new Map();
  ws.addEventListener("message",event=>{
    const msg=JSON.parse(String(event.data)),p=pending.get(msg.id);
    if(p){pending.delete(msg.id);msg.error?p.reject(Error(JSON.stringify(msg.error))):p.resolve(msg.result);}
  });
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  return{send(method,params){
    return new Promise((resolve,reject)=>{
      const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));
      setTimeout(()=>{if(pending.delete(n))reject(Error("CDP timeout "+method));},8000).unref();
    });
  },close:()=>ws.close()};
}
async function main(){
  let server,child,cdp,logs="";
  try{
    await esbuild.build({
      entryPoints:[path.join(frontend,"scripts/viewer-capture-browser-fixture.tsx")],
      outfile:path.join(tmp,"bundle.js"),
      bundle:true,platform:"browser",format:"iife",target:"chrome110",jsx:"automatic",tsconfig:path.join(frontend,"tsconfig.json"),
      define:{"process.env.NODE_ENV":'"production"'},
      plugins:[{
        name:"isolate-unrelated-file-editors",
        setup(build){
          // ViewerCanvas imports only downloadCopy; keep its exact behavior while excluding
          // unrelated office/archive/API components from this isolated geometry-only bundle.
          build.onResolve({filter:/^\.\/FileTools$/},args=>args.importer.endsWith("ViewerCanvas.tsx")?{path:"download-copy",namespace:"fixture"}:undefined);
          build.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'export function downloadCopy(blob,name){const a=document.createElement("a");a.download=name;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}',loader:"js"}));
        }
      }]
    });
    const js=fs.readFileSync(path.join(tmp,"bundle.js"));
    server=http.createServer((req,res)=>{
      res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src blob:; style-src 'unsafe-inline'; img-src blob: data:; media-src blob:; font-src 'none';");
      if(req.url==="/bundle.js"){res.setHeader("Content-Type","application/javascript");res.end(js);}
      else if(req.url==="/"){res.setHeader("Content-Type","text/html; charset=utf-8");res.end('<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>html,body{margin:0}button{padding:5px}#root .h-full{height:100%}#root .relative{position:relative}#root .absolute{position:absolute}#root .z-10{z-index:10}#root .top-2{top:8px}#root .left-2{left:8px}#root .right-2{right:8px}#root .bg-white{background:white}#root .min-h-0{min-height:0}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
      else{res.writeHead(404);res.end();}
    });
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const url="http://127.0.0.1:"+server.address().port+"/",profile=path.join(tmp,"chrome-profile");fs.mkdirSync(profile);
    child=spawn(chrome(),["--headless=new","--disable-background-networking","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--user-data-dir="+profile,"--window-size=1280,900","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",...(process.platform==="linux"?["--no-sandbox"]:[]),url],{stdio:["ignore","ignore","pipe"]});
    child.stderr.on("data",b=>logs=(logs+b.toString()).slice(-3500));
    const port=await until(()=>{const p=path.join(profile,"DevToolsActivePort");return fs.existsSync(p)&&Number(fs.readFileSync(p,"utf8").split("\n")[0]);},"browser port");
    const page=await until(async()=>{const list=await(await fetch("http://127.0.0.1:"+port+"/json/list")).json();return list.find(p=>p.type==="page"&&p.url===url&&p.webSocketDebuggerUrl);},"fixture");
    cdp=await connect(page.webSocketDebuggerUrl);
    const result=await until(async()=>{const r=await cdp.send("Runtime.evaluate",{expression:"window.__cadCaptureResult || null",returnByValue:true});return r?.result?.value;},"fixture result",105000);
    for(const name of result.cases??[])console.log("ok - chromium CAD: "+name);
    assert.equal(result.ok,true,result.error||JSON.stringify(result));assert.equal(result.cases.length,6);
  }catch(e){console.error(logs);throw e;}
  finally{
    cdp?.close();if(child&&child.exitCode===null){child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),sleep(1500)]);}
    if(server)await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true,maxRetries:12,retryDelay:250});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
