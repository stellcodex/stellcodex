"use client";

import * as React from "react";
import { Quaternion, Vector3 } from "three";
import type { Direction } from "./CadMenu";

export type CadIconName = "fit" | "view" | "style" | "measure" | "more" | "expand" | "collapse" | "parts" | "info" | "close" | "camera" | "render" | "explode" | "reset" | "check" | "isolate" | "hide" | "share" | "versions";
const paths: Record<CadIconName, React.ReactNode> = {
  fit: <><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/><rect x="8" y="8" width="8" height="8" rx="1"/></>,
  view: <><path d="m12 3 9 5v9l-9 5-9-5V8l9-5Z"/><path d="m3 8 9 5 9-5m-9 5v9m-4.5-11.5 9-5"/></>,
  style: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/></>,
  measure: <><path d="m3 17 14-14 4 4L7 21l-4-4Z"/><path d="m7 13 3 3m1-7 3 3m1-7 3 3"/></>,
  more: <><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></>,
  expand: <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>,
  collapse: <path d="M3 9h6V3m12 6h-6V3M3 15h6v6m12-6h-6v6"/>,
  parts: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/></>,
  close: <path d="m5 5 14 14M19 5 5 19"/>,
  render: <><path d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8M8.4 15.6l-2.8 2.8"/><circle cx="12" cy="12" r="3.5"/></>,
  explode: <><path d="m12 3 4 2-4 2-4-2 4-2ZM4 10l4 2-4 2-4-2 4-2Zm16 0 4 2-4 2-4-2 4-2ZM12 17l4 2-4 2-4-2 4-2Z"/><path d="m8 8 2 2m6-2-2 2m-6 6 2-2m6 2-2-2"/></>,
  reset: <><path d="M4 11a8 8 0 1 1 2 6M4 5v6h6"/></>,
  check: <path d="m5 12 4 4 10-10"/>,
  isolate: <><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2"/><rect x="8" y="8" width="8" height="8" rx="1"/></>,
  hide: <><path d="M3 3l18 18M10.5 10.5a2.1 2.1 0 0 0 3 3M2 12s3.7-6 10-6c1 0 2 .2 3 .5m7 5.5s-3.7 6-10 6c-1.5 0-3-.4-4.3-1"/></>,
  share: <><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="m7.3 10.8 9.4-4.6m-9.4 7 9.4 4.6"/></>,
  versions: <><rect x="6" y="3" width="13" height="16" rx="2"/><path d="M3 7v14h13m-6-12h5m-5 4h5"/></>,
  camera: <><path d="M4 7h4l2-3h4l2 3h4v13H4z"/><circle cx="12" cy="13" r="4"/></>,
};
export function CadIcon({name,className="h-5 w-5"}:{name:CadIconName;className?:string}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const faces: {label:string; normal:Direction; corners:Direction[]; fill:string}[] = [
  {label:"ÖN",normal:[0,0,1],corners:[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],fill:"#52667a"},
  {label:"ARKA",normal:[0,0,-1],corners:[[-1,-1,-1],[-1,1,-1],[1,1,-1],[1,-1,-1]],fill:"#52667a"},
  {label:"SAĞ",normal:[1,0,0],corners:[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]],fill:"#3d5063"},
  {label:"SOL",normal:[-1,0,0],corners:[[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1]],fill:"#3d5063"},
  {label:"ÜST",normal:[0,1,0],corners:[[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]],fill:"#6d8195"},
  {label:"ALT",normal:[0,-1,0],corners:[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]],fill:"#6d8195"},
];

export type CadOrientationHandle = {update: (q:Quaternion)=>void};
/** A lightweight DOM orientation cube, driven by the real camera quaternion.
 *  Outside the WebGL canvas, cube selection never raycasts through the model. */
export const CadOrientation = React.forwardRef<CadOrientationHandle,{onView:(direction:Direction)=>void}>(
  function CadOrientation({onView},ref){
    const [orientation,setOrientation]=React.useState(()=>new Quaternion());
    const previous=React.useRef(new Quaternion(0,0,0,0));
    React.useImperativeHandle(ref,()=>({update(q){
      if(Math.abs(previous.current.dot(q))>0.99998)return;
      previous.current.copy(q);
      setOrientation(q.clone());
    }}),[]);
    const inverse=orientation.clone().invert();
    const project=(p:Direction)=>{
      const v=new Vector3(...p).applyQuaternion(inverse);
      return {x:49+v.x*21,y:47-v.y*21,z:v.z};
    };
    const visible=faces.map(f=>({...f,depth:new Vector3(...f.normal).applyQuaternion(inverse).z,points:f.corners.map(project),center:project(f.normal)})).filter(f=>f.depth>0.035).sort((a,b)=>a.depth-b.depth);
    const axes=([{label:"X",direction:[1,0,0],color:"#f27d7d"},{label:"Y",direction:[0,1,0],color:"#74d598"},{label:"Z",direction:[0,0,1],color:"#74b6ff"}] as {label:string;direction:Direction;color:string}[]).map(a=>({...a,...project(a.direction)}));
    return <div className="pointer-events-none absolute right-2 top-2 z-[5] flex w-[68px] flex-col items-center rounded-lg bg-[#102031]/55 p-0.5 text-slate-100 sm:w-[84px]" aria-label="Kamera yönü">
      <svg viewBox="0 0 98 94" className="block w-full" aria-label="Etkileşimli yön küpü">
        {visible.map(f=><g key={f.label} role="button" tabIndex={0} aria-label={f.label+" görünüş"} className="pointer-events-auto cursor-pointer outline-none focus-visible:opacity-70" onClick={()=>onView(f.normal)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();onView(f.normal);}}}>
          <polygon points={f.points.map(p=>p.x+","+p.y).join(" ")} fill={f.fill} stroke="#c5d6e7" strokeWidth="0.9"/>
          {f.depth>0.28&&<text x={f.center.x} y={f.center.y+3} textAnchor="middle" fill="white" fontSize={f.depth>0.6?9:7} fontWeight="600" pointerEvents="none">{f.label}</text>}
        </g>)}
        {axes.map(a=><g key={a.label}><line x1="13" y1="80" x2={13+(a.x-49)*0.48} y2={80+(a.y-47)*0.48} stroke={a.color} strokeWidth="1.4"/><text x={13+(a.x-49)*0.65} y={80+(a.y-47)*0.65+2} fontSize="7" fill={a.color} textAnchor="middle">{a.label}</text></g>)}
      </svg>
      <button type="button" title="İzometrik" aria-label="İzometrik görünüş" className="pointer-events-auto flex h-7 w-full items-center justify-center rounded-md bg-[#24384b]/75 text-slate-100 hover:bg-[#36536b]" onClick={()=>onView([1,1,1])}><CadIcon name="view" className="h-4 w-4"/></button>
    </div>;
  }
);
