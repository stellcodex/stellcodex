import type { Store } from "./connectionVault";
import { appFor } from "./connectionVault";
import { entries, eligible } from "./usageRouting";
import { readInbox, type Feed } from "./socialInbox";
import { inspectAccount } from "./infrastructure";
import { checkIdentity, renewAccess, type Network } from "./socialAccounts";
import type { Vendor } from "../lib/admin/infrastructure";
import { safeAgentPath, validateAction, type AgentAction, type AgentCapabilities } from "../lib/admin/agentProtocol";
export class AgentToolError extends Error {}
const repo = "https://api.github.com/repos/stellcodex/stellcodex";
const drive = "https://www.googleapis.com/drive/v3/files";
const pathURL = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const sha = (x: unknown): x is string => typeof x === "string" && /^[a-f0-9]{40}$/.test(x);
const label = (x: unknown, limit = 200) => typeof x === "string" ? x.slice(0,limit) : "";
// Reject known vault credentials in both planner inputs and tool receipts. The
// encrypted store itself is never returned, and credential matches are not logged.
export function assertNoVaultSecrets(store:Store,value:unknown) {
  const secrets:unknown[]=[];
  for(const p of store.profiles){
    secrets.push(...Object.values(p.keys??{}),p.meta?.token,p.app?.secret);
    for(const a of Object.values(p.social??{}))secrets.push(a.token,a.refresh);
  }
  for(const c of Object.values(store.integrations??{}))secrets.push(c.token,c.accessId,c.session);
  for(const app of Object.values(store.apps??{}))secrets.push(app.secret);
  const encoded=JSON.stringify(value)??"";
  if(secrets.some(s=>typeof s==="string"&&s.length>=8&&encoded.includes(JSON.stringify(s).slice(1,-1))))
    throw new AgentToolError("İşlemde kasa kimlik bilgisi tespit edildi. Veri aktarılmadı.");
}
export function capabilities(store: Store): AgentCapabilities {
  const now = Date.now();
  return {
    models: entries(store,now).map(e => ({service:e.service, model:e.policy.model, eligible:eligible(e,now), automatic:e.policy.enabled})).slice(0,75),
    infrastructure:Object.keys(store.integrations ?? {}),
    accounts:store.profiles.filter(p => p.meta || Object.keys(p.social ?? {}).length).map(p => ({profile:p.id,networks:[...Object.keys(p.social ?? {}),...(p.meta?["facebook","instagram"]:[])],pages:p.meta?.pages.slice(0,20).map(page=>({id:page.id,instagram:!!page.instagramId}))})),
    githubWrite:!!store.integrations?.github,
  };
}
export async function executeAgentTool(store: Store, input: unknown, write: () => Promise<unknown>, request = fetch) {
  const a = validateAction(input);
  if (!a) throw new AgentToolError("Geçersiz ajan aracı.");
  const token = store.integrations?.github?.token;
  async function github(path: string, method = "GET", body?: object, allowMissing = false) {
    if (method !== "GET" && !token) throw new AgentToolError("Kasada GitHub bağlantısı yok. Yazma yetkisi gereklidir.");
    const response = await request(repo + path, {
      method, cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000),
      headers: { Accept:"application/vnd.github+json", "X-GitHub-Api-Version":"2022-11-28", ...(token ? { Authorization:"Bearer " + token } : {}), ...(body ? { "Content-Type":"application/json" } : {}) },
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new AgentToolError("GitHub HTTP " + response.status + ". Depo erişimini, yetkiyi ve kotayı kontrol edin; yazma isteğini körlemesine tekrarlamayın.");
    return response.json();
  }
  async function head(ref: string) {
    const data = await github("/git/ref/heads/" + pathURL(ref));
    if (!sha(data?.object?.sha)) throw new AgentToolError("GitHub dal SHA doğrulanamadı.");
    return data.object.sha as string;
  }
  async function checkHead(ref: string, expected: string) {
    const actual = await head(ref);
    if (actual !== expected) throw new AgentToolError("Dal değişti. Yeniden okuyup onay alın.");
  }
  async function driveRequest(profile: string, path: string) {
    const p = store.profiles.find(p => p.id === profile);
    const account = p?.social?.drive;
    if (!account) throw new AgentToolError("Seçili Drive hesabı bağlı değil.");
    await renewAccess("drive",account,appFor(store,"drive"),async()=>{await write();},request);
    const response = await request(drive + path, {headers:{Authorization:"Bearer "+account.token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new AgentToolError("Drive HTTP " + response.status + ". OAuth erişim kapsamını kontrol edin.");
    return response;
  }
  switch (a.tool) {
    case "capabilities": return capabilities(store);
    case "github_repo": {
      const data = await github("");
      const main = await head("main");
      return { repository:"stellcodex/stellcodex", main, defaultBranch:label(data.default_branch), visibility:label(data.visibility), writeCredentialRegistered:!!token, pushPermissionReported:data.permissions?.push === true, url:"https://github.com/stellcodex/stellcodex" };
    }
    case "github_list": {
      const data = await github("/contents/" + pathURL(a.path) + "?ref=" + encodeURIComponent(a.ref));
      if (!Array.isArray(data)) throw new AgentToolError("Dizin değil.");
      const visible = data.filter(x=>safeAgentPath(x.path) && ["file","dir"].includes(x.type));
      return { ref:a.ref, path:a.path, count:visible.length, truncated:visible.length>80, entries:visible.slice(0,80).map(x=>({path:label(x.path,240),type:x.type,sha:sha(x.sha)?x.sha:undefined,size:typeof x.size==="number"?x.size:undefined})) };
    }
    case "github_read": {
      const data = await github("/contents/" + pathURL(a.path) + "?ref=" + encodeURIComponent(a.ref));
      if (data.type !== "file" || !sha(data.sha) || data.encoding !== "base64" || typeof data.content !== "string" || data.size > 12000) throw new AgentToolError("Yalnızca 12 KB altındaki metin dosyaları doğrudan okunur; büyük dosya için Studio kullanın.");
      const content = new TextDecoder("utf-8",{fatal:true}).decode(Buffer.from(data.content,"base64"));
      if (content.includes("\0") || content.length>12000) throw new AgentToolError("Metin dosyası sınırı aşıldı.");
      return { path:a.path,ref:a.ref,blob:data.sha,content };
    }
    case "github_branch": {
      await checkHead("main",a.base);
      const ref = "agent/" + a.name;
      const data = await github("/git/refs","POST",{ref:"refs/heads/"+ref,sha:a.base});
      if (data.ref !== "refs/heads/"+ref || data.object?.sha !== a.base) throw new AgentToolError("Dal oluşturma sonucu doğrulanamadı. GitHub üzerinden kontrol edin.");
      return { branch:ref,head:a.base,url:"https://github.com/stellcodex/stellcodex/tree/"+ref };
    }
    case "github_commit": {
      await checkHead(a.branch,a.head);
      // Validate the exact original tree entry to avoid replacing symlinks or submodules.
      const base = await github("/git/commits/"+a.head);
      if (!sha(base?.tree?.sha)) throw new AgentToolError("Temel ağaç doğrulanamadı.");
      const tree = await github("/git/trees/"+base.tree.sha+"?recursive=1");
      if (tree.truncated || !Array.isArray(tree.tree)) throw new AgentToolError("GitHub ağaç listesi eksik; değişiklik uygulanmadı.");
      const original = tree.tree.find((x:{path:string})=>x.path===a.path);
      if (original ? original.sha!==a.blob || original.type!=="blob" || !["100644","100755"].includes(original.mode) : a.blob !== "") throw new AgentToolError("Dosya SHA veya türü değişti. Yeniden okuyun.");
      const next = await github("/git/trees","POST",{base_tree:base.tree.sha,tree:[{path:a.path,mode:original?.mode??"100644",type:"blob",content:a.content}]});
      if (!sha(next?.sha)) throw new AgentToolError("Yeni ağaç doğrulanamadı.");
      const commit = await github("/git/commits","POST",{message:a.message,tree:next.sha,parents:[a.head]});
      if (!sha(commit?.sha)) throw new AgentToolError("Commit sonucu doğrulanamadı.");
      // Non-force fast-forward only: concurrent updates cannot overwrite a branch.
      await checkHead(a.branch,a.head);
      const ref = await github("/git/refs/heads/"+pathURL(a.branch),"PATCH",{sha:commit.sha,force:false});
      if (ref.object?.sha !== commit.sha) throw new AgentToolError("Dal güncellemesi doğrulanamadı; GitHub'da kontrol edin.");
      return { branch:a.branch,head:commit.sha,path:a.path,url:"https://github.com/stellcodex/stellcodex/commit/"+commit.sha };
    }
    case "github_pr": {
      await checkHead(a.branch,a.head);
      const result = await github("/pulls","POST",{head:a.branch,base:"main",title:a.title,draft:true});
      if (!Number.isSafeInteger(result.number) || !result.draft || result.head?.sha!==a.head) throw new AgentToolError("PR sonucu doğrulanamadı; GitHub'da kontrol edin.");
      return { number:result.number,draft:true,url:"https://github.com/stellcodex/stellcodex/pull/"+result.number };
    }
    case "drive_list": {
      const escape = (s:string)=>s.replace(/\\/g,"\\\\").replace(/'/g,"\\'");
      const q = "trashed = false" + (a.query.trim() ? " and name contains '"+escape(a.query.trim())+"'" : "");
      const params = new URLSearchParams({q,pageSize:"30",fields:"nextPageToken,files(id,name,mimeType,size,modifiedTime)",orderBy:"modifiedTime desc"});
      const data = await (await driveRequest(a.profile,"?"+params)).json();
      return { profile:a.profile, scope:"Yalnızca mevcut OAuth yetkisiyle görülebilen dosyalar (drive.file olabilir).", more:!!data.nextPageToken, files:Array.isArray(data.files)?data.files.slice(0,30).map((f:Record<string,unknown>)=>({id:label(f.id,150),name:label(f.name),mimeType:label(f.mimeType),size:label(f.size),modifiedTime:label(f.modifiedTime)})):[] };
    }
    case "drive_read": {
      const meta = await (await driveRequest(a.profile,"/"+a.id+"?fields=id,name,mimeType,size,trashed")).json();
      if (meta.trashed) throw new AgentToolError("Çöp kutusundaki dosya okunmaz.");
      const doc = meta.mimeType==="application/vnd.google-apps.document";
      if (!doc && (!(typeof meta.mimeType==="string" && (meta.mimeType.startsWith("text/") || meta.mimeType==="application/json")) || !Number.isFinite(Number(meta.size)) || Number(meta.size)>12000)) throw new AgentToolError("Yalnızca küçük metin dosyaları ve Google Dokümanlar desteklenir.");
      const r = await driveRequest(a.profile,"/"+a.id+(doc?"/export?mimeType=text%2Fplain":"?alt=media"));
      const reader = r.body?.getReader();
      if (!reader) throw new AgentToolError("Dosya akışı alınamadı.");
      let size=0; const chunks:Uint8Array[]=[];
      try {
        while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12000)throw new AgentToolError("Dosya 12 KB sınırını aştı.");chunks.push(value);}
      } finally { await reader.cancel().catch(()=>{}); }
      const content=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
      if(content.includes("\0")) throw new AgentToolError("Metin olmayan dosya.");
      return { id:a.id,name:label(meta.name),content };
    }
    case "infra_check": {
      const vendor=a.vendor as Vendor;
      const c=store.integrations?.[vendor];
      if(!c)throw new AgentToolError("Bu altyapı bağlantısı kasada kayıtlı değil.");
      return {vendor,...await inspectAccount(vendor,c,request),scope:"Hesap/kimlik doğrulaması; kaynak yönetimi yapmaz."};
    }
    case "social_inbox": {
      const p=store.profiles.find(p=>p.id===a.profile);
      if(!p)throw new AgentToolError("Sosyal profil bulunamadı.");
      const rows=await readInbox(store,p,a.feed as Feed,a.page||undefined,async()=>{await write();},request);
      return {feed:a.feed,profile:a.profile,rows:rows.slice(0,20),scope:"Mevcut izin ve okuma kotasıyla sınırlı; yayın veya yanıt gönderilmedi."};
    }
    case "social_check": {
      const network=a.network as Network;
      const p=store.profiles.find(p=>p.id===a.profile);
      const account=p?.social?.[network];
      if(!account)throw new AgentToolError("Sosyal hesap kayıtlı değil.");
      const identity=await checkIdentity(network,account,appFor(store,network),async()=>{await write();},request);
      return {network,profile:a.profile,label:label(identity),scope:"Bağlantı kimliği kontrolü."};
    }
    default: throw new AgentToolError("Bu araç yerel çalışma alanında çalıştırılır.");
  }
}
