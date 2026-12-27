"use client";
import { useState } from "react";
import { tasks, type Task } from "@/lib/admin/routing";
type Rating="useful"|"notUseful";
export type MemoryView={enabled:boolean;notes:{id:string;text:string;scope:Task|"all";at:number}[];experienceCount:number;replyCount:number;feedbackCount:number;toolCount:number;confirmedTools:number};
const btn="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 disabled:opacity-50";
type Props={call:(body:object)=>Promise<any>;disabled:boolean;setBusy:(busy:boolean)=>void};
export function StellMemoryPanel({call,disabled,setBusy}:Props) {
  const [memory,setMemory]=useState<MemoryView>();
  const [note,setNote]=useState("");
  const [scope,setScope]=useState<Task|"all">("all");
  const [busy,setLocalBusy]=useState(false);
  const [error,setError]=useState("");
  async function run(body:object,clear=false) {
    if(busy||disabled)return;
    setLocalBusy(true);setBusy(true);setError("");
    try {const response=await call(body);setMemory(response.memory);if(clear)setNote("");}
    catch(e){setError(e instanceof Error?e.message:"Hafıza işlemi başarısız.");}
    finally{setLocalBusy(false);setBusy(false);}
  }
  return <details className="my-2 rounded-lg border border-slate-200 p-2">
    <summary className="cursor-pointer font-medium text-blue-700" onClick={e=>{if(!e.currentTarget.parentElement?.hasAttribute("open"))void run({action:"memoryList"});}}>Stell AI · Kalıcı hafıza ve öğrenme</summary>
    <div className="mt-3 space-y-3">
      <p className="text-xs text-slate-600">Kaydettiğiniz notlar şifreli kasada kalır; hafıza açıkken ilgili notlar seçili yapay zekâya bağlam olarak gönderilir. Sohbet ve araç çıktıları otomatik hafıza notu yapılmaz. Model yönlendirme yalnızca son 30 gündeki sınırlı deneyimlerden öğrenir.</p>
      {!memory&&<button type="button" className={btn} disabled={disabled||busy} onClick={()=>void run({action:"memoryList"})}>Hafızayı yükle</button>}
      {memory&&<>
        <div className="flex flex-wrap items-center gap-2">
          <strong>{memory.enabled?"Hafıza ve öğrenme açık":"Hafıza ve öğrenme duraklatıldı"}</strong>
          <button type="button" className={btn} disabled={disabled||busy} onClick={()=>void run({action:"memoryToggle",memoryEnabled:!memory.enabled})}>{memory.enabled?"Duraklat":"Etkinleştir"}</button>
          <button type="button" className={btn} disabled={disabled||busy} onClick={()=>void run({action:"memoryList"})}>Yenile</button>
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 text-xs">
          <p><strong>{memory.notes.length}/30</strong> kalıcı not</p>
          <p><strong>{memory.replyCount}/{memory.experienceCount}</strong> yanıt alınan model denemesi</p>
          <p><strong>{memory.confirmedTools}/{memory.toolCount}</strong> doğrulanan sunucu aracı</p>
          <p><strong>{memory.feedbackCount}</strong> yanıt değerlendirmesi</p>
        </div>
        <label className="block font-medium">Hatırlanacak tercih veya proje bilgisi
          <textarea className={btn+" mt-1 w-full"} rows={3} maxLength={500} placeholder="Örn. Kod değişikliklerinde önce test planı hazırla." value={note} disabled={disabled||busy} onChange={e=>setNote(e.target.value)}/>
        </label>
        <p className="text-xs text-slate-600">Parola, API anahtarı, özel kimlik bilgileri veya hassas veriler yazmayın.</p>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Not kapsamı" className={btn} disabled={disabled||busy} value={scope} onChange={e=>setScope(e.target.value as Task|"all")}>
            <option value="all">Tüm görevler</option>
            {Object.entries(tasks).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" className={btn} disabled={disabled||busy||note.trim().length<3} onClick={()=>void run({action:"memorySave",memoryNote:note,memoryScope:scope},true)}>Notu kaydet ve kullan</button>
        </div>
        {memory.notes.map(n=><div key={n.id} className="flex items-start gap-2 rounded-lg border p-2"><div className="min-w-0 flex-1"><p className="whitespace-pre-wrap break-words">{n.text}</p><p className="text-xs text-slate-500">{n.scope==="all"?"Tüm görevler":tasks[n.scope]}</p></div><button type="button" className={btn} disabled={disabled||busy} onClick={()=>{if(confirm("Bu not etkin hafızadan silinsin mi?"))void run({action:"memoryDelete",memoryId:n.id});}}>Sil</button></div>)}
        <button type="button" className={btn+" text-red-700"} disabled={disabled||busy} onClick={()=>{if(confirm("Etkin hafıza ve öğrenme kayıtları temizlensin mi? Kasa, anahtarlar ve sohbet arşivi korunur; şifreli eski kasa sürümleri mevcut olabilir."))void run({action:"memoryClear"});}}>Hafızayı ve öğrenme kayıtlarını temizle</button>
      </>}
      {error&&<p role="alert" className="text-amber-800">{error}</p>}
    </div>
  </details>;
}
export function ExperienceFeedback({id,call,disabled,setBusy}:Props&{id:string}) {
  const [rating,setRating]=useState<Rating>();
  const [error,setError]=useState("");
  const [busy,waiting]=useState(false);
  async function vote(value:Rating) {
    if(disabled||busy)return;
    waiting(true);setBusy(true);setError("");
    try {await call({action:"memoryFeedback",memoryId:id,memoryRating:value});setRating(value);}
    catch(e){setError(e instanceof Error?e.message:"Değerlendirme kaydedilemedi.");}
    finally{waiting(false);setBusy(false);}
  }
  return <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
    <span>Yanıt yararlı mı?</span>
    <button type="button" className={btn+(rating==="useful"?" bg-blue-100":"")} aria-pressed={rating==="useful"} disabled={disabled||busy} onClick={()=>void vote("useful")}>Evet</button>
    <button type="button" className={btn+(rating==="notUseful"?" bg-blue-100":"")} aria-pressed={rating==="notUseful"} disabled={disabled||busy} onClick={()=>void vote("notUseful")}>Hayır</button>
    {rating&&<span role="status">Öğrenme kaydedildi.</span>}
    {error&&<span role="alert" className="text-amber-800">{error}</span>}
  </div>;
}
