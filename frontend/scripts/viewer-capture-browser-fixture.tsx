// Synthetic-only real Chromium fixture; no user session, network, or server data.
import * as React from "react";
import { createRoot } from "react-dom/client";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { ViewerCanvas } from "../src/components/viewer/ViewerCanvas";
import { useInspectionFullscreen } from "../src/components/viewer/useInspectionFullscreen";
import type { ViewerNodeRecord } from "../src/lib/contracts/ui";
import { PDFDocument } from "pdf-lib";

const group=new Group();
const mesh=new Mesh(new BoxGeometry(80,50,12),new MeshStandardMaterial({color:"#3b82f6"}));
mesh.name="fixture-part";
group.add(mesh);
const nodes:ViewerNodeRecord[]=[{id:"p1",occurrenceId:"p1",partId:"p1",kind:"part",label:"Sentetik plaka",partCount:1,gltfNodes:["fixture-part"],children:[]}];
const result={ok:false,cases:[] as string[],error:""};
const publish=()=>{(window as any).__cadCaptureResult=result;};
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
function check(condition:unknown,message:string){if(!condition)throw new Error(message);}
async function until<T>(fn:()=>T|undefined|null|false, label:string, ms=18000):Promise<T>{
  const end=Date.now()+ms;
  while(Date.now()<end){const value=fn();if(value)return value as T;await delay(50);}
  throw new Error("Timeout: "+label);
}
function button(label:string){
  return Array.from(document.querySelectorAll("button")).find(b=>b.textContent?.trim()===label);
}
async function click(label:string){
  const b=await until(()=>{const x=button(label);return x&&!x.disabled?x:null;},label);
  b.click();
}
const saves:{name:string;blob:Blob}[]=[];
const savedClick=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){
  if(this.download&&this.href.startsWith("blob:")){
    const name=this.download;
    void fetch(this.href).then(r=>r.blob()).then(blob=>saves.push({name,blob}));
    return;
  }
  savedClick.call(this);
};
async function save(suffix:string, previous:number){
  return until(()=>saves.slice(previous).find(s=>s.name.endsWith(suffix)),suffix+" download",25000);
}
function Fixture(){
  const {root,full,expanded,toggle}=useInspectionFullscreen();
  return <div ref={root} data-full={String(full)} data-expanded={String(expanded)} style={{height:full?"100vh":420,width:full?"100vw":760,display:"flex",flexDirection:"column",background:"white",position:expanded?"fixed":"relative",inset:expanded?0:undefined}}>
    <button onClick={()=>void toggle()}>{full?"Tam ekrandan çık":"Tam ekran"}</button>
    <div style={{height:380,position:"relative",flex:1,minHeight:0}}>
      <ViewerCanvas assembly={group} directGeometry viewer={{state:"ready",stateMessage:"",file:{kind:"3d",originalName:"fixture.step"},nodes,modelUrl:null,contentUrl:null}} selectedOccurrenceIds={["p1"]} hiddenOccurrenceIds={[]} isolatedOccurrenceId={null} onSelectOccurrence={()=>{}} fitMode="model" fitSequence={0}/>
    </div>
  </div>;
}
const root=createRoot(document.getElementById("root")!);
root.render(<Fixture/>);
async function run(){
  await until(()=>document.querySelector("canvas"),"WebGL canvas");
  // Browser activation from an automated DOM click may require fixed fallback;
  // the actual hook must still keep all viewer controls available.
  await click("Tam ekran");
  await until(()=>document.querySelector('[data-full="true"]'),"fullscreen or fallback");
  await click("Stüdyo görünümü");
  await until(()=>button("Stüdyo görünümü")?.getAttribute("aria-pressed")==="true","studio active");
  await click("Kesit");
  await until(()=>document.querySelector('[aria-label="Kesit ekseni"]'),"section settings");
  await click("Ölç");
  await until(()=>button("Ölçümü bitir"),"measurement");
  result.cases.push("actual viewer fullscreen/fallback with studio, section and measurement");
  await click("Fotoğraf / video");
  let count=saves.length;
  await click("Ekran fotoğrafı");
  const screenshot=await save("-ekran.png",count);
  const screen=await createImageBitmap(screenshot.blob);
  check(screen.width>10&&screen.height>10,"PNG dimensions missing");
  const screenSize={width:screen.width,height:screen.height};
  screen.close();
  result.cases.push("real WebGL screenshot PNG");
  count=saves.length;
  await click("Render PNG · 4K'ya kadar");
  const render=await save("-render.png",count);
  const high=await createImageBitmap(render.blob);
  check(Math.max(high.width,high.height)>=Math.max(screenSize.width,screenSize.height),"render did not increase resolution");
  check(Math.max(high.width,high.height)<=3840&&high.width*high.height<=8_400_000,"render size cap");
  high.close();
  result.cases.push("high-resolution render cap and PNG decoding");
  count=saves.length;
  await click("Video kaydı başlat");
  await until(()=>button("Kaydı durdur ve indir"),"recording active");
  await delay(1600);
  await click("Kaydı durdur ve indir");
  const video=await until(()=>saves.slice(count).find(x=>/\.(webm|mp4)$/.test(x.name)),"video",25000);
  check(video.blob.size>1000&&/^video\//.test(video.blob.type),"empty recording");
  const url=URL.createObjectURL(video.blob), player=document.createElement("video");
  try{
    player.src=url;
    await new Promise<void>((resolve,reject)=>{player.onloadedmetadata=()=>resolve();player.onerror=()=>reject(new Error("recording cannot decode"));});
    check(player.videoWidth>0&&player.videoHeight>0,"recorded video geometry");
  }finally{player.removeAttribute("src");player.load();URL.revokeObjectURL(url);}
  result.cases.push("real local MediaRecorder WebM/MP4 with decodable video");
  await click("Ölçülü pafta");
  const pdfButton=await until(()=>button("Üretici paftası PDF · A4"),"supplier PDF");
  check(pdfButton.disabled,"unconfirmed supplier sheet was enabled");
  const box=await until(()=>document.querySelector<HTMLInputElement>('input[type="checkbox"]'),"unit confirmation");
  box.click();
  count=saves.length;
  await click("Üretici paftası PDF · A4");
  const pdfSave=await save("-olcu-paftasi.pdf",count);
  const pdf=await PDFDocument.load(await pdfSave.blob.arrayBuffer());
  check(pdf.getPageCount()===1,"unexpected PDF page count");
  const size=pdf.getPage(0).getSize();
  check(Math.abs(size.width-841.89)<0.1&&Math.abs(size.height-595.28)<0.1,"not A4 landscape");
  result.cases.push("confirmed mm supplier A4 PDF");
  await click("Tam ekrandan çık");
  await until(()=>document.querySelector('[data-full="false"]'),"exit fullscreen");
  result.cases.push("fullscreen exit preserves viewer");
  result.ok=true;
}
void run().catch(e=>{result.error=e instanceof Error?e.message:String(e);}).finally(()=>{
  publish();
  HTMLAnchorElement.prototype.click=savedClick;
  root.unmount();
  mesh.geometry.dispose();mesh.material.dispose();
});
