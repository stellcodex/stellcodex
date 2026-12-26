const assert = require("node:assert/strict");
const path = require("node:path");
const full = !process.argv.includes("--protocol-only");
if (full || !process.features.typescript) {
  process.env.TS_NODE_PROJECT = "tsconfig.test.json";
  require("ts-node/register/transpile-only");
}
const { validateAction, parseAgentPlan, safeAgentPath, isAgentIntent, agentPrompt, describeCapabilities } = require("../src/lib/admin/agentProtocol.ts");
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
  const {executeAgentTool,capabilities,assertNoVaultSecrets}=require("../src/server/stellAgent.ts");
  const {routeChat}=require("../src/server/usageRouting.ts");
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
  const result=await routeChat(store,store.profiles[0],{task:"general",messages:[{role:"user",content:"test"}]},commit,async(url,opts)=>{
    providerCalls.push(url);
    if(url.includes("api.openai.com"))return response({},401);
    if(url.includes("generativelanguage.googleapis.com"))return response({candidates:[{content:{parts:[{text:"{\"answer\":\"ok\"}"}]}}]});
    throw Error("Unexpected provider");
  });
  assert.equal(result.reply,'{"answer":"ok"}');
  assert.equal(providerCalls.length,2);
  assert.equal(result.attempts.length,2);
  // Definitive auth/model-not-found responses may fall back only in automatic
  // mode and must skip other keys for the same provider during that operation.
  for (const status of [401,403,404]) {
    for (const automatic of [true,false]) {
      const primary={id:"1".repeat(32),label:"primary",keys:{openai:"synthetic-first-openai"}};
      const sibling={id:"2".repeat(32),label:"sibling",keys:{openai:"synthetic-second-openai"}};
      const alternate={id:"3".repeat(32),label:"alternate",keys:{gemini:"synthetic-gemini"}};
      const fixture={profiles:[primary,sibling,alternate]};
      let commits=0;
      const calls=[];
      const messages=[{role:"user",content:"synthetic routing check"}];
      const fallback=await routeChat(fixture,primary,automatic?{task:"general",messages}:{service:"openai",model:"gpt-4.1-mini",messages},async()=>{commits++;},async(url,opts)=>{
        calls.push(url);
        if(url.includes("api.openai.com")){
          assert.equal(calls.length,1,"do not rotate to another key on the rejected provider");
          assert.equal(commits,1,"reserve before provider request");
          assert.equal(opts.headers.Authorization,"Bearer synthetic-first-openai");
          return response({},status);
        }
        assert.equal(automatic,true,"manual selection must not fall back");
        assert.match(url,/generativelanguage\.googleapis\.com/);
        assert.equal(commits,3,"reserve fallback after previous failure persisted");
        return response({candidates:[{content:{parts:[{text:"synthetic reply"}]}}],usageMetadata:{totalTokenCount:37}});
      });
      assert.equal(primary.usage.openai.day.requests,1);
      assert.equal(sibling.usage,undefined,"second key must not be charged or called");
      assert.equal(calls.length,automatic?2:1);
      assert.equal(fallback.attempts.length,automatic?2:1);
      if(automatic){
        assert.equal(fallback.reply,"synthetic reply");
        assert.equal(alternate.usage.gemini.day.requests,1);
        assert.equal(alternate.usage.gemini.day.tokens,37);
        assert.equal(alternate.usage.gemini.day.measured,1);
        assert.ok(primary.usage.openai.blockedUntil>Date.now());
        assert.equal(commits,4);
      } else {
        assert.equal(fallback.reply,undefined);
        assert.ok(fallback.error);
        assert.equal(alternate.usage,undefined);
        assert.equal(commits,1);
      }
    }
  }
  // If another writer changes the branch after the tree and commit objects
  // were prepared, no ref update may be attempted.
  let headChecks=0, refUpdates=0;
  const race=async(url,opts)=>{
    if(url.includes("/git/ref/heads/agent/test")){
      headChecks++;
      return response({object:{sha:headChecks===1?A:E}});
    }
    if(url.endsWith("/git/commits/"+A))return response({tree:{sha:C}});
    if(url.endsWith("/git/trees/"+C+"?recursive=1"))return response({tree:[{path:valid.path,sha:B,type:"blob",mode:"100644"}]});
    if(url.endsWith("/git/trees"))return response({sha:D},201);
    if(url.endsWith("/git/commits"))return response({sha:"3".repeat(40)},201);
    if(url.includes("/git/refs/heads/")){refUpdates++;throw Error("unexpected ref update");}
    throw Error("Unexpected mock endpoint");
  };
  await assert.rejects(executeAgentTool(store,valid,commit,race),/Dal değişti/);
  assert.equal(headChecks,2);
  assert.equal(refUpdates,0);
  // Drive metadata must be checked before accessing an unsupported file,
  // and streamed text must be limited by actual byte count.
  for(const fixture of [
    {mimeType:"application/octet-stream",size:"8",expected:/küçük metin/,stream:false},
    {mimeType:"text/plain",size:"10",expected:/12 KB sınırını/,stream:true},
  ]){
    let metadata=0, media=0;
    const request=async(url,opts)=>{
      assert.equal(opts.redirect,"error");
      if(url.includes("?fields=")){
        metadata++;
        return response({id:"abcde",name:"Synthetic",mimeType:fixture.mimeType,size:fixture.size,trashed:false});
      }
      assert.ok(fixture.stream,"unsupported file must not be downloaded");
      assert.match(url,/alt=media$/);
      media++;
      return new Response("x".repeat(12001));
    };
    await assert.rejects(executeAgentTool(store,{tool:"drive_read",profile,id:"abcde"},commit,request),fixture.expected);
    assert.equal(metadata,1);
    assert.equal(media,fixture.stream?1:0);
  }
  console.log("Stell Agent tools: concurrent branch change stopped before ref update, Drive media type and byte limit passed");
  console.log("Stell Agent routing: 6 mock auth/model failures (automatic and manual), pre-call reservation and no same-provider rotation passed");
  console.log("Stell Agent backend: mocked inventory, branch, commit with non-force update, draft PR, stale ref, protected main, Drive metadata, provider fallback passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
