// Browser-local, silent 3D viewport capture. No display/mic permission or upload.
import type { Camera, Scene, WebGLRenderer } from "three";
import { Vector2, Vector4 } from "three";

export type CaptureContext = {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  invalidate: () => void;
};
export type CaptureAnnotations = { title?: string; lines: string[] };
import { captureSize, fitRect, recordingMime, MAX_RECORD_SECONDS, type Size } from "./captureMath";
const MAX_RECORD_BYTES = 96 * 1024 * 1024;
const MAX_STILL_PIXELS = 8_400_000;
function surface(size: Size) {
  const canvas=document.createElement("canvas");
  canvas.width=size.width; canvas.height=size.height;
  const ctx=canvas.getContext("2d");
  if (!ctx) throw new Error("Görüntü yakalama desteklenmiyor.");
  return {canvas,ctx};
}
function paint(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, annotations: CaptureAnnotations|null) {
  const width=ctx.canvas.width,height=ctx.canvas.height;
  ctx.fillStyle="#edf1f6"; ctx.fillRect(0,0,width,height);
  if (!source.width || !source.height) throw new Error("3B görüntü henüz hazır değil.");
  const rect=fitRect(source,{width,height});
  ctx.drawImage(source,rect.x,rect.y,rect.width,rect.height);
  if (!annotations) return;
  const title=annotations.title?.slice(0,130) || "";
  const lines=annotations.lines.filter(Boolean).slice(0,5);
  if (!title && !lines.length) return;
  const font=Math.max(12,Math.min(32,Math.round(width/65)));
  const padding=Math.max(9,Math.round(font*0.65)), step=Math.round(font*1.45);
  const boxHeight=(Number(Boolean(title))+lines.length)*step+padding*2;
  const y=Math.max(0,height-boxHeight-padding), maxWidth=width-padding*2;
  ctx.fillStyle="rgba(15,23,42,0.88)";
  ctx.fillRect(padding,y,Math.max(0,maxWidth),boxHeight);
  ctx.fillStyle="#fff";
  ctx.textBaseline="top";
  let top=y+padding;
  if (title) {
    ctx.font="600 "+font+"px Arial,sans-serif";
    ctx.fillText(title,padding*2,top,Math.max(0,width-padding*4));
    top+=step;
  }
  ctx.font=font+"px Arial,sans-serif";
  for(const line of lines){
    ctx.fillText(line,padding*2,top,Math.max(0,width-padding*4));top+=step;
  }
}
function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("PNG oluşturulamadı.")),"image/png"));
}
// Use the existing WebGL camera and renderer. High-res rendering is synchronous;
// restore pixel ratio, logical size, viewport, scissor and target before returning.
export async function captureStill(context: CaptureContext, highQuality: boolean, annotations: CaptureAnnotations|null) {
  const {renderer,scene,camera}=context;
  const source=renderer.domElement;
  const oldSize=renderer.getSize(new Vector2()), oldRatio=renderer.getPixelRatio();
  const oldViewport=renderer.getViewport(new Vector4()), oldScissor=renderer.getScissor(new Vector4());
  const oldScissorTest=renderer.getScissorTest(), oldTarget=renderer.getRenderTarget();
  const hardware=Number(renderer.getContext().getParameter(renderer.getContext().MAX_RENDERBUFFER_SIZE)) || 2048;
  const target=captureSize(source.width,source.height, highQuality ? 3840 : Math.min(3840,Math.max(source.width,source.height)),MAX_STILL_PIXELS,hardware);
  const {canvas,ctx}=surface(target);
  try {
    renderer.setRenderTarget(null);
    if(highQuality){
      renderer.setPixelRatio(1);
      renderer.setSize(target.width,target.height,false);
      renderer.setViewport(0,0,target.width,target.height);
      renderer.setScissorTest(false);
    }
    renderer.render(scene,camera);
    paint(ctx,source,annotations);
  } finally {
    if(highQuality){
      // Restore logical size before old DPR to avoid a temporary oversized buffer.
      renderer.setSize(oldSize.x,oldSize.y,false);
      renderer.setPixelRatio(oldRatio);
    }
    renderer.setViewport(oldViewport);
    renderer.setScissor(oldScissor);
    renderer.setScissorTest(oldScissorTest);
    renderer.setRenderTarget(oldTarget);
    context.invalidate();
  }
  return {blob:await canvasBlob(canvas),...target};
}
export type RecordingHandle = { stop: () => void; dispose: () => void };
export function beginViewportRecording(
  context: CaptureContext,
  annotations: () => CaptureAnnotations,
  onTime: (seconds:number) => void,
  onDone: (blob:Blob, mime:string) => void,
  onError: (message:string) => void,
): RecordingHandle {
  if(typeof MediaRecorder==="undefined" || typeof HTMLCanvasElement==="undefined" || !HTMLCanvasElement.prototype.captureStream)
    throw new Error("Tarayıcınız yerel 3B video kaydını desteklemiyor.");
  const source=context.renderer.domElement;
  const target=captureSize(source.width,source.height,Math.min(1920,Math.max(source.width,source.height)),2_073_600,Infinity,true);
  const {canvas,ctx}=surface(target);
  let stream:MediaStream|null=null, recorder:MediaRecorder|null=null;
  let raf=0, timer=0, ended=false, disposed=false, bytes=0, lastFrame=0,lastSecond=-1;
  const chunks:Blob[]=[];
  const start=performance.now();
  function cleanup(){
    cancelAnimationFrame(raf); clearTimeout(timer);
    document.removeEventListener("visibilitychange",onVisibility);
    stream?.getTracks().forEach(track=>track.stop());
    context.invalidate();
  }
  function fail(message:string){
    if(ended || disposed)return;
    ended=true;
    try{if(recorder&&recorder.state!=="inactive")recorder.stop();}catch{}
    cleanup(); chunks.length=0; onError(message);
  }
  function stop(){
    if(ended || disposed || !recorder || recorder.state==="inactive")return;
    cancelAnimationFrame(raf); clearTimeout(timer);
    try{recorder.stop();}catch{fail("Video kaydı durdurulamadı.");}
  }
  function onVisibility(){if(document.hidden)stop();}
  function draw(){
    // Draw a fresh frame synchronously; the 2D capture stream never touches the desktop.
    const {renderer,scene,camera}=context;
    const previous=renderer.getRenderTarget();
    try{renderer.setRenderTarget(null);renderer.render(scene,camera);paint(ctx,source,annotations());}
    finally{renderer.setRenderTarget(previous);}
  }
  function next(now:number){
    if(ended || disposed || recorder?.state!=="recording")return;
    try{
      if(now-lastFrame>=1000/30){draw();lastFrame=now;}
      const elapsed=Math.min(MAX_RECORD_SECONDS,Math.floor((now-start)/1000));
      if(elapsed!==lastSecond){lastSecond=elapsed;onTime(elapsed);}
      raf=requestAnimationFrame(next);
    }catch(e){fail(e instanceof Error?e.message:"Video karesi alınamadı.");}
  }
  try{
    draw();
    stream=canvas.captureStream(30);
    const mime=recordingMime(m=>MediaRecorder.isTypeSupported(m));
    if(!mime)throw new Error("Tarayıcı desteklenen video biçimini sağlayamıyor.");
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4_000_000});
    recorder.ondataavailable=e=>{
      if(ended || disposed || !e.data.size)return;
      bytes+=e.data.size;
      if(bytes>MAX_RECORD_BYTES){fail("Video güvenli dosya boyutu sınırını aştı.");return;}
      chunks.push(e.data);
    };
    recorder.onerror=()=>fail("Tarayıcı video kaydını tamamlayamadı.");
    recorder.onstop=()=>{
      if(ended || disposed){cleanup();return;}
      ended=true;cleanup();
      const type=recorder?.mimeType || mime;
      const blob=new Blob(chunks,{type});chunks.length=0;
      if(blob.size)onDone(blob,type);
      else onError("Video dosyası oluşmadı.");
    };
    recorder.start(1000);
    document.addEventListener("visibilitychange",onVisibility);
    timer=window.setTimeout(stop,MAX_RECORD_SECONDS*1000);
    raf=requestAnimationFrame(next);
  }catch(e){disposed=true;cleanup();try{if(recorder&&recorder.state!=="inactive")recorder.stop();}catch{}throw e;}
  return {
    stop,
    dispose:()=>{
      if(disposed)return;
      disposed=true;chunks.length=0;cleanup();
      try{if(recorder&&recorder.state!=="inactive")recorder.stop();}catch{}
    },
  };
}
