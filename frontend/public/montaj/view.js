const $=s=>document.querySelector(s), canvas=$('canvas'),ctx=canvas.getContext('2d'),layers=$('#layers');
let heights, model, angle=.65, tilt=.61, zoom=1, dragging, pending, current;
function refresh(){
 if(pending)return;
 pending=requestAnimationFrame(()=>{pending=0;draw()});
}
function draw(){
 if(!model)return;
 const W=canvas.clientWidth,H=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
 canvas.width=W*dpr;canvas.height=H*dpr;
 ctx.setTransform(dpr,0,0,dpr,W*dpr/2,H*dpr/2);
 const [X,Y,Z]=model.dims, s=Math.sin(angle),c=Math.cos(angle),u=Math.cos(tilt),v=Math.sin(tilt);
 const k=.9*zoom*Math.min(W/(Math.abs(c)*X+Math.abs(s)*Y),H/((Math.abs(s)*X+Math.abs(c)*Y)*v+u*Z));
 const limit=heights[Number(layers.value)-1];
 const parts=model.parts.filter(p=>p[2]<=limit);
 const depth=([x,y,z,w,h,d])=>u*((x+w/2)*s+(y+h/2)*c)+v*(z+d/2);
 parts.sort((a,b)=>depth(a)-depth(b));
 const face=(p,a,b,color)=>{
  ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(p[0]+a[0],p[1]+a[1]);
  ctx.lineTo(p[0]+a[0]+b[0],p[1]+a[1]+b[1]);ctx.lineTo(p[0]+b[0],p[1]+b[1]);ctx.closePath();ctx.fill();
 };
 for(const [x,y,z,w,h,d] of parts){
  const i=x-X/2+(s>0?w:0),j=y-Y/2+(c>0?h:0);
  const p=[k*(i*c-j*s),k*((i*s+j*c)*v-(z+d-Z/2)*u)];
  const dx=(s>0?-w:w)*k,dy=(c>0?-h:h)*k;
  const a=[dx*c,dx*s*v],b=[-dy*s,dy*c*v],down=[0,d*k*u];
  if(u>.001){face(p,a,down,'#297e94');face(p,b,down,'#18526d')}
  face(p,a,b,['#86bee6','#74d6dc','#81e3c6','#f4ca83','#ff9d71'][d/5-1]);
 }
 $('#count').textContent=layers.value+' / '+layers.max;
 $('#status').textContent=parts.length.toLocaleString('tr-TR')+' parça görünür · Tam ölçü '+model.dims.join(' × ')+' mm';
}
function reset(top=false){angle=top?0:.65;tilt=top?Math.PI/2:.61;zoom=1;refresh()}
async function load(n){
 current=n;model=null;ctx.clearRect(-canvas.width,-canvas.height,canvas.width*2,canvas.height*2);
 $('#status').textContent='Montaj açılıyor…';
 document.querySelectorAll('[data-n]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.n===n)));
 try{
  const response=await fetch(n+'.json');if(!response.ok)throw Error();
  const m=await response.json();if(current!==n)return;
  if(m.parts.length!==Number(n))throw Error();
  const levels=[...new Set(m.parts.map(p=>p[2]))];
  if(!levels.length || !levels.every(Number.isFinite))throw Error();
  heights=levels.sort((a,b)=>a-b);
  model=m;layers.max=heights.length;layers.value=layers.max;reset();
 }catch{if(current===n)$('#status').textContent='Örnek montaj açılamadı. Sayfayı yenileyin.'}
}
document.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>load(b.dataset.n));
$('#reset').onclick=()=>reset();$('#top').onclick=()=>reset(true);layers.oninput=refresh;
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);dragging=[e.clientX,e.clientY]};
canvas.onpointermove=e=>{if(!dragging)return;angle+=(e.clientX-dragging[0])*.009;tilt=Math.max(.08,Math.min(Math.PI/2,tilt+(e.clientY-dragging[1])*.008));dragging=[e.clientX,e.clientY];refresh()};
canvas.onlostpointercapture=()=>dragging=null;
canvas.onwheel=e=>{e.preventDefault();zoom=Math.min(6,Math.max(.5,zoom*Math.exp(-e.deltaY*.001)));refresh()};
window.addEventListener('resize',refresh);load('10000');
