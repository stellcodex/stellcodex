"use client";

import { detectTask, tasks, type Entry } from "@/lib/admin/routing";
import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ApiError, apiFetch } from "@/lib/api/fetch";
import { getAdminHealth, getAdminQueues, getAdminFailedJobs, getAdminUsers, getAdminFiles, getAdminAudit, getOwnerApprovals, sendOwnerStellMessage, decideOwnerApproval } from "@/lib/api/admin";

const StellShell = dynamic(() => import("./StellShell"), { ssr: false });
import Connections from "./Connections";
const Studio = dynamic(() => import("./Studio"), { ssr: false });
const sections = ["Ana sayfa", "Stell AI", "Bağlantılar", "Onaylar ve görevler", "Servisler ve kaynaklar", "Stell Studio", "StellShell", "Sürüm geçişi", "CAD operasyonları", "Kullanıcılar ve erişim", "Hesaplar ve maliyet", "Raporlar ve geçmiş"] as const;
type Section = typeof sections[number];
type Data = {
  health?: Awaited<ReturnType<typeof getAdminHealth>>;
  queues?: Awaited<ReturnType<typeof getAdminQueues>>;
  failures?: Awaited<ReturnType<typeof getAdminFailedJobs>>;
  users?: Awaited<ReturnType<typeof getAdminUsers>>;
  files?: Awaited<ReturnType<typeof getAdminFiles>>;
  audit?: Awaited<ReturnType<typeof getAdminAudit>>;
  approvals?: Awaited<ReturnType<typeof getOwnerApprovals>>;
};
const button = "min-h-11 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50";
const linkStyle = "inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-blue-800 hover:bg-blue-50";
const providers = [
  ["GitHub", "Kod, PR, CI", "https://github.com/stellcodex"],
  ["Vercel", "Web yayını", "https://vercel.com/dashboard"],
  ["Render", "Backend", "https://dashboard.render.com/"],
  ["Neon", "PostgreSQL", "https://console.neon.tech/"],
  ["AWS", "İşçiler ve altyapı", "https://console.aws.amazon.com/"],
  ["Google Drive", "Arşiv ve yedek", "https://drive.google.com/"],
  ["Cloudflare", "DNS", "https://dash.cloudflare.com/"],
  ["Kaggle", "Eğitim ortamı", "https://www.kaggle.com/"],
  ["Hugging Face", "Model deposu", "https://huggingface.co/"],
  ["Meta", "Sosyal ve mesajlaşma", "https://developers.facebook.com/apps/"],
  ["LinkedIn", "Hesap entegrasyonu", "https://www.linkedin.com/developers/apps"],
] as const;

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="mb-3 text-lg font-bold text-slate-900">{title}</h2>{children}</section>;
}
function Unknown({ text = "Veri henüz doğrulanmadı." }: { text?: string }) {
  return <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">{text}</p>;
}
function Entries({ rows, empty = "Bu sorgudan kayıt dönmedi." }: { rows?: Array<{ key: string; title: string; detail: string }> ; empty?: string }) {
  if (rows === undefined) return <Unknown />;
  if (rows.length === 0) return <p className="text-sm text-slate-700">{empty}</p>;
  return <ul className="divide-y divide-slate-200">{rows.map(r => <li key={r.key} className="grid gap-1 py-3 sm:grid-cols-[1fr_1fr]"><span className="break-words font-medium">{r.title}</span><span className="break-words text-sm text-slate-600">{r.detail}</span></li>)}</ul>;
}
function StellConversation() {
  const [message,setMessage] = React.useState("");
  const [history,setHistory] = React.useState<Array<{ sender:string; text:string }>>([]);
  const [sessionId,setSessionId] = React.useState<string | undefined>();
  const [busy,setBusy] = React.useState(false);
  const [error,setError] = React.useState("");
  const sending = React.useRef(false);
  const [device,setDevice]=React.useState<{profile:string;generation?:string}>();
  const [auto,setAuto]=React.useState(false);
  const [revision,refreshDevice]=React.useState(0);
  React.useEffect(()=>{
    const refresh=()=>{check(true);refreshDevice(n=>n+1)};
    window.addEventListener("stell-device-change",refresh);
    return ()=>window.removeEventListener("stell-device-change",refresh)
  },[]);
  const [checking,check]=React.useState(true);
  React.useEffect(()=>{
    let active=true;
    setAuto(false);setDevice(undefined);setHistory([]);setSessionId(undefined);
    fetch("/owner-connections/vault",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"resume"})})
      .then(r=>r.json()).then(data=>{
        if(active&&data.active&&data.routes.some((e:Entry)=>e.policy.enabled)){
          setDevice({profile:data.profile,generation:data.generation});setAuto(true);
        }
      }).catch(()=>{}).finally(()=>{if(active)check(false)});
    return ()=>{active=false};
  },[revision]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (sending.current || !message.trim()) return;
    sending.current = true; setBusy(true); setError("");
    try {
      if(auto&&device){
        const task=detectTask(message);
        const messages=[{role:"user",content:message.trim()}];
        for(let i=history.length-2;i>=0&&messages.length<11;i-=2){
          const pair=[{role:"user",content:history[i].text},{role:"assistant",content:history[i+1].text}];
          if(pair.some(m=>m.content.length>32000)||JSON.stringify([...pair,...messages]).length>100000)break;
          messages.unshift(...pair);
        }
        const res=await fetch("/owner-connections/vault",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...device,action:"automatic",task,messages})});
        const data=await res.json();
        if(!res.ok||!data.reply){setError(data.error||"Bağlantılarınızı kontrol edin.");return}
        setHistory(h=>[...h,{sender:"Siz",text:message.trim()},{sender:tasks[task]+" · "+data.attempts.join(" → "),text:data.reply}]);
        setError(data.notice??"");setMessage("");return;
      }
      const result = await sendOwnerStellMessage(message,sessionId);
      setHistory(h=>[...h,{sender:"Siz",text:message.trim()},{sender:"Stell AI",text:result.reply}]);
      setSessionId(result.session_id); setMessage("");
    } catch (err) {
      setError(err instanceof ApiError && err.status===403 ? "Ürün sahibi yetkisi doğrulanamadı."
        : "Stell AI motoru yanıt vermedi. Mesajınız korunuyor; sahte yanıt oluşturulmadı.");
    } finally { sending.current=false; setBusy(false); }
  }
  return <Panel title="Stell AI çalışma masası">
    {device&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" style={{width:18,height:18}} disabled={busy} checked={auto} onChange={e=>{setAuto(e.target.checked);setSessionId(undefined);setHistory([]);setError("")}}/>Otomatik seçim · Mod değişince yeni sohbet başlar</label>}
    {auto?<p className="my-3 text-sm">Mesaj ve son 5 konuşma turu, iş türü ve kotaya göre en fazla 3 bağlı yapay zekâ servisine gönderilebilir. Ücret oluşabilir.</p>:<p className="mb-4 text-sm text-slate-600">Talimat gönder, yanıtı incele. Sohbet üzerinden otomatik araç çalıştırma kapalıdır.</p>}
    <div role="log" aria-label="Sohbet" aria-live="polite" className="mb-4 max-h-[420px] min-h-36 space-y-3 overflow-auto">
      {!history.length && <p className="text-sm text-slate-600">{checking?"Bağlantılar kontrol ediliyor…":auto?"İşinizi yazın. Uygun hesabı otomatik seçeceğim.":"Stell AI ile sohbet edebilirsiniz."}</p>}
      {history.map((m,i)=><div key={i} className={m.sender==="Siz"?"ml-auto max-w-[95%] rounded-xl bg-blue-100 p-3":"mr-auto max-w-[95%] rounded-xl bg-slate-100 p-3"}><p className="mb-1 text-xs font-bold">{m.sender}</p><p className="whitespace-pre-wrap break-words text-sm">{m.text}</p></div>)}
      {busy && <p role="status" className="text-sm">Yanıt bekleniyor…</p>}
    </div>
    {error && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    <form onSubmit={submit} className="grid gap-3">
      <label htmlFor="stell-owner-prompt" className="font-semibold">Stell AI&apos;a talimat ver</label>
      <textarea id="stell-owner-prompt" className="min-h-24 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900" value={message} onChange={e=>setMessage(e.target.value)} maxLength={8000} disabled={busy} placeholder="Sistemin son durumunu incele…" />
      <div className="flex flex-wrap gap-2"><button className={button} disabled={checking||busy||!message.trim()} type="submit">Gönder</button><button type="button" className={linkStyle} disabled={busy} onClick={()=>{setHistory([]);setSessionId(undefined);setError("");}}>Yeni sohbet</button></div>
    </form>
  </Panel>;
}

export function OwnerControlPanel({ ownerLabel,ownerId }: { ownerLabel: string;ownerId:string }) {
  const [logoutError,setLogoutError]=React.useState("");
  const [showConnections,visitConnections]=React.useState(false);
  const [active,setActive]=React.useState<Section>("Ana sayfa");
  const [data,setData]=React.useState<Data>({});
  const [failed,setFailed]=React.useState<string[]>([]);
  const [loading,setLoading]=React.useState(false);
  const [checked,setChecked]=React.useState("");
  const [decision,setDecision]=React.useState<{id:string; label:string; action:"approve"|"reject"}|null>(null);
  const [reason,setReason]=React.useState("");
  const [decisionError,setDecisionError]=React.useState("");
  const [deciding,setDeciding]=React.useState(false);
  const requestId=React.useRef(0);
  async function refresh() {
    const id=++requestId.current; setLoading(true); setData({}); setFailed([]);
    const calls=[
      ["health",getAdminHealth],["queues",getAdminQueues],["failures",getAdminFailedJobs],
      ["users",getAdminUsers],["files",getAdminFiles],["audit",getAdminAudit],["approvals",getOwnerApprovals],
    ] as const;
    const results=await Promise.allSettled(calls.map(([,load])=>load()));
    if(id!==requestId.current)return;
    const next:Data={}; const errors:string[]=[];
    results.forEach((r,i)=>{const name=calls[i][0];if(r.status==="fulfilled")Object.assign(next,{[name]:r.value});else errors.push(name);});
    setData(next);setFailed(errors);setChecked(new Date().toLocaleString("tr-TR"));setLoading(false);
  }
  React.useEffect(()=>{void refresh();return()=>{requestId.current++;};},[]);
  async function applyDecision(e:React.FormEvent) {
    e.preventDefault();if(!decision||deciding||!reason.trim())return;
    setDeciding(true);setDecisionError("");
    try {await decideOwnerApproval(decision.id,decision.action,reason);setDecision(null);setReason("");await refresh();}
    catch {setDecisionError("Onay işlemi doğrulanamadı. Sonucu kontrol etmeden tekrar göndermeyin.");}finally{setDeciding(false);}
  }
  const healthRows=data.health?Object.entries(data.health).filter(([key])=>["api","db","redis","rq","worker","storage"].includes(key)).map(([key,val])=>({key,title:({api:"API",db:"Veritabanı",redis:"Redis",rq:"Kuyruk",worker:"CAD işçisi",storage:"Depolama"} as Record<string,string>)[key],detail:String(val)==="ok"?"Yanıt verdi":String(val)==="fail"?"Sorun bildirildi":String(val)})):undefined;
  const queueRows=data.queues?.map(q=>({key:q.name,title:q.name,detail:`${q.queued_count} bekliyor · ${q.started_count} başladı · ${q.failed_count} hata`}));
  const failRows=data.failures?.slice(0,20).map(f=>({key:f.id,title:f.stage+" · "+f.error_class,detail:f.created_at}));
  const auditRows=data.audit?.slice(0,50).map(a=>({key:a.id,title:a.event_type,detail:a.created_at}));
  const [collapsed, collapse] = React.useState(false);
  const [drawer, openDrawer] = React.useState(false);
  const [visited, visit] = React.useState(false);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(()=>{
    const wide = matchMedia("(min-width: 1024px)");
    const reset = () => openDrawer(false);
    wide.addEventListener("change",reset);
    return () => wide.removeEventListener("change",reset);
  },[]);
  React.useEffect(()=>{
    if(drawer) dialog.current?.showModal();
    else dialog.current?.close();
  },[drawer]);
  const menu = <aside className="h-dvh w-[min(84vw,230px)] overflow-auto bg-[#172a43] p-4 text-white">
      <button aria-label="Menüyü kapat" className="float-right h-9 w-9 rounded hover:bg-slate-700" onClick={()=>drawer?openDrawer(false):collapse(true)}>✕</button>
      <div className="mb-5 flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-100 font-bold text-[#172a43]">S</span><div><div className="font-bold">StellCodex</div><div className="text-xs text-slate-300">Yönetim Masası</div></div></div>
      <nav aria-label="Yönetim bölümleri" className="grid grid-cols-1 gap-1">{sections.map(s=><button key={s} type="button" aria-pressed={active===s} onClick={()=>{setActive(s);if(s==="Bağlantılar"||s==="Stell AI")visitConnections(true);openDrawer(false);if(s==="Stell Studio")visit(true)}} className={`min-h-11 rounded-md px-3 py-2 text-left text-sm ${active===s?"bg-[#29486f] font-bold":"hover:bg-slate-700"}`}>{s}</button>)}</nav>
      <div className="mt-6 border-t border-slate-600 pt-4 text-sm text-slate-200 break-words">{ownerLabel}<div className="text-xs text-slate-300">Doğrulanmış ürün sahibi</div></div>
      <button type="button" className="mt-4 min-h-11 w-full rounded border border-slate-500 text-sm" onClick={async()=>{setLogoutError("");try{const response=await apiFetch("/auth/logout",{method:"POST"});if(!response.ok)throw new Error("logout");window.location.assign("/sign-in");}catch{setLogoutError("Oturum kapatma doğrulanamadı. Yeniden deneyin.");}}}>Oturumu kapat</button>{logoutError&&<p className="mt-3 text-sm text-amber-100" role="alert">{logoutError}</p>}
    </aside>;
  return <div className="flex min-h-screen bg-slate-100 text-slate-900">
    {!collapsed && <div className="sticky top-0 hidden h-dvh shrink-0 lg:block">{menu}</div>}
    <dialog ref={dialog} aria-label="Yönetim menüsü" onCancel={()=>openDrawer(false)}
      onClick={e=>{if(e.target===e.currentTarget)openDrawer(false)}}
      className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none max-w-none p-0 backdrop:bg-slate-950/50">{drawer&&menu}</dialog>
    <main className="min-w-0 flex-1 space-y-4 p-4 lg:p-7">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <button aria-label="Menüyü aç" aria-expanded={drawer} className={button+(collapsed?"":" lg:hidden")} onClick={()=>matchMedia("(min-width: 1024px)").matches?collapse(false):openDrawer(true)}>☰</button>
        <div className="flex-1"><p className="text-sm font-semibold text-blue-800">STELLCODEX / Yönetim</p><h1 className="mt-1 text-3xl font-bold">{active==="Ana sayfa"?"Yönetim Masası":active}</h1><p className="mt-1 text-sm text-slate-600">{checked?"Son sorgu: "+checked:"Sistem verileri sorgulanıyor."}</p></div><button className={button} type="button" disabled={loading} onClick={()=>void refresh()}>{loading?"Yenileniyor…":"Verileri yenile"}</button></header>
      {failed.length>0 && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Bazı kaynaklar erişilemedi: {failed.join(", ")}. Eksik sonuçlar sıfır olarak gösterilmez.</p>}
      {(active==="Ana sayfa"||active==="Stell AI") && <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><h2 className="font-bold">Stell AI ile doğrudan iletişim</h2><p className="mt-1 text-sm">Yanıt motoru ve gerçek sistem durumunu ayrı kontrol edin.</p></div>}
      <div hidden={active!=="Ana sayfa"}><StellConversation /></div>
      {active==="Ana sayfa" && <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Kaynakların durumu"><Entries rows={healthRows}/></Panel>
        <Panel title="Onaylar ve CAD"><p className="text-sm">Bekleyen onay sorgusu: {data.approvals===undefined?"Ölçülemedi":data.approvals.length+" kayıt"}</p><button className={button+" mt-3"} onClick={()=>setActive("Onaylar ve görevler")} type="button">Onayları incele</button><Entries rows={queueRows}/></Panel>
        <Panel title="İşlemci · RAM · depolama · API kotası"><Unknown text="Sağlayıcı ölçüm API'leri bağlanmadı. Canlı değerler gösterilemiyor."/></Panel>
        <Panel title="Son işlemler"><Entries rows={auditRows?.slice(0,5)}/></Panel>
      </div>}
      <div hidden={active!=="Bağlantılar"&&active!=="Stell AI"}>{showConnections&&<Connections key={ownerId}/>}</div>
      {active==="Onaylar ve görevler" && <Panel title="Bekleyen onaylar (son 200 kayıt)">
        {data.approvals===undefined?<Unknown/>:data.approvals.length===0?<p>Bekleyen onay bulunmadı.</p>:<ul className="divide-y">{data.approvals.map(a=><li key={a.id} className="space-y-2 py-3"><p className="break-words font-semibold">{a.filename||a.id}</p><p className="text-sm">{a.state_label} · {(a.risk_flags||[]).join(", ")||"Risk bayrağı bildirilmedi"}</p><div className="flex flex-wrap gap-2"><button className={button} onClick={()=>{setDecision({id:a.id,label:a.filename||a.id,action:"approve"});setReason("");}} type="button">Onayı incele</button><button className={linkStyle} type="button" onClick={()=>{setDecision({id:a.id,label:a.filename||a.id,action:"reject"});setReason("");}}>Reddetmeyi incele</button></div></li>)}</ul>}
        {decision&&<form className="mt-4 grid gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4" onSubmit={applyDecision}><p className="font-semibold">{decision.label} — {decision.action==="approve"?"Onayla":"Reddet"}</p><label htmlFor="owner-reason">İşlem gerekçesi</label><textarea className="rounded border p-2" id="owner-reason" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} required/><div className="flex flex-wrap gap-2"><button className={button} disabled={deciding||!reason.trim()} type="submit">Kararı gönder</button><button type="button" className={linkStyle} disabled={deciding} onClick={()=>{setDecision(null);setDecisionError("");}}>Vazgeç</button></div>{decisionError&&<p role="alert">{decisionError}</p>}</form>}
      </Panel>}
      {active==="Servisler ve kaynaklar" && <div className="grid gap-4 xl:grid-cols-2"><Panel title="Servis sağlığı"><Entries rows={healthRows}/></Panel><Panel title="Kuyruklar"><Entries rows={queueRows}/></Panel><Panel title="Kapasite ve limitler"><Unknown text="CPU, RAM, disk ve sağlayıcı kotaları henüz canlı ölçümle bağlı değil."/></Panel></div>}
      {visited && <div hidden={active!=="Stell Studio"}><Studio ownerId={ownerId} /></div>}
      <div hidden={active!=="StellShell"}><StellShell key={ownerId}/></div>
      {active==="Sürüm geçişi" && <Panel title="Sürüm ve dağıtım"><Unknown text="Canlı sürüm ve CI doğrulamaları bu panelde henüz ölçülmüyor. Sağlayıcı yayın kayıtlarını açın."/><div className="mt-3 flex flex-wrap gap-2"><a className={linkStyle} href="https://github.com/stellcodex/stellcodex/pulls">PR ve testler</a><a className={linkStyle} href="https://vercel.com/dashboard">Vercel</a><a className={linkStyle} href="https://dashboard.render.com/">Render</a></div></Panel>}
      {active==="CAD operasyonları" && <div className="grid gap-4 xl:grid-cols-2"><Panel title="CAD kuyrukları"><Entries rows={queueRows}/></Panel><Panel title="Son hata kayıtları"><Entries rows={failRows}/></Panel><Panel title="Dosyalar"><Entries rows={data.files?.slice(0,25).map(f=>({key:f.file_id,title:f.original_filename,detail:f.status}))}/><div className="mt-3 flex flex-wrap gap-2"><Link href="/projects" className={linkStyle}>Diskim ve projeler</Link><Link href="/admin/files" className={linkStyle}>Dosya yönetimi</Link></div></Panel></div>}
      {active==="Kullanıcılar ve erişim" && <Panel title="Son kullanıcı kayıtları (en fazla 200)"><Entries rows={data.users?.map(u=>({key:u.id,title:u.email||u.id,detail:u.role+" · "+(u.is_suspended?"Askıda":"Aktif")}))}/><Link className={linkStyle+" mt-3"} href="/admin/users">Kullanıcı yönetimi</Link></Panel>}
      {active==="Hesaplar ve maliyet" && <Panel title="Bağlantılar ve maliyet"><p className="mb-3 text-sm">Hesapların canlı kota ve faturaları bağlı değil; bağlantılar sağlayıcı panellerine gider.</p><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{providers.map(([name,description,url])=><div key={name} className="rounded-lg border p-3"><h3 className="font-semibold">{name}</h3><p className="text-sm text-slate-600">{description}</p><p className="mt-2 text-sm">Maliyet: Ölçülemedi</p><a href={url} className="mt-2 inline-flex min-h-11 items-center font-semibold text-blue-800 underline">Paneli aç</a></div>)}</div></Panel>}
      {active==="Raporlar ve geçmiş" && <div className="grid gap-4 xl:grid-cols-2"><Panel title="Servis kontrolü"><Entries rows={healthRows}/></Panel><Panel title="İşlem ve karar geçmişi"><Entries rows={auditRows}/><Link href="/admin/audit" className={linkStyle+" mt-3"}>Tüm yönetim kayıtları</Link></Panel><Panel title="Başarısız işler"><Entries rows={failRows}/></Panel></div>}
    </main>
  </div>;
}
