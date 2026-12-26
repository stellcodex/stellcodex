// Offline React component/hook regression; use the pinned test-only dependencies in the CI workflow.
process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert = require("node:assert/strict");
const React = require("react");
const { act, create } = require("react-test-renderer");
const Module = require("node:module");
const origLoad = Module._load;
const noop = () => null;
let builtinCalls = 0;
Module._load = function(name, parent, ...rest) {
  // Only unrelated screens are substituted; the vault, routing and hook are exact.
  if (name === "@/lib/api/admin" && parent?.filename.endsWith("/UnifiedChat.tsx")) {
    return { sendOwnerStellMessage: async () => { builtinCalls++; throw Error("unexpected built-in call"); } };
  }
  if (parent?.filename.endsWith("/UnifiedChat.tsx")) {
    if (name === "./ChatTools") return { Artifact: noop, Checks: noop };
    if (name === "./AiWorkbench") return { Voice: noop };
  }
  if (parent?.filename.endsWith("/ConnectionVault.tsx") && ["./SocialCenter", "./ServiceAccounts", "./AccountRouting"].includes(name)) return { __esModule: true, default: noop };
  return origLoad.call(this, name, parent, ...rest);
};
const { useConversation } = require("../src/components/admin/UnifiedChat.tsx");
const { default: ConnectionVault } = require("../src/components/admin/ConnectionVault.tsx");
Module._load = origLoad;
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = new EventTarget();
global.window.location = {origin: "http://localhost"};
global.confirm = () => true;
const { periodCounters } = require("../src/lib/admin/routing.ts");
const password = "synthetic-qa-passphrase";
const version = "1760000000000-fixture";
const saved = {
  profile:"a", generation:version, saved:["openai"], routes:[{
    profile:"a", label:"Synthetic", service:"openai",
    policy:{ enabled:true, preferred:["general"], model:"gpt-4.1-mini", daily:5, monthly:50, rate:0 },
    meter:periodCounters(undefined)
  }], identities:[], profiles:[], available:[], customApps:[], threads:[], social:{}
};
let requests = [];
let failNext = false;
let holdNext = false;
let release;
const reply = (data) => ({ok:true,headers:{get:()=> "application/json"},json:async()=>data});
global.fetch = async (url, opts) => {
  assert.equal(url,"/owner-connections/vault");
  const body = JSON.parse(opts.body);
  requests.push(body);
  switch (body.action) {
    case "resume": return reply({active:false});
    case "status": return reply({exists:true});
    case "versions": return reply({versions:[version]});
    case "unlock":
      assert.equal(body.remember,false);
      assert.equal(body.password,password);
      return reply({...saved,remembered:false});
    case "automatic":
    case "chat":
      assert.equal(body.password,password);
      assert.equal(body.generation,version);
      assert.equal(body.profile,"a");
      if (failNext) {
        failNext = false;
        return reply({...saved,error:"synthetic provider failure"});
      }
      if (holdNext) {
        holdNext = false;
        await new Promise(resolve => { release = resolve; });
      }
      return reply({...saved,reply:"mock reply",attempts:["synthetic"]});
    case "forget": return reply({ok:true});
    default: throw Error("unexpected mock action "+body.action);
  }
};
let chat;
function Harness({section}) {
  const [session, setSession] = React.useState();
  chat = useConversation(session);
  return React.createElement(ConnectionVault,{onSession:setSession,aiMode:section==="Stell AI",manage:noop,children:noop});
}
const tick = async(fn) => await act(async()=>{ await fn(); });
function paid() { return requests.filter(x=>["automatic","chat","tool"].includes(x.action)); }
(async()=>{
 let root;
 await tick(()=>{root=create(React.createElement(Harness,{section:"API ve bağlantılar"}));});
 assert.equal(chat.device,undefined);
 assert.equal(chat.checking,false);
 await tick(async()=>{await assert.rejects(chat.send("locked"),/kasayı açın/);});
 assert.equal(builtinCalls,0);
 assert.equal(paid().length,0);
 const checkbox=root.root.findAllByType("input").find(x=>x.props.type==="checkbox");
 assert.equal(checkbox.props.checked,true);
 await tick(()=>checkbox.props.onChange({target:{checked:false}}));
 const field=root.root.findAllByType("input").find(x=>x.props["aria-label"]==="Kasa parolası");
 await tick(()=>field.props.onChange({target:{value:password}}));
 await tick(()=>root.root.findByType("form").props.onSubmit({preventDefault(){}}));
 assert.equal(chat.device?.profile,"a");
 assert.equal(chat.accounts.length,1);
 for(const section of ["Stell AI","Stell Studio","StellShell"]){
  await tick(()=>root.update(React.createElement(Harness,{section})));
  assert.equal(chat.device?.profile,"a",section);
  await tick(async()=>{assert.equal((await (section==="Stell Studio" ? chat.studioSend("synthetic studio") : chat.send("synthetic "+section))).reply,"mock reply");});
 }
 assert.equal(paid().length,3);
 assert.equal(builtinCalls,0);
 // An active-provider error cannot silently route to built-in AWS or remembered session.
 failNext = true;
 await tick(async()=>{await assert.rejects(chat.send("synthetic failure"),/synthetic provider failure/);});
 assert.equal(paid().length,4);
 assert.equal(builtinCalls,0);
 await tick(()=>chat.select("a/openai"));
 await tick(async()=>{assert.equal((await chat.send("manual")).reply,"mock reply");});
 assert.equal(paid().at(-1).action,"chat");
 assert.equal(paid().at(-1).model,"gpt-4.1-mini");
 await tick(()=>chat.select("auto"));
 // A response already in flight must be discarded after the vault closes.
 holdNext = true;
 let inFlight;
 await tick(()=>{inFlight=chat.send("discard after lock").then(()=>null,e=>e);});
 assert.equal(typeof release,"function");
 assert.equal(paid().length,6);
 await tick(()=>root.update(React.createElement(Harness,{section:"API ve bağlantılar"})));
 const oldCheck=chat.checkCall;
 const forget=root.root.findAllByType("button").find(x=>x.props.children==="Bu cihazı unut");
 await tick(()=>forget.props.onClick());
 assert.equal(chat.device,undefined);
 let interrupted;
 await tick(async()=>{release();interrupted=await inFlight;});
 assert.match(interrupted.message,/Kasa oturumu kapandı|Kasa değişti/);
 assert.equal(chat.history.length,0);
 await tick(async()=>{await assert.rejects(chat.send("locked again"),/kasayı açın/);});
 await assert.rejects(oldCheck({action:"automatic"}),/Kasa değişti|kasayı açın/);
 assert.equal(paid().length,6);
 assert.equal(builtinCalls,0);
 await tick(()=>root.unmount());
 await tick(()=>{root=create(React.createElement(Harness,{section:"Stell AI"}));});
 assert.equal(chat.device,undefined);
 await tick(async()=>{await assert.rejects(chat.send("fresh"),/kasayı açın/);});
 assert.equal(paid().length,6);
 await tick(()=>root.unmount());
 console.log("Mocked React vault + chat hook: unlock without remember, navigation props, automatic/manual calls, provider error, in-flight lock, stale callback, fresh mount passed; no external network");
})().catch(e=>{console.error(e);process.exitCode=1;});
