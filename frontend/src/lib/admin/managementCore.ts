// Deterministic operational policy. Intelligence/engineering authority remains STELL.AI.
export const INTERVAL=15*60*1000;
export const slotOf=(at=Date.now())=>Math.floor(at/INTERVAL);
export type SignalState="ok"|"warning"|"failed"|"unknown";
export type Signal={id:string;label:string;state:SignalState;value:string};
export type Finding={id:string;severity:"critical"|"warning"|"unknown";title:string;evidence:string;next:string};
export type ManagementReport={version:1;scope:"public"|"owner";slot:number;at:number;signals:Signal[];findings:Finding[];resolved:string[]};
export const SYSTEM_MAP=[
  "StellCodex: kullanıcı arayüzü ve FastAPI erişim/gateway sınırı.",
  "STELL.AI: bağımsız planlama, analiz, karar ve hafıza otoritesi.",
  "Orchestra: iş akışı yürütme ve durum otoritesi.",
  "GitHub: kaynak kodu ve kanonik V10 belgeleri; Drive: arşiv ve uzun vadeli kanıt.",
  "Vercel: yönetim arayüzü, şifreli kasa ve sınırlı izleme; AWS/sunucu: üretim çalışma ortamı.",
  "Arka plan denetimi yalnızca açık erişim kontrolleri; derin sağlık kontrolleri yönetici oturumuyla.",
] as const;
const rec:Record<string,string>={
  web:"Web erişimini ve son dağıtımı incele; otomatik yeniden dağıtım yapma.",
  api:"API yönlendirmesi ve backend çalışma durumunu incele.",
  admin:"Yönetici oturumu ve backend erişim durumunu doğrula.",
  db:"Veritabanı bağlantısını ve hata kayıtlarını salt okunur incele.",
  redis:"Redis erişimini ve yapılandırmasını incele.",
  rq:"İş kuyruğu bağlantısını kontrol et.",
  storage:"Depolama erişimini ve mevcut izinleri incele.",
  worker:"CAD işçisi ve kuyruk durumunu kontrol et.",
  step_pool:"STEP önizleme işçisi durumunu kontrol et.",
  disk:"Disk alanı kullanımını incele; dosya silme veya temizleme yapma.",
  memory:"Bellek kullanımını ve süreçleri incele.",
  cpu:"İşlemci yükünü ikinci ölçümle doğrula.",
  queues:"Kuyruk bekleyen ve başarısız işlerini incele; körlemesine yeniden çalıştırma.",
  "stell-runtime":"Bağımsız STELL.AI servis proxy bağlantısını ve dağıtımını kontrol et.",
};
export function makeReport(scope:ManagementReport["scope"],signals:Signal[],previous?:ManagementReport,now=Date.now()):ManagementReport {
  const findings:Finding[]=signals.filter(s=>s.state!=="ok").map(s=>{
    const repeated=previous?.signals.some(p=>p.id===s.id&&p.state==="failed")&&now-previous.at<=2*INTERVAL;
    return {id:s.id,severity:s.state==="failed"&&(scope==="owner"||repeated)?"critical":s.state==="unknown"?"unknown":"warning",title:s.label,evidence:s.value,next:rec[s.id]??"Kaynağı salt okunur doğrula."};
  });
  return {version:1,scope,slot:slotOf(now),at:now,signals,findings,resolved:(previous?.findings??[]).filter(f=>signals.some(s=>s.id===f.id&&s.state==="ok")).map(f=>f.title)};
}
const labels:Record<string,string>={api:"API",db:"Veritabanı",redis:"Redis",rq:"Kuyruk bağlantısı",storage:"Depolama",worker:"CAD işçisi",step_pool:"STEP önizleme"};
function obj(value:unknown):Record<string,unknown>{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function number(value:unknown):number|undefined{return typeof value==="number"&&Number.isFinite(value)&&value>=0?value:undefined;}
function ratio(value:unknown):number|undefined{
  if(!Array.isArray(value)||value.length!==2)return;
  const used=number(value[0]),total=number(value[1]);if(used===undefined||!total||used>total)return;
  return Math.round(used/total*1000)/10;
}
function metric(id:string,label:string,value:number|undefined,warning:number,critical:number):Signal{
  return {id,label,state:value===undefined||value>100?"unknown":value>=critical?"failed":value>=warning?"warning":"ok",value:value===undefined||value>100?"Ölçüm doğrulanamadı.":"%"+value};
}
export function ownerSignals(health:unknown,resources:unknown,queues:unknown,capabilities:unknown):Signal[]{
  const h=obj(health), r=obj(resources), c=obj(capabilities);
  const signals:Signal[]=[];
  for(const id of Object.keys(labels)){
    if(id==="storage"&&h.storage===undefined)continue; // optional S3 contract; not proof
    const v=h[id];
    signals.push({id,label:labels[id],state:v==="ok"||id==="worker"&&v==="standby"?"ok":v==="fail"?"failed":v==="unregistered"?"warning":"unknown",value:v==="ok"?"Backend OK":v==="fail"?"Backend FAIL":v==="standby"?"İş bekliyor":v==="unregistered"?"Kayıtlı işçi yok":"Doğrulanamadı"});
  }
  signals.push(metric("disk","Sunucu disk kullanımı",ratio(r.disk),80,95),metric("memory","Sunucu RAM kullanımı",ratio(r.memory),85,95),metric("cpu","Sunucu CPU kullanımı",number(r.cpu),90,99));
  const rows=obj(queues).queues;let waiting=0,failed=0;let valid=Array.isArray(rows)&&rows.length>0&&rows.length<=40;
  if(valid)for(const row of rows as unknown[]){const q=obj(row),w=number(q.queued_count),f=number(q.failed_count);if(w===undefined||f===undefined){valid=false;break;}waiting+=w;failed+=f;}
  signals.push({id:"queues",label:"İş kuyrukları",state:!valid?"unknown":failed>0||waiting>=50?"warning":"ok",value:valid?waiting+" bekleyen, "+failed+" başarısız kayıt (geçmiş olabilir)":"Kuyruk ölçümü doğrulanamadı."});
  const active=c.platform==="STELL.AI"&&c.mode==="ACTIVE"&&Array.isArray(c.modules)&&c.modules.length>0;
  signals.push({id:"stell-runtime",label:"Bağımsız STELL.AI",state:active?"ok":"unknown",value:active?"Kanonik yetenek uç noktası yanıt verdi; model çıkarımı test edilmedi.":"Yetenek uç noktası doğrulanamadı."});
  return signals;
}
export function reportContext(reports:ManagementReport[],now=Date.now()){
  const fresh=reports.filter(r=>now-r.at<=2*INTERVAL&&r.at<=now+5000);
  return "Sistem haritası (V10 ve kaynak kodu): "+SYSTEM_MAP.join(" ")+"\n"+
    (fresh.length? "Son denetim (sınırlı ölçümler): "+fresh.map(r=>r.scope+" "+new Date(r.at).toISOString()+": "+r.findings.map(f=>f.id+"="+f.severity+" ("+f.evidence+")").join("; ")+(r.findings.length?"":"ölçülen alanlarda uyarı yok")).join(" | "):"Güncel denetim kanıtı yok; sağlık iddiasında bulunma.")+
    "\nBu rapor işlem izni değildir. Eski veya ölçülmemiş kaynakları sağlıklı varsayma. Gerçek araç sonuçlarına dayan.";
}
