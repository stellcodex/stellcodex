import { studioOwner } from "@/lib/server/studioOwner";
import { managementStatus,ownerCheck,scheduleManagement } from "@/server/stellManagement";
export const maxDuration=40;
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(req:Request){
  const owner=await studioOwner(req,AbortSignal.timeout(5000)).catch(()=>false);
  if(!owner)return json({error:"Ürün sahibi oturumu doğrulanamadı."},403);
  const text=await req.text();if(text.length>200)return json({error:"Geçersiz istek."},422);
  const data=await Promise.resolve().then(()=>JSON.parse(text)).catch(()=>null);
  if(!data||Object.keys(data).length!==1||!["status","check"].includes(data.action))return json({error:"Geçersiz işlem."},422);
  try{
    let scheduled: boolean|undefined;
    if(data.action==="check"){
      // Owner session is passed only to the existing backend, never persisted.
      await ownerCheck(String(owner),req.headers.get("cookie")??"");
      scheduled=await scheduleManagement().catch(()=>false);
    }
    return json({...await managementStatus(String(owner)),scheduled});
  }catch{return json({error:"Denetim kaydı doğrulanamadı. Kaynakların sağlıklı olduğu varsayılmadı."},503);}
}
