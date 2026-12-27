export type Size = { width: number; height: number };
export const MAX_RECORD_SECONDS = 120;

export function captureSize(width: number, height: number, longEdge: number, pixels: number, hardware = Infinity, even = false): Size {
  if (![width,height,longEdge,pixels].every(v=>Number.isFinite(v)&&v>0) || !(hardware>0)) throw new Error("Geçersiz görüntü boyutu.");
  const scale = Math.min(longEdge / Math.max(width,height), hardware / Math.max(width,height), Math.sqrt(pixels / width / height));
  const round = (v:number) => Math.max(even ? 2 : 1, even ? 2*Math.floor(v/2) : Math.floor(v));
  return { width:round(width*scale), height:round(height*scale) };
}
export function fitRect(source: Size, target: Size) {
  const factor = Math.min(target.width/source.width,target.height/source.height);
  const width=source.width*factor,height=source.height*factor;
  return { width, height, x:(target.width-width)/2, y:(target.height-height)/2 };
}
export function recordingMime(supported: (mime: string) => boolean) {
  return ["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm","video/mp4"].find(supported) ?? "";
}
export function recordingExtension(mime: string) { return mime.toLowerCase().startsWith("video/mp4") ? "mp4" : "webm"; }
export function safeCaptureName(name: string) {
  const safe = name.replace(/[^\p{L}\p{N}_.-]+/gu,"_").replace(/^\.+/,"").slice(0,90);
  return safe || "stel-cad";
}
