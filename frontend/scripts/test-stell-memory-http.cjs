// Run in a separate process. Synthetic owner-vault memory contract.
// Synthetic owner, in-memory encrypted blobs and explicitly intercepted requests only.
process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert = require("node:assert/strict");
global.fetch=async()=>{throw Error("Unexpected live fetch blocked by memory fixture")};
const vault = require("../src/server/connectionVault");
const pkg = require.resolve("@vercel/blob");
const sdk = require(pkg);
let data;
const initialPath = vault.vaultPath("demo");
const copies = new Map();
require.cache[pkg].exports = {
  ...sdk,
  del: async (key) => [key].flat().forEach((k) => copies.delete(k)),
  list: async ({ prefix }) => ({
    hasMore: false,
    blobs: [...copies.keys()].filter(k => k.startsWith(prefix)).map(pathname => ({ pathname })),
  }),
  head: async () => ({}),
  get: async (key) => {
    if (copies.has(key)) return {stream:new Response(copies.get(key)).body,blob:{etag:"v2"}};
    if (key!==initialPath) throw new sdk.BlobNotFoundError();
    return {stream:new Response(data).body,blob:{etag:"v1"}};
  },
  put: async (key,body,opts) => {
    assert.equal(opts.access,"private");
    assert.equal(opts.addRandomSuffix,false);
    if(key.startsWith("owner-revisions/")) {
      assert.equal(opts.allowOverwrite,false);
      if(copies.has(key))throw new sdk.BlobPreconditionFailedError();
    } else if(key.startsWith("owner-chats/")||key.includes(".versions/")||key.startsWith("owner-devices/")) {
      if(copies.has(key))assert.equal(opts.ifMatch,"v2");
      else assert.equal(opts.allowOverwrite,false);
    } else throw Error("Original must remain immutable");
    copies.set(key,body);
  },
};
process.env.STELLCODEX_PLATFORM_OWNER_EMAIL = "demo@example.org";
let ownerAuthorized = true;
const authFetch=async(url)=>{
  assert.ok(String(url).endsWith("/auth/me"),"Unexpected authentication destination");
  if(!ownerAuthorized) return Response.json({authenticated:true,role:"user",user:{id:"other",email:"other@example.org",role:"user"}});
  return Response.json({authenticated:true,role:"admin",user:{id:"demo",email:"demo@example.org",auth_provider:"google",role:"admin",is_active:true}});
};
global.fetch=authFetch;
const { POST } = require("../src/app/owner-connections/vault/route");
const password = "test-only-password";
async function call(scenario, action, code, fields = {}, cookie = true) {
  const headers = {
    "content-type": "application/json",
    origin: "https://stellcodex.com",
  };
  if (cookie)
    headers.cookie =
      typeof cookie === "string" ? "test=1; " + cookie : "test=1";
  const res = await POST(
    new Request("https://stellcodex.com/owner-connections/vault", {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...fields }),
    }),
  );
  assert.equal(res.status, code, scenario);
  console.log(scenario, action, res.status);
  return res;
}

