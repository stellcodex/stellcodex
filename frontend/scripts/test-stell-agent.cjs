const assert = require("node:assert/strict");
const path = require("node:path");
const full = !process.argv.includes("--protocol-only");
// Run the encrypted HTTP fixture in its own process so Blob/auth mocks never
// affect the agent's isolated routing tests.
if (full) require("node:child_process").execFileSync(process.execPath, [path.join(__dirname,"test-stell-memory-http.cjs")], {stdio:"inherit",timeout:120000});
if (full || !process.features.typescript) {
  process.env.TS_NODE_PROJECT = "tsconfig.test.json";
  require("ts-node/register/transpile-only");
}
const { validateAction, parseAgentPlan, safeAgentPath, isAgentIntent, agentPrompt, describeCapabilities } = require("../src/lib/admin/agentProtocol.ts");
const {conversationTask,parseConversationReply,safeSuggestions,conversationInstructions}=require("../src/lib/admin/stellConversation.ts");
assert.equal(conversationTask([{role:"user",content:"Python kodu yaz"},{role:"assistant",content:"Hangi dil?"},{role:"user",content:"Evet"}]),"code");
assert.deepEqual(parseConversationReply('Yanıt\nSTELL_FOLLOWUPS: ["Devam et","Örnek ver","Devam et"]',"general"),{answer:"Yanıt",suggestions:["Devam et","Örnek ver"]});
assert.equal(parseConversationReply("Normal cevap","general").suggestions.length,3);
assert.deepEqual(safeSuggestions(["  abc  ","abc","a","a\nb",42]),["abc"]);
assert.match(conversationInstructions({models:["gemini / flash"],tools:["github"]}),/gemini/);
assert.deepEqual(parseAgentPlan('{"answer":"Hangi dal?","suggestions":["Yeni dal oluştur"]}'),{answer:"Hangi dal?",suggestions:["Yeni dal oluştur"]});
assert.equal(isAgentIntent("GitHub nedir?"),false);
const {state:memoryState,editMemory,saveNote,safeNote,recordExperience,recordTool,feedback,learningScore,memoryContext,memoryView}=require("../src/server/stellMemory.ts");
const owner={};assert.equal(memoryState(owner).enabled,true);assert.equal(owner.stellMemory,undefined);
saveNote(owner,"Önce test planı hazırla","code");saveNote(owner,"Türkçe yanıt ver","all");
saveNote(owner,"Türkçe yanıt ver","all");assert.equal(memoryView(owner).notes.length,2);
assert.match(memoryContext(owner,"code"),/Önce test planı/);assert.doesNotMatch(memoryContext(owner,"general"),/Önce test planı/);
assert.equal(safeNote("API anahtarı: sk-abcdefghijklmnopqrstuvwxyz"),false);
assert.throws(()=>saveNote(owner,"password: abc123","all"));
for(let i=0;i<3;i++){const id=recordExperience(owner,"code","qwen","reply");assert.equal(feedback(owner,id,"useful"),true);}
assert.equal(learningScore(owner,"code","qwen"),2);assert.equal(learningScore(owner,"general","qwen"),0);
const uncertain=recordExperience(owner,"code","openai","uncertain");assert.equal(feedback(owner,uncertain,"useful"),false);
assert.equal(learningScore(owner,"code","openai"),0);assert.equal(feedback(owner,"missing","useful"),false);
recordTool(owner,"github_repo","confirmed");recordTool(owner,"github_commit","unconfirmed");
assert.match(memoryContext(owner,"code",true),/github_commit/);assert.doesNotMatch(memoryContext(owner,"code"),/github_commit/);
editMemory(owner).enabled=false;assert.equal(memoryContext(owner,"code",true),"");assert.equal(recordExperience(owner,"code","qwen","reply"),undefined);assert.equal(learningScore(owner,"code","qwen"),0);
editMemory(owner).enabled=true;assert.equal(memoryView(owner).experienceCount,4);
assert.equal(memoryView(owner,Date.now()+31*86400000).experienceCount,0);
assert.equal(memoryView(owner,Date.now()+31*86400000).notes.length,2);
const {ownerSignals,makeReport,reportContext,slotOf,INTERVAL}=require("../src/lib/admin/managementCore.ts");
const now=Date.now();
const missing=ownerSignals(undefined,undefined,undefined,undefined);
assert.ok(missing.every(s=>s.state==="unknown"));
const signals=ownerSignals({api:"ok",db:"fail",redis:"ok",rq:"ok",worker:"standby",step_pool:"ok"},{cpu:30,memory:[18,30],disk:[82,100]},{queues:[{queued_count:2,failed_count:1}]},{platform:"STELL.AI",mode:"ACTIVE",modules:["Planning"]});
assert.equal(signals.find(s=>s.id==="worker").state,"ok");
assert.equal(signals.find(s=>s.id==="disk").state,"warning");
assert.equal(signals.find(s=>s.id==="queues").state,"warning");
assert.equal(signals.find(s=>s.id==="stell-runtime").state,"ok");
const ownerReport=makeReport("owner",signals,undefined,now);
assert.equal(ownerReport.findings.find(f=>f.id==="db").severity,"critical");
assert.match(reportContext([ownerReport],now),/db=critical/);
assert.doesNotMatch(reportContext([ownerReport],now+3*INTERVAL),/db=critical/);
const down=[{id:"api",label:"API",state:"failed",value:"HTTP 503"}];
const first=makeReport("public",down,undefined,now);
assert.equal(first.findings[0].severity,"warning");
const next=makeReport("public",down,first,now+INTERVAL);
assert.equal(next.findings[0].severity,"critical");
const recovery=makeReport("public",[{...down[0],state:"ok",value:"HTTP 200"}],next,now+2*INTERVAL);
assert.deepEqual(recovery.resolved,["API"]);assert.equal(recovery.findings.length,0);
assert.equal(recovery.slot,slotOf(now+2*INTERVAL));
const A="a".repeat(40), B="b".repeat(40), C="c".repeat(40), profile="d".repeat(32);
const valid={tool:"github_commit",branch:"agent/test",head:A,path:"frontend/src/file.ts",blob:B,content:"export const x=1;",message:"Test change"};
assert.deepEqual(validateAction(valid),valid);
for(const invalid of [
  {...valid,branch:"main"}, {...valid,path:".github/workflows/test.yml"},
  {...valid,path:"../secret"}, {...valid,path:".env.production"},
  {...valid,head:"main"}, {...valid,token:"fake"}, {tool:"unknown"},
  {tool:"github_branch",name:"../../main",base:A},
  {tool:"drive_read",profile,id:"https://other.example"},
  {tool:"social_inbox",profile,feed:"facebook",page:"not-id"},
]) assert.equal(validateAction(invalid),undefined);
assert.equal(safeAgentPath("frontend/src/a.ts"),true);
assert.equal(safeAgentPath("a\\b"),false);
assert.equal(safeAgentPath("config/.env"),false);
assert.deepEqual(parseAgentPlan('{"reason":"İncele","action":{"tool":"github_repo"}}').action,{tool:"github_repo"});
assert.deepEqual(parseAgentPlan("```json\n{\"answer\":\"Tamam\"}\n```"),{answer:"Tamam"});
assert.throws(()=>parseAgentPlan('{"reason":"x","action":{"tool":"github_branch","name":"main","base":"latest"}}'));
assert.throws(()=>parseAgentPlan('{"answer":"x","action":{"tool":"github_repo"}}'));
assert.equal(isAgentIntent("GitHub projemi incele"),true);
assert.equal(isAgentIntent("Ne yapabilirsin?"),true);
assert.equal(isAgentIntent("Merhaba"),false);
const caps={models:[{service:"gemini",model:"gemini-2.5-flash",eligible:true,automatic:true}],infrastructure:["github"],accounts:[],githubWrite:true};
assert.match(describeCapabilities(caps),/Stell Agent Engine/);
assert.match(agentPrompt("GitHub incele",[{tool:"github_repo",ok:true,detail:"verified"}],caps),/verified/);
assert.match(agentPrompt("GitHub incele",[],caps),/gerçek işlem sonuçları/);
console.log("Stell Agent protocol: passed (validation, protected paths, JSON, intent, capability context)");
if(full) (async()=>{
  const {publicSignals,authorizedManagementCron,authorizedManagementJob}=require("../src/server/stellManagement.ts");
  const checks=await publicSignals(async(url,opts)=>{
    assert.equal(opts.redirect,"error");assert.equal(opts.cache,"no-store");
    assert.equal(opts.headers.cookie,undefined);
    if(url==="https://stellcodex.com/"){assert.equal(opts.method,"HEAD");return new Response(null,{status:200});}
    assert.equal(url,"https://stellcodex.com/api/v1/health");return Response.json({status:"ok",secret:"never copied"});
  });
  assert.ok(checks.every(s=>s.state==="ok"));assert.doesNotMatch(JSON.stringify(checks),/never copied/);
  const invalid=await publicSignals(async()=>Response.json({wrong:"ok"}));
  assert.equal(invalid[1].state,"unknown");
  assert.equal(authorizedManagementJob(slotOf(),"wrong"),false);
  assert.equal(authorizedManagementCron(new Request("https://stellcodex.com")),false);
  console.log("Stell management: evidence rules, stale reports, recovery, fixed public probes and unsigned job rejection passed");
  const {executeAgentTool,capabilities,assertNoVaultSecrets}=require("../src/server/stellAgent.ts");
  const {routeChat,rank}=require("../src/server/usageRouting.ts");
  const store={integrations:{github:{token:"fake-github-test",status:{label:"test",at:1}}},profiles:[{id:profile,label:"test",keys:{openai:"fake-openai-test",gemini:"fake-gemini-test",qwen:"fake-qwen-test"},social:{drive:{label:"test",token:"fake-drive-test",expires:Date.now()+3600000}}}]};
  const inventory=capabilities(store);
  assert.equal(inventory.models.length,3);
  assert.equal(inventory.githubWrite,true);
  assert.equal(inventory.accounts[0].networks[0],"drive");
  assert.doesNotMatch(JSON.stringify(inventory),/fake-/);
  assert.throws(()=>assertNoVaultSecrets(store,{text:"fake-github-test"}),/kimlik bilgisi/);
  assert.doesNotThrow(()=>assertNoVaultSecrets(store,inventory));
  let writes=0, calls=[];
  const D="1".repeat(40),E="2".repeat(40);let branchHead=A;
  const commit=async()=>{writes++};
  const response=(obj,status=200)=>Response.json(obj,{status});
  const mock=async(url,opts)=>{
    calls.push({url,method:opts.method??"GET",body:opts.body?JSON.parse(opts.body):null});
    assert.equal(opts.redirect,"error"); assert.equal(opts.cache,"no-store");
    if(url.includes("/git/ref/heads/main"))return response({object:{sha:A}});
    if(url.includes("/git/ref/heads/agent/test"))return response({object:{sha:branchHead}});
    if(url.endsWith("/git/commits/"+A))return response({tree:{sha:C}});
    if(url.endsWith("/git/trees/"+C+"?recursive=1"))return response({tree:[{path:valid.path,sha:B,type:"blob",mode:"100644"}]});
    if(url.endsWith("/git/trees")){assert.equal(JSON.parse(opts.body).base_tree,C);return response({sha:D},201);}
    if(url.endsWith("/git/commits")){assert.deepEqual(JSON.parse(opts.body).parents,[A]);return response({sha:E},201);}
    if(url.endsWith("/git/refs/heads/agent/test")){assert.deepEqual(JSON.parse(opts.body),{sha:E,force:false});branchHead=E;return response({object:{sha:E}});}
    if(url.endsWith("/pulls")){assert.deepEqual(JSON.parse(opts.body),{head:"agent/test",base:"main",title:"Test PR",draft:true});return response({number:1,draft:true,head:{sha:E}},201);}
    if(url.endsWith("/git/refs")){
      assert.equal(opts.headers.Authorization,"Bearer fake-github-test");
      assert.deepEqual(JSON.parse(opts.body),{ref:"refs/heads/agent/test",sha:A});
      return response({ref:"refs/heads/agent/test",object:{sha:A}},201);
    }
    if(url.includes("/contents/"))return response([{path:"app.ts",type:"file",sha:B,size:10},{path:".env",type:"file",sha:C,size:20}]);
    if(url.startsWith("https://www.googleapis.com/drive/v3/files?")){
      assert.equal(opts.headers.Authorization,"Bearer fake-drive-test");
      return response({files:[{id:"abcde",name:"Test",mimeType:"text/plain",extra:"fake-drive-test"}]});
    }
    throw Error("Unexpected URL "+url);
  };
  const created=await executeAgentTool(store,{tool:"github_branch",name:"test",base:A},commit,mock);
  assert.equal(created.branch,"agent/test");
  const before=calls.length;
  await assert.rejects(executeAgentTool(store,{tool:"github_branch",name:"test",base:B},commit,mock),/Dal değişti/);
  assert.equal(calls.length,before+1);
  await assert.rejects(executeAgentTool(store,{...valid,branch:"main"},commit,mock),/Geçersiz/);
  const changed=await executeAgentTool(store,valid,commit,mock);assert.equal(changed.head,E);
  await assert.rejects(executeAgentTool(store,valid,commit,mock),/Dal değişti/);
  const pr=await executeAgentTool(store,{tool:"github_pr",branch:"agent/test",head:E,title:"Test PR"},commit,mock);assert.equal(pr.draft,true);
  const list=await executeAgentTool(store,{tool:"github_list",path:"",ref:"main"},commit,mock);
  assert.deepEqual(list.entries.map(x=>x.path),["app.ts"]);
  const drive=await executeAgentTool(store,{tool:"drive_list",profile,query:"Test"},commit,mock);
  assert.equal(drive.files[0].name,"Test");assert.doesNotMatch(JSON.stringify(drive),/fake-/);
  assert.equal(writes,0);
  let providerCalls=[];
  const result=await routeChat(store,store.profiles[0],{task:"general",experienceTask:"general",system:"Stell AI test identity",messages:[{role:"user",content:"test"}]},commit,async(url,opts)=>{
    providerCalls.push(url);
    if(url.includes("api.openai.com")){assert.equal(JSON.parse(opts.body).messages[0].content,"Stell AI test identity");return response({},401);}
    if(url.includes("generativelanguage.googleapis.com")){assert.equal(JSON.parse(opts.body).system_instruction.parts[0].text,"Stell AI test identity");return response({candidates:[{content:{parts:[{text:"{\"answer\":\"ok\"}"}]}}]});}
    throw Error("Unexpected provider");
  });
  assert.equal(result.reply,'{"answer":"ok"}');
  assert.equal(providerCalls.length,2);
  assert.equal(result.attempts.length,2);
  assert.equal(memoryView(store).experienceCount,2);
  assert.equal(memoryView(store).replyCount,1);
  assert.ok(result.experienceId);assert.ok(feedback(store,result.experienceId,"useful"));
  assert.doesNotMatch(JSON.stringify(store.stellMemory),/fake-|test identity|answer/);
  for(let i=0;i<3;i++){const id=recordExperience(store,"general","qwen","reply");feedback(store,id,"useful");}
  assert.equal(rank(store,"general")[0].service,"qwen");
  const gemini=rank(store,"general").find(e=>e.service==="gemini");
  store.profiles[0].rules={gemini:{...gemini.policy,preferred:["general"]}};
  assert.equal(rank(store,"general")[0].service,"gemini");
  const {seal,unseal}=require("../src/server/connectionVault.ts");
  const ciphertext=await seal("test-memory","test-password-long-enough",store);
  assert.doesNotMatch(ciphertext,/fake-gemini-test/);
  const recovered=await unseal("test-memory","test-password-long-enough",ciphertext);
  assert.deepEqual(recovered.stellMemory,store.stellMemory);assert.deepEqual(recovered.profiles[0].keys,store.profiles[0].keys);
  console.log("Stell memory: secure notes, scope, retention, opt-out, feedback, routing and encrypted roundtrip passed");
  console.log("Stell Agent backend: mocked inventory, branch, commit with non-force update, draft PR, stale ref, protected main, Drive metadata, provider fallback passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
