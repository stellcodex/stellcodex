import { createHash,createHmac,timingSafeEqual } from "node:crypto";
import { get,put,list,del } from "@vercel/blob";
import { send } from "@vercel/queue";
import { resolveApiBase } from "../lib/auth/session";
import { INTERVAL,slotOf,makeReport,ownerSignals,reportContext,type ManagementReport,type Signal } from "../lib/admin/managementCore";

const origin="https://stellcodex.com", root="stell-management/v1/";
const day=(slot:number)=>Math.floor(slot/96);
const ownerScope=(owner:string)=>"owner/"+createHash("sha256").update(owner).digest("hex")+"/";
const publicScope="public/";
const slotPath=(scope:string,slot:number)=>root+scope+day(slot)+"/"+slot+".json";
export const managementReady=()=>process.env.VERCEL_ENV==="production"&&!!process.env.CRON_SECRET;
function compare(expected:string,presented:string) {
  const a=Buffer.from(expected),b=Buffer.from(presented);return a.length===b.length&&timingSafeEqual(a,b);
}
export function authorizedManagementCron(req:Request){
  return managementReady()&&compare("Bearer "+process.env.CRON_SECRET,req.headers.get("authorization")??"");
}
function ticket(slot:number){
  return createHmac("sha256",process.env.CRON_SECRET!).update("stell-management:v1:"+slot).digest("hex");
}
export function authorizedManagementJob(slot:unknown,value:unknown):slot is number{
  return managementReady()&&typeof slot==="number"&&Number.isSafeInteger(slot)&&slot>=slotOf()-96&&slot<=slotOf()+1&&typeof value==="string"&&compare(ticket(slot),value);
}
export async function scheduleManagement(slot=slotOf()){
  if(!managementReady())return false;
  await send("stell-social",{id:"management",slot,ticket:ticket(slot)},{delaySeconds:Math.max(1,Math.ceil((slot*INTERVAL-Date.now())/1000)),retentionSeconds:86400,idempotencyKey:"stell-management-v1-"+slot});
  return true;
}
async function fromPath(path:string):Promise<ManagementReport|undefined>{
  try{
    const blob=await get(path,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(4000)});
    if(!blob?.stream)return;
    const value=JSON.parse(await new Response(blob.stream).text()) as ManagementReport;
    if(value.version===1&&Number.isSafeInteger(value.slot)&&Number.isFinite(value.at)&&Array.isArray(value.signals)&&Array.isArray(value.findings)&&Array.isArray(value.resolved))return value;
  }catch{return undefined;}
}
async function history(scope:string,limit=4,now=Date.now()){
  const current=day(slotOf(now));
  const buckets=await Promise.all([current,current-1].map(d=>list({prefix:root+scope+d+"/",limit:100,abortSignal:AbortSignal.timeout(4000)})));
  const paths=buckets.flatMap(b=>b.blobs.map(x=>x.pathname)).filter(x=>/\/\d+\.json$/.test(x)).sort((a,b)=>Number(b.match(/(\d+)\.json$/)![1])-Number(a.match(/(\d+)\.json$/)![1])).slice(0,limit);
  const rows=await Promise.all(paths.map(fromPath));
  return rows.filter((r):r is ManagementReport=>!!r);
}
async function save(scope:string,report:ManagementReport){
  const path=slotPath(scope,report.slot);
  try { await put(path,JSON.stringify(report),{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:"application/json"}); }
  catch(error){const existing=await fromPath(path);if(existing)return existing;throw error;}
  return report;
}
async function response(path:string,request:typeof fetch,base:string,cookie?:string,method="GET"){
  try{
    const r=await request(base+path,{method,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6500),headers:{Accept:"application/json",...(cookie?{cookie}:{})}});
    if(!r.ok)return {status:r.status};
    if(method==="HEAD")return {status:r.status};
    const length=Number(r.headers.get("content-length")??0);
    if(length>65536)return {status:r.status};
    const raw=await r.text();if(raw.length>65536)return {status:r.status};
    return {status:r.status,data:JSON.parse(raw) as unknown};
  }catch{return {status:0};}
}
export async function publicSignals(request:typeof fetch=fetch):Promise<Signal[]>{
  const [web,api]=await Promise.all([response("/",request,origin,undefined,"HEAD"),response("/api/v1/health",request,origin)]);
  const check=(id:string,label:string,status:number,valid:boolean):Signal=>({id,label,state:status>=500?"failed":valid?"ok":"unknown",value:status===0?"Bağlantı doğrulanamadı":valid?"HTTP "+status+" (erişim kontrolü)":status>=500?"HTTP "+status:"HTTP "+status+"; beklenen yanıt doğrulanamadı"});
  const validApi=api.status===200&&!!api.data&&typeof api.data==="object"&&"status" in api.data&&api.data.status==="ok";
  return [check("web","StellCodex web",web.status,web.status>=200&&web.status<300),check("api","Backend API canlılık",api.status,validApi)];
}
export async function runManagement(slot:number){
  const current=slotOf();
  // Old deliveries never overwrite or fabricate observations for past slots.
  if(slot!==current){await scheduleManagement(current+1);return;}
  try{
    const existing=await fromPath(slotPath(publicScope,current));
    if(!existing){
      const previous=(await history(publicScope,1))[0];
      const signals=await publicSignals();
      const report=makeReport("public",signals,previous);
      await save(publicScope,report);
    }
  }finally{
    // Maintain the chain independently from the daily cron and its social jobs.
    await scheduleManagement(slotOf()+1);
  }
}
export async function ownerCheck(owner:string,cookie:string,request:typeof fetch=fetch){
  const scope=ownerScope(owner),current=slotOf();
  const existing=await fromPath(slotPath(scope,current));if(existing)return existing;
  const base=resolveApiBase(origin);
  const safeCookie=cookie.split(";").filter(c=>!c.trim().startsWith("__Secure-stell-device=")).join(";");
  const results=await Promise.all(["/admin/health","/admin/resources","/admin/queues","/stell-ai/capabilities"].map(path=>response(path,request,base,safeCookie)));
  const signals=ownerSignals(...results.map(x=>x.data) as [unknown,unknown,unknown,unknown]);
  const previous=(await history(scope,1))[0];
  return save(scope,makeReport("owner",signals,previous));
}
export async function managementStatus(owner:string){
  const [publicReports,ownerReports]=await Promise.all([history(publicScope),history(ownerScope(owner))]);
  return {configured:managementReady(),intervalMinutes:15,publicReports,ownerReports,now:Date.now()};
}
export async function managementContext(owner:string){
  const status=await managementStatus(owner);
  return reportContext([status.publicReports[0],status.ownerReports[0]].filter((r):r is ManagementReport=>!!r)).slice(0,1400);
}
// Only this new namespace is touched. Daily pruning never touches connection vaults.
export async function prunePublicManagement(){
  const before=day(slotOf())-8;
  const page=await list({prefix:root+publicScope+before+"/",limit:100});
  const paths=page.blobs.map(b=>b.pathname).filter(p=>p.startsWith(root+publicScope+before+"/")&&/\/\d+\.json$/.test(p));
  if(paths.length)await del(paths);
}