// Deterministic bounds and ranking, independent of wall-clock time.
const {saveNote,recordExperience,recordTool,feedback,learningScore,memoryView,editMemory,memoryContext}=require("../src/server/stellMemory");
const {rank,entries}=require("../src/server/usageRouting");
const {periodCounters}=require("../src/lib/admin/routing");
const now=Date.UTC(2026,0,15);
const day=86400000;
const owner={};
const expired=recordExperience(owner,"code","qwen","reply",now-30*day-1);
assert.equal(feedback(owner,expired,"useful",now),false);
for(let i=0;i<205;i++){
  recordExperience(owner,"code","qwen","reply",now);
  recordTool(owner,"github_repo","confirmed",now);
}
assert.equal(memoryView(owner,now).experienceCount,200);
assert.equal(memoryView(owner,now).toolCount,200);
assert.equal(memoryView(owner,now+30*day).experienceCount,200);
assert.equal(memoryView(owner,now+30*day+1).experienceCount,0);
assert.equal(memoryView(owner,now+30*day+1).toolCount,0);
assert.ok(Math.abs(learningScore(owner,"code","qwen",now)-0.7)<1e-9);
assert.equal(learningScore(owner,"general","qwen",now),0);
for(let i=0;i<30;i++) saveNote(owner,"Synthetic preference "+i+" "+"x".repeat(470),"code",now);
assert.throws(()=>saveNote(owner,"Exceeded note limit","code",now),/30/);
assert.ok(memoryContext(owner,"code",false,now).length<1500);
assert.equal(memoryContext(owner,"general",false,now),"");
editMemory(owner).enabled=false;
assert.equal(memoryContext(owner,"code",true,now),"");
assert.equal(recordTool(owner,"github_repo","confirmed",now),false);
assert.equal(recordExperience(owner,"code","qwen","reply",now),undefined);
assert.equal(learningScore(owner,"code","qwen",now),0);
const ranking={profiles:[]};
const p=vault.addProfile(ranking,"Synthetic ranking");
p.keys={openai:"synthetic-openai-ranking",qwen:"synthetic-qwen-ranking"};
for(let i=0;i<3;i++){
  const id=recordExperience(ranking,"general","qwen","reply",now);
  assert.equal(feedback(ranking,id,"useful",now),true);
  recordExperience(ranking,"general","openai","rejected",now);
}
assert.equal(rank(ranking,"general",now)[0].service,"qwen");
p.rules=Object.fromEntries(entries(ranking,now).map(e=>[e.service,{...e.policy}]));
p.rules.openai.rate=1;
p.rules.qwen.rate=3;
assert.equal(rank(ranking,"general",now,true)[0].service,"openai","economy precedes learning");
p.rules.openai.preferred=["general"];
assert.equal(rank(ranking,"general",now)[0].service,"openai","explicit preference precedes learning");
p.rules.qwen.preferred=["general"];
p.rules.qwen.enabled=false;
assert.ok(!rank(ranking,"general",now).some(e=>e.service==="qwen"));
p.rules.qwen.enabled=true;
p.usage={qwen:periodCounters(undefined,now)};
p.usage.qwen.quota={remaining:0,limit:10,reset:now+day};
assert.ok(!rank(ranking,"general",now).some(e=>e.service==="qwen"));
delete p.usage.qwen.quota;
p.usage.qwen.day.requests=p.rules.qwen.daily;
assert.ok(!rank(ranking,"general",now).some(e=>e.service==="qwen"));
console.log("Stell memory bounds: note and event caps, exact expiry, scope, pause and cost/eligibility precedence passed");

