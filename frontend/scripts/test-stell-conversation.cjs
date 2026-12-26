// Deterministic server/protocol coverage; no credentials or network requests.
process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
const assert = require("node:assert/strict");
const { input, connect } = require("../src/server/ownerConnections.ts");
const {
  conversationTask, parseConversationReply, safeSuggestions,
  fallbackSuggestions, conversationInstructions,
} = require("../src/lib/admin/stellConversation.ts");

const user = content => ({role:"user",content});
const assistant = content => ({role:"assistant",content});
const prior = [user("Python kodu yaz"),assistant("Hangi dosya?")];
for (const continuation of ["Devam et","TAMAM","2","Bunu yap"]) {
  assert.equal(conversationTask([...prior,user(continuation)]),"code");
}
assert.equal(conversationTask([...prior,user("Instagram paylaşımı hazırla")]),"social");
assert.equal(conversationTask([...prior,user("Bugün hava nasıl?")]),"general");
assert.equal(conversationTask([user("Merhaba"),assistant("Python kodu yaz"),user("Evet")]),"general");
assert.equal(conversationTask([user("Python kodu yaz"),user("merhaba"),user("nasılsın"),user("iyi"),user("devam")]),"general");
assert.equal(conversationTask([...prior,user("Devam "+ "x".repeat(151))]),"general");
assert.equal(conversationTask([null,{}, {role:"user",content:7}]),"general");

assert.deepEqual(safeSuggestions(["  Devam et  ","Devam et",null,"a","a\nb","a\tb","x".repeat(141),"Bir örnek ver","Test planı hazırla","Dördüncü öneri"]),["Devam et","Bir örnek ver","Test planı hazırla"]);
assert.deepEqual(safeSuggestions("not an array"),[]);
const codeAnswer = "Örnek:\n\x60\x60\x60js\nconst x = 1;\n\x60\x60\x60";
assert.deepEqual(parseConversationReply(codeAnswer+'\nSTELL_FOLLOWUPS: ["Test et","Test et"]',"code"),{answer:codeAnswer,suggestions:["Test et"]});
const fencedMarker = '\x60\x60\x60text\nSTELL_FOLLOWUPS: ["Örnek"]\n\x60\x60\x60';
assert.deepEqual(parseConversationReply(fencedMarker,"code"),{answer:fencedMarker,suggestions:fallbackSuggestions("code")});
assert.deepEqual(parseConversationReply("Yanıt\nSTELL_FOLLOWUPS: []","general"),{answer:"Yanıt",suggestions:[]});
assert.deepEqual(parseConversationReply("Yanıt\nSTELL_FOLLOWUPS: [bad]","analysis"),{answer:"Yanıt",suggestions:fallbackSuggestions("analysis")});
assert.deepEqual(parseConversationReply("Yanıt\nSTELL_FOLLOWUPS: [1,null,\"a\"]","general"),{answer:"Yanıt",suggestions:[]});
const markerOnly='STELL_FOLLOWUPS: ["Örnek ver"]';
assert.deepEqual(parseConversationReply(markerOnly,"general"),{answer:markerOnly,suggestions:fallbackSuggestions("general")});
const copy = fallbackSuggestions("code");
copy.push("changed");
assert.equal(fallbackSuggestions("code").length,3);

const system = conversationInstructions({models:["synthetic / model"],tools:["synthetic tool"]});
assert.match(system,/Stell AI/);
assert.ok(system.length<=6000);
const messages = Object.freeze([Object.freeze(user("Synthetic question")),Object.freeze(assistant("Synthetic answer")),Object.freeze(user("Continue"))]);
const key = "synthetic-provider-key";
assert.equal(input.safeParse({action:"chat",service:"openai",key,model:"fixture-model",messages,system:"x".repeat(6001)}).success,false);
assert.equal(input.safeParse({action:"chat",service:"openai",key,model:"fixture-model",messages:[{role:"system",content:"not a user turn"}]}).success,false);
const adapters=[
 ["openai","fixture-model","https://api.openai.com/v1/chat/completions","chat"],
 ["openai","fixture-codex","https://api.openai.com/v1/responses","responses"],
 ["anthropic","fixture-model","https://api.anthropic.com/v1/messages","anthropic"],
 ["gemini","fixture-model","https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent","gemini"],
 ["qwen","fixture-model","https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions","chat"],
 ["deepseek","fixture-model","https://api.deepseek.com/chat/completions","chat"],
 ["mistral","fixture-model","https://api.mistral.ai/v1/chat/completions","chat"],
 ["groq","fixture-model","https://api.groq.com/openai/v1/chat/completions","chat"],
 ["openrouter","fixture-model","https://openrouter.ai/api/v1/chat/completions","chat"],
 ["xai","fixture-model","https://api.x.ai/v1/chat/completions","chat"],
];
global.fetch=async()=>{throw Error("Unexpected live fetch");};
(async()=>{
 let count=0;
 for (const [service,model,url,style] of adapters) {
   for(const guidance of [system,undefined]) {
     const data=input.parse({action:"chat",service,key,model,messages,...(guidance?{system:guidance}:{})});
     let called=0;
     const result=await connect(data,async(address,opts)=>{
       called++; assert.equal(address,url); assert.equal(opts.method,"POST");assert.equal(opts.redirect,"error");assert.equal(opts.cache,"no-store");
       const body=JSON.parse(opts.body);
       if(style==="responses"){
         assert.deepEqual(body.input,messages);
         assert.equal(body.instructions,guidance);
         assert.equal(body.store,false);
         return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:"Synthetic reply"}]}],usage:{total_tokens:20}});
       }
       if(style==="anthropic"){
         assert.deepEqual(body.messages,messages);
         assert.equal(body.system,guidance);
         return Response.json({content:[{type:"text",text:"Synthetic reply"}],usage:{input_tokens:13,output_tokens:7}});
       }
       if(style==="gemini"){
         assert.deepEqual(body.contents,messages.map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]})));
         assert.deepEqual(body.system_instruction,guidance?{parts:[{text:guidance}]}:undefined);
         return Response.json({candidates:[{content:{parts:[{text:"Synthetic reply"}]}}],usageMetadata:{totalTokenCount:20}});
       }
       assert.deepEqual(body.messages,guidance?[{role:"system",content:guidance},...messages]:messages);
       assert.equal(body.model,model);
       return Response.json({choices:[{message:{content:"Synthetic reply"}}],usage:{total_tokens:20}});
     });
     assert.equal(called,1);
     assert.equal(result.reply,"Synthetic reply");
     assert.equal(result.tokens,20);
     count++;
   }
 }
 assert.equal(count,20);
 console.log("Stell conversation: context, follow-up/parser bounds, system validation and 20 mocked provider payloads passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
