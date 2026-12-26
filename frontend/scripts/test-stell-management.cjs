// Isolated supervisor contract. All blob, queue and HTTP operations are mocked.
process.env.TS_NODE_PROJECT="tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert=require("node:assert/strict");
const {createHmac,createHash}=require("node:crypto");
global.fetch=async()=>{throw Error("Unexpected live fetch blocked")};
process.env.VERCEL_ENV="production";
process.env.CRON_SECRET="synthetic-management-cron";
process.env.STELLCODEX_PLATFORM_OWNER_EMAIL="demo@example.org";
process.env.NEXT_PUBLIC_API_BASE_URL="/api/v1";
delete process.env.STELL_SOCIAL_WORKER_KEY;
const {INTERVAL,slotOf}=require("../src/lib/admin/managementCore");
const start=Date.UTC(2026,11,26,12,0,10);
let now=start;
Date.now=()=>now;
const current=()=>slotOf(now);
const day=slot=>Math.floor(slot/96);
const root="stell-management/v1/";
const pathFor=(scope,slot)=>root+scope+"/"+day(slot)+"/"+slot+".json";
const ownerHash=id=>createHash("sha256").update(id).digest("hex");
const blobs=new Map(),sends=[],deletes=[],operations=[];
let refuseWrites=false;
const blobPath=require.resolve("@vercel/blob"),realBlob=require(blobPath);
require.cache[blobPath].exports={
  ...realBlob,
  get:async(path,opts)=>{
    assert.equal(opts.access,"private");assert.equal(opts.useCache,false);
    operations.push(["get",path]);
    return blobs.has(path)?{stream:new Response(blobs.get(path)).body}:null;
  },
  list:async({prefix})=>{
    operations.push(["list",prefix]);
    return {hasMore:false,blobs:[...blobs.keys()].filter(k=>k.startsWith(prefix)).map(pathname=>({pathname}))};
  },
  put:async(path,body,opts)=>{
    assert.ok(path.startsWith(root));assert.equal(opts.access,"private");
    assert.equal(opts.allowOverwrite,false);assert.equal(opts.addRandomSuffix,false);
    assert.doesNotMatch(body,/synthetic-session|synthetic-device|synthetic-management-cron|payload-never-store|demo-owner/);
    operations.push(["put",path]);
    if(refuseWrites||blobs.has(path))throw Error("Synthetic write failure");
    blobs.set(path,body);
  },
  del:async(paths)=>{
    for(const p of [paths].flat()){deletes.push(p);blobs.delete(p);}
  }
};
const queuePath=require.resolve("@vercel/queue"),realQueue=require(queuePath);
require.cache[queuePath].exports={...realQueue,send:async(topic,message,opts)=>{
  assert.equal(topic,"stell-social");
  assert.deepEqual(Object.keys(message).sort(),["id","slot","ticket"]);
  assert.equal(message.id,"management");
  assert.equal(message.ticket,createHmac("sha256","synthetic-management-cron").update("stell-management:v1:"+message.slot).digest("hex"));
  assert.equal(opts.idempotencyKey,"stell-management-v1-"+message.slot);
  assert.equal(opts.retentionSeconds,86400);
  assert.ok(opts.delaySeconds>=1);
  sends.push({message,opts});
}};
const {managementReady,authorizedManagementCron,authorizedManagementJob,scheduleManagement,runManagement,ownerCheck,managementStatus,managementContext,prunePublicManagement}=require("../src/server/stellManagement");
const {POST}=require("../src/app/owner-management/route");
const {GET}=require("../src/app/owner-connections/heartbeat/route");
const cron=auth=>new Request("https://stellcodex.com/owner-connections/heartbeat",{headers:auth?{authorization:auth}:{}});
const ticket=slot=>createHmac("sha256","synthetic-management-cron").update("stell-management:v1:"+slot).digest("hex");
const cookie="session=synthetic-session; __Secure-stell-device=synthetic-device";
let ownerAuthorized=true,publicCalls=0,privateCalls=0,authCalls=0,publicDown=false;
global.fetch=async(url,opts)=>{
  const u=String(url);
  assert.equal(opts.cache,"no-store");
  if(u.endsWith("/auth/me")){
    authCalls++;
    assert.match(opts.headers.cookie,/synthetic-session/);assert.doesNotMatch(opts.headers.cookie,/synthetic-device/);
    return Response.json(ownerAuthorized?{authenticated:true,role:"admin",user:{id:"demo-owner",email:"demo@example.org",auth_provider:"google",role:"admin",is_active:true}}:{authenticated:true,role:"user",user:{id:"not-owner",email:"other@example.org",role:"user"}});
  }
  assert.equal(opts.redirect,"error");
  if(u==="https://stellcodex.com/"||u==="https://stellcodex.com/api/v1/health"){
    publicCalls++;assert.equal(opts.headers.cookie,undefined);
    if(u.endsWith("/")){assert.equal(opts.method,"HEAD");return new Response(null,{status:publicDown?503:200});}
    assert.equal(opts.method,"GET");
    return Response.json(publicDown?{error:"payload-never-store"}:{status:"ok",private:"payload-never-store"},{status:publicDown?503:200});
  }
  assert.match(u,/^https:\/\/stellcodex\.com\/api\/v1\/(?:admin\/(?:health|resources|queues)|stell-ai\/capabilities)$/);
  privateCalls++;
  assert.match(opts.headers.cookie,/synthetic-session/);assert.doesNotMatch(opts.headers.cookie,/synthetic-device/);
  if(u.endsWith("/admin/health"))return Response.json({api:"ok",db:"ok",redis:"ok",rq:"ok",worker:"standby",step_pool:"ok",private:"payload-never-store"});
  if(u.endsWith("/admin/resources"))return Response.json({disk:[1,100],memory:[5,100],cpu:12});
  if(u.endsWith("/admin/queues"))return Response.json({queues:[{queued_count:0,failed_count:0}]});
  return Response.json({detail:"payload-never-store"},{status:503});
};
const ownerRequest=(action,origin="https://stellcodex.com",withCookie=true)=>new Request("https://stellcodex.com/owner-management",{
  method:"POST",headers:{"content-type":"application/json",origin,...(withCookie?{cookie}:{})},body:JSON.stringify({action})});