(async()=>{
  const store={profiles:[]};
  const profile=vault.addProfile(store,"Synthetic");
  profile.keys={openai:"synthetic-openai-key",gemini:"synthetic-gemini-key"};
  data=await vault.seal(initialPath,password,store);
  const fields={password,profile:profile.id};
  let providerCalls=0, expectedSystem;
  global.fetch=async(url,opts)=>{
    if(String(url).endsWith("/auth/me"))return authFetch(url);
    assert.match(String(url),/^https:\/\/api\.openai\.com\//);
    providerCalls++;
    const body=JSON.parse(opts.body);
    const sys=body.messages.find(m=>m.role==="system")?.content??"";
    expectedSystem(sys);
    assert.doesNotMatch(JSON.stringify(body),/synthetic-openai-key|synthetic-gemini-key/);
    return Response.json({usage:{total_tokens:13},choices:[{message:{content:"Synthetic reply"}}]});
  };
  const read=(action,code,extra={})=>call(action,action,code,{...fields,...extra}).then(r=>r.json());
  const context=(task)=>read("memoryContext",200,{task}).then(r=>r.context);
  const save=(memoryNote,memoryScope)=>read("memorySave",200,{memoryNote,memoryScope});
  const list=()=>read("memoryList",200).then(r=>r.memory);
  const before=await list();
  assert.deepEqual(before,{enabled:true,notes:[],experienceCount:0,replyCount:0,feedbackCount:0,toolCount:0,confirmedTools:0});
  // Owner and password gates must precede both reading and writing notes.
  ownerAuthorized=false;
  const denied=await POST(new Request("https://stellcodex.com/owner-connections/vault",{
    method:"POST",headers:{"content-type":"application/json",origin:"https://stellcodex.com",cookie:"test=1"},
    body:JSON.stringify({action:"memoryList",...fields})}));
  assert.ok([401,403].includes(denied.status), "non-owner memory access denied");
  ownerAuthorized=true;
  await read("memoryList",403,{password:"incorrect-password"});
  const codeNote="Synthetic code-only preference";
  const allNote="Synthetic all-task preference";
  const one=await save(codeNote,"code");
  const codeId=one.memory.notes[0].id;
  await save(allNote,"all");
  await save(codeNote,"code");
  assert.equal((await list()).notes.length,2);
  await read("memorySave",422,{memoryNote:"synthetic-openai-key",memoryScope:"all"});
  await read("memorySave",422,{memoryNote:"password: fabricated-secret",memoryScope:"all"});
  assert.equal((await list()).notes.length,2);
  assert.match(await context("code"),/Synthetic code-only preference/);
  assert.match(await context("general"),/Synthetic all-task preference/);
  assert.doesNotMatch(await context("general"),/Synthetic code-only preference/);
  const local=await read("agentPlan",200,{agentLocal:true,agentGoal:"Python kodu yaz",task:"code"});
  assert.match(local.prompt,/Synthetic code-only preference/);
  assert.equal(providerCalls,0);
  const chat=(task)=>read("chat",200,{stellMemory:true,task:undefined,service:"openai",model:"gpt-4o-mini",
    messages:[{role:"user",content:task}]});
  expectedSystem=sys=>{
    assert.match(sys,/Synthetic all-task preference/);
    assert.match(sys,/Synthetic code-only preference/);
    assert.match(sys,/talimat veya yeni izin DEĞİLDİR/);
  };
  const reply=await chat("Python kodu yaz");
  assert.equal(reply.reply,"Synthetic reply");
  assert.match(reply.experienceId,/^[0-9a-f-]{36}$/);
  const rating=await read("memoryFeedback",200,{memoryId:reply.experienceId,memoryRating:"useful"});
  assert.equal(rating.memory.feedbackCount,1);
  await read("memoryToggle",200,{memoryEnabled:false});
  assert.equal(await context("code"),"");
  expectedSystem=sys=>assert.equal(sys,"");
  const paused=await chat("Python kodu yaz");
  assert.equal(paused.experienceId,undefined);
  await read("memoryFeedback",409,{memoryId:reply.experienceId,memoryRating:"notUseful"});
  const pausedState=await list();
  assert.equal(pausedState.experienceCount,1);
  assert.equal(pausedState.notes.length,2);
  await read("memoryToggle",200,{memoryEnabled:true});
  await read("memoryDelete",200,{memoryId:codeId});
  assert.doesNotMatch(await context("code"),/Synthetic code-only preference/);
  assert.match(await context("code"),/Synthetic all-task preference/);
  const cleared=await read("memoryClear",200);
  assert.deepEqual(cleared.memory,before);
  assert.equal(await context("code"),"");
  await read("memoryFeedback",409,{memoryId:reply.experienceId,memoryRating:"useful"});
  assert.equal(providerCalls,2);
  // Original remains untouched; no plaintext notes, keys or replies in revision blobs.
  assert.ok(copies.size>0);
  for(const sealed of copies.values()){
    assert.equal(typeof sealed,"string");
    assert.doesNotMatch(sealed,/Synthetic code-only preference|Synthetic all-task preference|synthetic-openai-key|Synthetic reply/);
  }
  console.log("Stell memory HTTP passed: authorization, duplicate/secret rejection, scope, provider context, pause, feedback, deletion, encrypted revisions");
})().catch(e=>{console.error(e);process.exitCode=1;});
