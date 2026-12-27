"use client";
import { useEffect, useRef, useState } from "react";
import { getAdminHealth, getAdminQueues, getAdminFiles, getServerResources, runStudioCommand } from "@/lib/api/admin";
import { validateAction, type AgentAction, type AgentPlan, type AgentReceipt } from "@/lib/admin/agentProtocol";
import type { ToolDraft } from "./UnifiedChat";

const btn="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 disabled:opacity-50";
const primary="rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50";
const toolLabels: Record<AgentAction["tool"],string>={
  capabilities:"Bağlantı ve araç envanteri",
  system_health:"Sistem sağlık kontrolü", system_queues:"İş kuyruklarını kontrol et", system_files:"CAD ve dosya durumlarını listele", system_resources:"Sunucu kaynaklarını kontrol et",
  github_repo:"GitHub depo bilgisi", github_list:"GitHub dizin listele", github_read:"GitHub dosya oku",
  github_branch:"GitHub yeni dal oluştur", github_commit:"GitHub dalına commit gönder", github_pr:"GitHub taslak PR oluştur",
  drive_list:"Drive dosya ara", drive_read:"Drive metin oku", infra_check:"Altyapı bağlantısını kontrol et",
  social_inbox:"İzinli sosyal akışı oku", social_check:"Sosyal bağlantıyı kontrol et", shell_run:"İzole Shell komutu", studio_run:"İzole Studio testi", studio_open:"Studio taslağı aç",
};
type Props={
  goal:string; target:string; ready:boolean;
  think:(goal:string,trace:AgentReceipt[])=>Promise<{plan:AgentPlan;attempts?:string[]}>;
  execute:(action:AgentAction)=>Promise<unknown>;
  launch:(draft:ToolDraft)=>void; onBusy:(busy:boolean)=>void; close:()=>void;
};
async function shell(body:object) {
  const r=await fetch("/stell-shell",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await r.json().catch(()=>({}));
  if(!r.ok || data.error) throw Error(data.error || "Shell HTTP "+r.status);
  return data;
}
async function runTool(action:AgentAction,execute:Props["execute"],launch:Props["launch"]):Promise<{ok:boolean;result:unknown}> {
  if(action.tool==="system_health") {
    const raw=await getAdminHealth();
    const result=Object.fromEntries(Object.entries(raw).filter(([key])=>["api","db","redis","rq","step_pool","worker","storage"].includes(key)));
    if(!Object.keys(result).length) throw Error("Sağlık durumu doğrulanamadı.");
    return {ok:true,result};
  }
  if(action.tool==="system_queues") return {ok:true,result:await getAdminQueues()};
  if(action.tool==="system_files") { const rows=await getAdminFiles();return {ok:true,result:{count:rows.length,files:rows.slice(0,30).map(x=>({name:x.original_filename,status:x.status,created:x.created_at}))}}; }
  if(action.tool==="system_resources") return {ok:true,result:await getServerResources(AbortSignal.timeout(12000))};
  if(action.tool==="shell_run") {
    const created=await shell({action:"start"});
    if(typeof created.session!=="string" || !/^[a-f0-9]{48}$/.test(created.session)) throw Error("Shell oturumu doğrulanamadı.");
    let stopped=false;
    let data;
    try { data=await shell({action:"run",session:created.session,command:action.command}); }
    finally { try { const r=await shell({action:"stop",session:created.session});stopped=r.stopped===true; } catch {} }
    if(!Number.isInteger(data.code))throw Error("Shell çıkış kodu doğrulanamadı.");
    return {ok:data.code===0,result:{code:data.code,output:String(data.output??"").slice(0,14000),sandboxStopped:stopped,scope:"Ağsız geçici Shell; üretim terminali değil."}};
  }
  if(action.tool==="studio_run") {
    const r=await runStudioCommand(action.command,{},action.sha);
    if(!Number.isInteger(r.code))throw Error("Studio çıkış kodu doğrulanamadı.");
    return {ok:r.code===0,result:{code:r.code,output:String(r.output??"").slice(0,14000),sha:action.sha}};
  }
  if(action.tool==="studio_open") {
    launch({tool:"repo",text:action.task});
    return {ok:true,result:{notice:"Studio görev taslağı açıldı. Kod henüz düzenlenmedi veya test edilmedi."}};
  }
  return {ok:true,result:await execute(action)};
}
export default function AgentPanel({goal,target,ready,think,execute,launch,onBusy,close}:Props) {
  const [plan,setPlan]=useState<AgentPlan>();
  const [attempts,setAttempts]=useState<string[]>([]);
  const [receipts,setReceipts]=useState<AgentReceipt[]>([]);
  const [trace,setTrace]=useState<AgentReceipt[]>([]);
  const [pending,setPending]=useState<AgentReceipt>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [task,setTask]=useState(goal);
  const [clarification,setClarification]=useState("");
  const [dialogue,setDialogue]=useState<{question:string;reply:string}[]>([]);
  const running=useRef(false), alive=useRef(true), started=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  function setWorking(value:boolean) { running.current=value;setBusy(value);onBusy(value); }
  async function planNext(next:AgentReceipt[], nextGoal=task) {
    if(running.current || !ready)return;
    if(next.length>=12){setError("Bu görev için 12 adım sınırına ulaşıldı. Yeni görevle devam edin.");return;}
    setWorking(true);setError("");setPlan(undefined);
    try {
      const result=await think(nextGoal,next.slice(-4));
      if(!alive.current)return;
      setPlan(result.plan);setAttempts(result.attempts??[]);
    } catch(e) { if(alive.current)setError(e instanceof Error?e.message:"Plan alınamadı."); }
    finally { running.current=false;onBusy(false);if(alive.current)setBusy(false); }
  }
  useEffect(()=>{
    // Gönder düğmesiyle başlatıldı; Strict Mode aynı ücretli planı iki kez çağırmasın.
    if(!started.current && ready){started.current=true;void planNext([]);}
  },[ready]);
  async function run() {
    if(running.current||!ready||!plan||!("action" in plan))return;
    const action=validateAction(plan.action);
    if(!action){setError("Geçersiz araç. Çalıştırılmadı.");return;}
    if(action.tool==="github_commit" && action.blob && !receipts.some(r=>{if(r.tool!=="github_read"||!r.ok)return false;try{const d=JSON.parse(r.detail);return d.path===action.path&&d.blob===action.blob&&typeof d.content==="string";}catch{return false;}})) {
      setError("Mevcut dosyayı önce tam olarak GitHub aracından okuyun. Bu commit önerisi çalıştırılmadı.");return;
    }
    if(!confirm(toolLabels[action.tool]+" işlemi yukarıdaki parametrelerle gerçekten çalıştırılsın mı?"+
      (["github_branch","github_commit","github_pr"].includes(action.tool)?" GitHub'da kalıcı kayıt oluşur.":"")+
      (["shell_run","studio_run"].includes(action.tool)?" Geçici Sandbox ücreti oluşabilir.":"")))return;
    setWorking(true);setError("");setPlan(undefined);
    let receipt:AgentReceipt;
    try {
      const {ok,result}=await runTool(action,execute,launch);
      const detail=JSON.stringify(result,null,2);
      receipt={tool:action.tool,ok,detail:detail.length>16000?detail.slice(0,15950)+"\n[Sonuç 16000 karakterde kısaltıldı.]":detail};
    } catch(e) {
      receipt={tool:action.tool,ok:false,detail:e instanceof Error?e.message:"İşlem sonucu doğrulanamadı."};
    } finally {running.current=false;onBusy(false);if(alive.current)setBusy(false);}
    if(!alive.current)return;
    setReceipts(old=>[...old,receipt]);setPending(receipt);
  }
  return <section className="my-3 space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold text-blue-950">Stell AI · Görev yardımcısı</h3>
      <button type="button" className={btn} disabled={busy} onClick={close}>Görevi kapat</button>
    </div>
    <p className="whitespace-pre-wrap break-words font-medium">{goal}</p>
    <p className="text-xs text-slate-600">Model: {target} · En fazla 12 araç adımı. İşlem sonuçları ancak sizin onayınızla modele gönderilir. Görev bu oturumda geçicidir; ücret oluşabilir.</p>
    {!ready&&<p role="alert">Önce mevcut kasayı açın ve bir model seçin.</p>}
    {!!attempts.length&&<p className="break-words text-xs">{attempts.join(" → ")}</p>}
    {busy&&<p role="status">Görev işleniyor…</p>}
    {error&&<p role="alert" className="break-words text-amber-900">{error}</p>}
    {receipts.map((r,i)=><details key={i} open={i===receipts.length-1} className="rounded-lg border border-slate-200 bg-white p-2">
      <summary className="cursor-pointer font-medium">{i+1}. {toolLabels[r.tool]} · {r.ok?"İşlem doğrulandı":"İşlem başarısız / doğrulanamadı"}</summary>
      <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">{r.detail}</pre>
    </details>)}
    {dialogue.map((d,i)=><div key={i} className="space-y-1 rounded-lg bg-white p-2 text-sm"><p className="whitespace-pre-wrap break-words"><strong>Stell AI:</strong> {d.question}</p><p className="whitespace-pre-wrap break-words"><strong>Siz:</strong> {d.reply}</p></div>)}
    {plan&&"answer" in plan&&<div className="rounded-lg bg-white p-3"><p className="font-semibold text-slate-700">Stell AI yanıtı</p><p className="whitespace-pre-wrap break-words">{plan.answer}</p><p className="mt-2 text-xs text-slate-500">Gerçek işlem kanıtı yukarıdaki araç kayıtlarıdır.</p></div>}
    {plan&&"action" in plan&&<div className="space-y-2 rounded-lg bg-white p-3">
      <p className="font-semibold">{toolLabels[plan.action.tool]}</p>
      <p className="break-words">{plan.reason}</p>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(plan.action,null,2)}</pre>
      <button type="button" className={primary} disabled={busy||!ready} onClick={()=>void run()}>Bu işlemi onayla ve çalıştır</button>
    </div>}
    {pending&&!busy&&<div className="flex flex-wrap gap-2">
      <button type="button" className={primary} disabled={!ready} onClick={()=>{
        if(!confirm("Yukarıdaki son işlem sonucunu seçili modele (otomatik modda izinli sağlayıcılara) gönderip göreve devam edilsin mi? Gizli veya kişisel bilgi varsa göndermeyin."))return;
        const next=[...trace,pending];setTrace(next);setPending(undefined);void planNext(next);
      }}>Sonucu modele gönder ve devam et</button>
      <button type="button" className={btn} onClick={()=>setPending(undefined)}>Sonucu paylaşma</button>
    </div>}
    {!busy&&!pending&&ready&&plan&&"answer" in plan&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();const answer=clarification.trim();if(!answer)return;const next=task+"\nStell AI: "+plan.answer.slice(0,400)+"\nKullanıcı: "+answer;if(next.length>4000){setError("Görev bağlamı 4000 karaktere ulaştı. Yeni görev açın.");return;}setDialogue(old=>[...old,{question:plan.answer,reply:answer}]);setTask(next);setClarification("");void planNext(trace,next);}}>
      {!!plan.suggestions?.length&&<div className="flex flex-wrap gap-2">{plan.suggestions.map(s=><button className={btn} key={s} type="button" onClick={()=>setClarification(s)}>{s}</button>)}</div>}
      <textarea aria-label="Ajanla devam et" className="w-full rounded-lg border border-slate-300 bg-white p-2" rows={2} maxLength={600} value={clarification} onChange={e=>setClarification(e.target.value)} placeholder="Yanıtla veya yeni bir adım iste…"/><button className={primary} type="submit" disabled={!clarification.trim()}>Göreve devam et</button>
    </form>}
    {!busy&&!plan&&!pending&&ready&&<button type="button" className={btn} onClick={()=>void planNext(trace)}>Planla / yeniden planla</button>}
  </section>;
}
