// Run in a separate process. Inspired by the existing vault-status mock fixture.
// Synthetic owner, in-memory encrypted blobs and explicitly intercepted requests only.
process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert = require("node:assert/strict");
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
const authFetch=async(url)=>{
  assert.ok(String(url).endsWith("/auth/me"),"Unexpected authentication destination");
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

(async()=>{
  const store={profiles:[]};
  const profile=vault.addProfile(store,"Synthetic");
  profile.keys={openai:"synthetic-openai",gemini:"synthetic-gemini"};
  data=await vault.seal(initialPath,password,store);
  const fields={password,profile:profile.id};
  let providerCalls=0;
  global.fetch=async(url,opts)=>{
    if(String(url).endsWith("/auth/me"))return authFetch(url);
    const payload=JSON.parse(opts.body);
    providerCalls++;
    if(String(url).startsWith("https://api.openai.com/")){
      assert.equal(providerCalls,1);
      assert.equal(payload.messages[0].role,"system");
      assert.match(payload.messages[0].content,/Stell AI/);
      assert.doesNotMatch(payload.messages[0].content,/synthetic-openai|synthetic-gemini/);
      assert.equal(payload.messages[1].content,"Python kodu yaz");
      return Response.json({usage:{total_tokens:17},choices:[{message:{content:'İlk yanıt\nSTELL_FOLLOWUPS: ["Devam et","Test planı hazırla"]'}}]});
    }
    assert.match(String(url),/^https:\/\/generativelanguage.googleapis.com\//);
    assert.equal(providerCalls,2);
    assert.match(payload.system_instruction.parts[0].text,/Stell AI/);
    assert.deepEqual(payload.contents.map(m=>m.parts[0].text),["Python kodu yaz","İlk yanıt","Devam et"]);
    return Response.json({usageMetadata:{totalTokenCount:23},candidates:[{content:{parts:[{text:'İkinci yanıt\nSTELL_FOLLOWUPS: []'}]}}]});
  };
  // Server-side approval gate, capabilities and local planner do not call a provider.
  await call("agent-without-approval","agentExecute",403,{...fields,agentAction:{tool:"capabilities"}});
  const receipt=await(await call("agent-approved-inventory","agentExecute",200,{...fields,agentApproved:true,agentAction:{tool:"capabilities"}})).json();
  assert.equal(receipt.receipt.models.length,2);
  assert.doesNotMatch(JSON.stringify(receipt),/synthetic-openai|synthetic-gemini/);
  const local=await(await call("agent-local-prompt","agentPlan",200,{...fields,agentLocal:true,agentGoal:"Synthetic question"})).json();
  assert.match(local.prompt,/Synthetic question/);
  assert.equal(providerCalls,0);
  const thread="227d11f8-c385-4d89-a681-b6f1c6f4ced1";
  const first=await(await call("conversational-auto","automatic",200,{...fields,stellConversation:true,task:"general",messages:[{role:"user",content:"Python kodu yaz"}],thread,revision:0})).json();
  assert.equal(first.reply,"İlk yanıt");
  assert.deepEqual(first.suggestions,["Devam et","Test planı hazırla"]);
  assert.equal(first.revision,1);
  const opened=await(await call("first-archive","openThread",200,{...fields,thread})).json();
  assert.deepEqual(opened.thread.messages,[{role:"user",content:"Python kodu yaz"},{role:"assistant",content:"İlk yanıt"}]);
  const manual={...fields,stellConversation:true,service:"gemini",model:"gemini-2.5-flash",messages:[...opened.thread.messages,{role:"user",content:"Devam et"}],thread};
  await call("stale-conversation","chat",409,{...manual,revision:0});
  assert.equal(providerCalls,1);
  const second=await(await call("manual-conversation","chat",200,{...manual,revision:1})).json();
  assert.equal(second.reply,"İkinci yanıt");
  assert.deepEqual(second.suggestions,[]);
  assert.equal(second.revision,2);
  const restored=await(await call("second-archive","openThread",200,{...fields,thread})).json();
  assert.deepEqual(restored.thread.messages,[...manual.messages,{role:"assistant",content:"İkinci yanıt"}]);
  assert.equal(providerCalls,2);
  let archives=0;
  for(const [path,sealed] of copies)if(path.startsWith("owner-chats/")){
    archives++;
    assert(!sealed.includes("İlk yanıt"));
    assert(!sealed.includes("STELL_FOLLOWUPS"));
  }
  assert.ok(archives>0);
  console.log("Stell conversation HTTP: owner approval, local planner, auto/manual provider, stale revision, clean encrypted archive passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
