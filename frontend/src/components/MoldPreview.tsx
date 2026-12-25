"use client";

import { useEffect, useRef, useState } from "react";

export default function MoldPreview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const actions = useRef<{reset:()=>void; cut:(value:boolean)=>void} | null>(null);
  const [ready,setReady] = useState(false);
  const [section,setSection] = useState(false);
  useEffect(() => {
    const el = canvas.current!;
    let stopped = false;
    let dispose = () => {};
    async function start() {
      const [T,{GLTFLoader},{MeshoptDecoder},{OrbitControls}] = await Promise.all([
        import("three"),import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("three/examples/jsm/libs/meshopt_decoder.module.js"),
        import("three/examples/jsm/controls/OrbitControls.js"),
      ]);
      if(stopped) return;
      const {scene:model} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync("/demo-cad/mold-32.glb");
      if(stopped) return;
      const scene = new T.Scene();
      const renderer = new T.WebGLRenderer({canvas:el,alpha:true,antialias:true});
      renderer.setPixelRatio(Math.min(devicePixelRatio,2));
      const camera = new T.OrthographicCamera(-1,1,1,-1,0.1,4000);
      camera.up.set(0,0,1);
      camera.position.set(690,-840,610);
      camera.lookAt(0,0,0);
      const controls = new OrbitControls(camera,el);
      controls.enablePan=false;
      controls.minZoom=0.65;
      controls.maxZoom=4;
      const center = new T.Box3().setFromObject(model).getCenter(new T.Vector3());
      const group = new T.Group();
      model.position.sub(center);
      group.add(model);
      scene.add(group);
      const material = new T.MeshStandardMaterial({color:0x86acbf,roughness:.46,metalness:.19,flatShading:true,side:T.DoubleSide});
      model.traverse(obj=>{
        if(obj instanceof T.Mesh) {
          obj.material.dispose();
          obj.material=material;
        }
      });
      scene.add(new T.HemisphereLight(0xf4fbff,0x606673,1.15));
      for(const [x,y,z,intensity] of [[-2,-4,5,2.5],[3,3,1,1.3],[1,-1,-2,.3]]){
        const light = new T.DirectionalLight(0xffffff,intensity);
        light.position.set(x,y,z);
        scene.add(light);
      }
      const render=()=>renderer.render(scene,camera);
      const resize=()=>{
        const w=el.clientWidth,h=el.clientHeight;
        if(!w||!h)return;
        const k=Math.max(655/w,685/h)/2;
        Object.assign(camera,{left:-k*w,right:k*w,top:k*h,bottom:-k*h});
        camera.updateProjectionMatrix();
        renderer.setSize(w,h,false);
        render();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(el);
      controls.addEventListener("change",render);
      actions.current={
        cut:value=>{renderer.clippingPlanes=value?[new T.Plane(new T.Vector3(-1,0,0),0)]:[];render();},
        reset:()=>{controls.reset();renderer.clippingPlanes=[];render();},
      };
      dispose=()=>{
        observer.disconnect();
        controls.dispose();
        material.dispose();
        model.traverse(obj=>{if(obj instanceof T.Mesh)obj.geometry.dispose();});
        renderer.dispose();
        actions.current=null;
      };
      resize();
      setReady(true);
    }
    start().catch(()=>{dispose();if(!stopped)setReady(false);});
    return ()=>{stopped=true;dispose();};
  },[]);
  return <figure className="overflow-hidden rounded-3xl border border-slate-200 bg-slate-50">
    <div style={{position:"relative",aspectRatio:"1.28",background:"radial-gradient(ellipse at 50% 90%,#ccdce1 0%,#e7eff2 32%,#f6f9fb 85%)"}}>
      {!ready && <img alt="32 gözlü kalıp montajı" src="/demo-cad/mold-32.webp" style={{width:"100%",height:"100%",objectFit:"contain",position:"absolute"}}/>}
      <canvas ref={canvas} aria-label="32 gözlü kalıp. Döndürmek için sürükleyin, yakınlaştırmak için kaydırın." style={{width:"100%",height:"100%",position:"absolute",cursor:"grab",opacity:ready?1:0}}/>
    </div>
    <figcaption className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs font-semibold text-slate-700">
      <span>32 gözlü kalıp</span>
      {ready && <div className="flex gap-2">
        <button type="button" className="rounded-lg border px-3 py-2" aria-pressed={section} onClick={()=>{actions.current?.cut(!section);setSection(!section);}}>{section?"Tam görünüm":"Kesit"}</button>
        <button type="button" className="rounded-lg border px-3 py-2" onClick={()=>{actions.current?.reset();setSection(false);}}>Sıfırla</button>
      </div>}
    </figcaption>
  </figure>;
}