(async()=>{
  assert.equal(managementReady(),true);
  assert.equal(authorizedManagementCron(cron("Bearer synthetic-management-cron")),true);
  assert.equal(authorizedManagementCron(cron("Bearer wrong")),false);
  assert.equal(authorizedManagementJob(current(),ticket(current())),true);
  assert.equal(authorizedManagementJob(current(),ticket(current()+1)),false);
  assert.equal(authorizedManagementJob(current()-97,ticket(current()-97)),false);
  assert.equal(authorizedManagementJob(current()+2,ticket(current()+2)),false);
  assert.equal(authorizedManagementJob(String(current()),ticket(current())),false);
  process.env.VERCEL_ENV="preview";
  assert.equal(await scheduleManagement(),false);
  assert.equal(authorizedManagementCron(cron("Bearer synthetic-management-cron")),false);
  assert.equal(authorizedManagementJob(current(),ticket(current())),false);
  process.env.VERCEL_ENV="production";
  assert.equal(sends.length,0);
  assert.equal((await GET(cron())).status,401);
  assert.equal((await GET(cron("Bearer wrong"))).status,401);
  const accepted=await GET(cron("Bearer synthetic-management-cron"));
  assert.equal(accepted.status,200);assert.equal((await accepted.json()).management,true);
  assert.equal(sends.length,1);assert.equal(sends[0].message.slot,current());
  assert.equal(publicCalls,0);
  await runManagement(current()-1);
  assert.equal(publicCalls,0);assert.equal(blobs.size,0);assert.equal(sends.at(-1).message.slot,current()+1);
  await runManagement(current());
  assert.equal(publicCalls,2);assert.equal(blobs.size,1);
  const good=JSON.parse(blobs.get(pathFor("public",current())));
  assert.ok(good.signals.every(s=>s.state==="ok"));
  await runManagement(current());
  assert.equal(publicCalls,2);assert.equal(blobs.size,1);assert.equal(sends.at(-1).message.slot,current()+1);
  now+=INTERVAL;publicDown=true;await runManagement(current());
  const first=JSON.parse(blobs.get(pathFor("public",current())));
  assert.ok(first.findings.every(f=>f.severity==="warning"));
  now+=INTERVAL;await runManagement(current());
  const second=JSON.parse(blobs.get(pathFor("public",current())));
  assert.ok(second.findings.every(f=>f.severity==="critical"));
  now+=INTERVAL;publicDown=false;await runManagement(current());
  const recovered=JSON.parse(blobs.get(pathFor("public",current())));
  assert.equal(recovered.findings.length,0);assert.equal(recovered.resolved.length,2);
  now+=INTERVAL;refuseWrites=true;
  await assert.rejects(runManagement(current()),/Synthetic write failure/);
  assert.equal(sends.at(-1).message.slot,current()+1,"chain survives failed storage");
  refuseWrites=false;
  // Owner gate: no deep probes or queue operations when authorization fails.
  const before=sends.length;
  assert.equal((await POST(ownerRequest("check","https://other.example"))).status,403);
  assert.equal((await POST(ownerRequest("check","https://stellcodex.com",false))).status,403);
  ownerAuthorized=false;
  assert.equal((await POST(ownerRequest("check"))).status,403);
  assert.equal(sends.length,before);assert.equal(privateCalls,0);
  ownerAuthorized=true;
  assert.equal((await POST(ownerRequest("invalid"))).status,422);
  const ownerResult=await POST(ownerRequest("check"));
  assert.equal(ownerResult.status,200);assert.match(ownerResult.headers.get("cache-control"),/private, no-store/);
  const view=await ownerResult.json();
  assert.equal(privateCalls,4);assert.equal(view.scheduled,true);
  assert.equal(view.ownerReports.length,1);
  assert.notEqual(view.ownerReports[0].signals.find(s=>s.id==="stell-runtime").state,"ok");
  assert.doesNotMatch(JSON.stringify(view),/payload-never-store|synthetic-session|synthetic-device|demo-owner/);
  const hash=ownerHash("demo-owner");
  assert.ok(blobs.has(pathFor("owner/"+hash,current())));
  assert.equal((await managementStatus("other-owner")).ownerReports.length,0);
  assert.equal((await managementStatus("demo-owner")).ownerReports.length,1);
  await POST(ownerRequest("status"));assert.equal(privateCalls,4);
  await POST(ownerRequest("check"));assert.equal(privateCalls,4,"same slot reuses owner evidence");
  assert.match(await managementContext("demo-owner"),/stell-runtime/);
  assert.ok(authCalls>=4);
  // Prune only the specified public-day namespace, never owner/vault data.
  const old=(day(current())-8)*96;
  const expired=pathFor("public",old);
  const ownerOld=pathFor("owner/"+hash,old);
  const recent=pathFor("public",old+96);
  blobs.set(expired,"{}");blobs.set(ownerOld,"{}");blobs.set(recent,"{}");
  blobs.set("owner-revisions/synthetic.bin","opaque");
  blobs.set(root+"public/"+day(old)+"/not-a-slot.json","{}");
  await prunePublicManagement();
  assert.deepEqual(deletes,[expired]);
  assert.ok(blobs.has(ownerOld)&&blobs.has(recent)&&blobs.has("owner-revisions/synthetic.bin"));
  console.log("Stell management contract passed: signed slots, preview/cron/owner gates, stale and duplicate delivery, 503/recovery, storage failure chain, private owner scope and prune boundary");
})().catch(e=>{console.error(e);process.exitCode=1;});
