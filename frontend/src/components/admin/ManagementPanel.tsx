"use client";
import { useEffect,useRef,useState } from "react";
import { INTERVAL,SYSTEM_MAP,type ManagementReport,type Finding } from "@/lib/admin/managementCore";
type Status={configured:boolean;intervalMinutes:number;publicReports:ManagementReport[];ownerReports:ManagementReport[];now:number;scheduled?:boolean};
const button="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-blue-800 disabled:opacity-50";
const dates=(at:number)=>new Date(at).toLocaleString("tr-TR");
export default function ManagementPanel({visible,review,registered,available}:{visible:boolean;review:(text:string)=>void;registered?:number;available?:number}){
  const [status,setStatus]=useState<Status>();const [error,setError]=useState("");const [busy,setBusy]=useState(false);const running=useRef(false);
  async function load(check:boolean){
    if(running.current)return;running.current=true;setBusy(true);setError("");
    try{
      const res=await fetch("/owner-management",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:check?"check":"status"}),signal:AbortSignal.timeout(35000)});
      const data=await res.json();if(!res.ok||data.error)throw Error(data.error||"Denetim alınamadı.");
      setStatus(data);
    }catch(e){setError(e instanceof Error?e.message:"Denetim doğrulanamadı.");}
    finally{running.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!visible)return;
    void load(true);
    const timer=setInterval(()=>{if(document.visibilityState==="visible")void load(true);},5*60*1000);
    return()=>clearInterval(timer);
  },[visible]);
  const publicReport=status?.publicReports[0],ownerReport=status?.ownerReports[0];
  const fresh=(r?:ManagementReport)=>!!r&&Date.now()-r.at<=INTERVAL*2;
  const live=fresh(publicReport),deep=fresh(ownerReport);
  const rows=[publicReport,ownerReport].filter((r):r is ManagementReport=>!!r);
  function inspect(r:ManagementReport,f:Finding){
    review(" /ajan StellCodex yönetim denetimindeki şu bulguyu araştır. Önce güncel salt okunur kanıtı doğrula, ardından çözüm öner. Üretimi değiştirme.\n"+JSON.stringify({scope:r.scope,at:new Date(r.at).toISOString(),finding:f})); 
  }
  return <section hidden={!visible} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Stell AI · Yönetim ve bildirimler</h2><button type="button" className={button} disabled={busy} onClick={()=>void load(true)}>{busy?"Denetleniyor…":"Denetle"}</button></div>
    <p className="mt-2 text-sm text-slate-700" role="status">{!status?"Denetim kanıtı yükleniyor.":live?"Arka plan web/API denetimi: son kayıt "+dates(publicReport!.at):status.configured?"Arka plan denetimi yapılandırılmış; güncel kayıt henüz doğrulanmadı.":"Arka plan zamanlayıcısı yapılandırılmamış."}</p>
    <p className="text-xs text-slate-600">{deep?"Yönetici denetimi: "+dates(ownerReport!.at):"Güncel yönetici denetimi yok."} · Arka plan hedefi 15 dk; derin sistem ölçümleri bu yönetici oturumu açıkken yapılır. Her ölçüm erişim kanıtıdır, tam sistem sağlığı garantisi değildir.</p>
    <p className="text-xs text-slate-600">{registered===undefined?"Model envanteri: kasa açık değil.":"Kayıtlı model hesabı: "+registered+" · Yerel otomatik seçime açık: "+(available??0)+" (sağlayıcı canlılığı test edilmedi)."}</p>
    {error&&<p role="alert" className="mt-2 rounded bg-amber-50 p-2 text-amber-900">{error} Eski kayıtlar güncel sayılmaz.</p>}
    {!rows.length&&<p className="mt-2 text-slate-600">Henüz doğrulanmış kayıt yok.</p>}
    {rows.map(r=><div key={r.scope} className="mt-3 space-y-2 border-t pt-2">
      <h3 className="font-medium">{r.scope==="public"?"Arka plan denetimi":"Derin sistem denetimi"} · {fresh(r)?"Güncel":"Eski kayıt"}</h3>
      {r.findings.length===0&&<p className="text-slate-600">Bu ölçümün kapsadığı alanlarda uyarı yok.</p>}
      {r.findings.map(f=><div key={f.id} className={"rounded-lg border p-2 "+(f.severity==="critical"?"border-red-300 bg-red-50":"border-amber-200 bg-amber-50")}>
        <p className="font-semibold">{f.title} · {f.severity==="critical"?"Kritik":f.severity==="unknown"?"Bilinmiyor":"Uyarı"}</p>
        <p>{f.evidence}</p><p className="text-slate-700">{f.next}</p>
        <button type="button" className={button+" mt-1"} onClick={()=>inspect(r,f)}>Stell AI ile incele</button>
      </div>)}
      {!!r.resolved.length&&<p className="text-green-800">Son ölçümde normale dönen: {r.resolved.join(", ")}</p>}
      <details><summary className="cursor-pointer text-blue-700">Ölçüm kanıtları</summary><ul className="divide-y">{r.signals.map(s=><li key={s.id} className="flex flex-wrap justify-between gap-2 py-1"><span>{s.label}</span><span>{s.value}</span></li>)}</ul></details>
    </div>)}
    <details className="mt-3"><summary className="cursor-pointer font-medium text-blue-700">Sistem haritası ve geçmiş</summary>
      <ul className="list-disc space-y-1 pl-5 mt-2 text-slate-700">{SYSTEM_MAP.map(x=><li key={x}>{x}</li>)}</ul>
      {status&&[...status.publicReports,...status.ownerReports].sort((a,b)=>b.at-a.at).map(r=><p key={r.scope+r.slot} className="mt-1 text-xs">{dates(r.at)} · {r.scope==="public"?"Arka plan":"Yönetici"} · {r.findings.length} bulgu</p>)}
    </details>
  </section>;
}
