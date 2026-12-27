/** Measurements from tessellated geometry; never claim analytic CAD precision. */
export type Vec3 = [number, number, number];
export type Vec2 = [number, number];
export type MeasureMode = "distance" | "edge" | "diameter" | "centers" | "angle";
export type Circle = { center: Vec3; radius: number; ring: Vec3[] };
export type Pick = { kind: "vertex" | "edge" | "surface" | "circle"; point: Vec3; edge?: [Vec3, Vec3]; circle?: Circle };
type Edge = { a: number; b: number };
export type Topology = { points: Vec3[]; ids: Int32Array; edges: Edge[]; adjacent: number[][] };
const add = (a: Vec3, b: Vec3): Vec3 => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0]*s,a[1]*s,a[2]*s];
const dot = (a: Vec3,b: Vec3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a: Vec3,b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm = (a: Vec3) => Math.hypot(...a);
const unit = (a: Vec3): Vec3 => scale(a, 1/(norm(a)||1));
export const distance = (a: Vec3,b: Vec3) => norm(sub(a,b));
export function edgeAngle(a: [Vec3,Vec3], b: [Vec3,Vec3]) {
  const u=sub(a[1],a[0]), v=sub(b[1],b[0]);
  if (!norm(u)||!norm(v)) return null;
  return Math.acos(Math.min(1,Math.abs(dot(unit(u),unit(v)))))*180/Math.PI;
}
export function buildFeatureTopology(positions: ArrayLike<number>, indices: ArrayLike<number>|null): Topology|null {
  const count=positions.length/3, triangles=(indices?.length??count)/3;
  if (!Number.isInteger(count)||!Number.isInteger(triangles)||count>300000||triangles>200000||count<3) return null;
  let lo: Vec3=[Infinity,Infinity,Infinity], hi: Vec3=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<count;i++) for(let j=0;j<3;j++) {
    const p=positions[i*3+j]; if(!Number.isFinite(p)) return null;
    lo[j]=Math.min(lo[j],p); hi[j]=Math.max(hi[j],p);
  }
  const tolerance=Math.max(distance(lo,hi)*1e-7,1e-12);
  const points: Vec3[]=[], ids=new Int32Array(count), map=new Map<string,number>();
  for(let i=0;i<count;i++){
    const p: Vec3=[positions[3*i],positions[3*i+1],positions[3*i+2]];
    const key=p.map((v,j)=>Math.round((v-lo[j])/tolerance)).join(",");
    let id=map.get(key);
    if(id===undefined){id=points.length;map.set(key,id);points.push(p);}
    ids[i]=id;
  }
  const candidates=new Map<string,Edge & {normal:Vec3; count:number; sharp:boolean}>();
  for(let i=0;i<triangles;i++){
    const raw=[0,1,2].map(j=>indices?indices[3*i+j]:3*i+j);
    if(raw.some(v=>!Number.isInteger(v)||v<0||v>=count)) return null;
    const [a,b,c]=raw.map(v=>ids[v]);
    const n=cross(sub(points[b],points[a]),sub(points[c],points[a]));
    if(norm(n)<=tolerance*tolerance)continue;
    const normal=unit(n);
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      const key=Math.min(u,v)+":"+Math.max(u,v);
      const old=candidates.get(key);
      if(old){old.count++; if(Math.abs(dot(old.normal,normal))<Math.cos(Math.PI/9))old.sharp=true;}
      else candidates.set(key,{a:u,b:v,normal,count:1,sharp:false});
    }
  }
  const edges: Edge[]=[],adjacent=points.map(()=>[] as number[]);
  for(const e of candidates.values()) if(e.count!==2||e.sharp){
    const i=edges.length;edges.push({a:e.a,b:e.b});adjacent[e.a].push(i);adjacent[e.b].push(i);
  }
  return {points,ids,edges,adjacent};
}
export function featureCandidates(t: Topology, triangle: number[]) {
  return [...new Set(triangle.flatMap(i=>t.adjacent[t.ids[i]]??[]))];
}
export function closedLoop(t: Topology, edgeId: number): Vec3[]|null {
  const e=t.edges[edgeId]; if(!e)return null;
  const start=e.a, ring=[t.points[start]], seen=new Set([start]);
  let at=e.b, prev=edgeId;
  for(let i=0;i<2048;i++){
    if(at===start)return ring.length>=8?ring:null;
    if(seen.has(at)||t.adjacent[at].length!==2)return null;
    seen.add(at);ring.push(t.points[at]);
    const next=t.adjacent[at].find(id=>id!==prev);
    if(next===undefined)return null;
    const segment=t.edges[next];prev=next;at=segment.a===at?segment.b:segment.a;
  }
  return null;
}
export function fitCircle(ring: Vec3[]): Circle|null {
  if(ring.length<8)return null;
  const centroid=scale(ring.reduce(add,[0,0,0]),1/ring.length);
  const shifted=ring.map(p=>sub(p,centroid));
  const normal=unit(shifted.reduce((sum,p,i)=>add(sum,cross(p,shifted[(i+1)%ring.length])),[0,0,0]));
  if(!norm(normal))return null;
  const e1=unit(sub(shifted[0],scale(normal,dot(shifted[0],normal)))),e2=cross(normal,e1);
  let xx=0,yy=0,xy=0,xr=0,yr=0;
  const coordinates=shifted.map(p=>[dot(p,e1),dot(p,e2)]);
  for(const [x,y] of coordinates){const r=x*x+y*y;xx+=x*x;yy+=y*y;xy+=x*y;xr+=x*r;yr+=y*r;}
  const det=xx*yy-xy*xy;if(det<=0||det<xx*yy*1e-8)return null;
  const cx=(xr*yy-yr*xy)/(2*det),cy=(yr*xx-xr*xy)/(2*det);
  const center=add(centroid,add(scale(e1,cx),scale(e2,cy)));
  const radii=ring.map(p=>distance(p,center)),radius=radii.reduce((a,b)=>a+b,0)/radii.length;
  if(!Number.isFinite(radius)||radius<=0||radii.some(r=>Math.abs(r-radius)>radius*0.007)||shifted.some(p=>Math.abs(dot(p,normal))>radius*0.004))return null;
  const angles=coordinates.map(([x,y])=>Math.atan2(y-cy,x-cx)).sort((a,b)=>a-b);
  if(angles.some((a,i)=>(i===angles.length-1?angles[0]+2*Math.PI:angles[i+1])-a>Math.PI/2))return null;
  return {center,radius,ring};
}
export function screenSegment(pointer: Vec2,a:Vec2,b:Vec2){
  const dx=b[0]-a[0],dy=b[1]-a[1],s=dx*dx+dy*dy;
  const t=s?Math.max(0,Math.min(1,((pointer[0]-a[0])*dx+(pointer[1]-a[1])*dy)/s)):0;
  return {t,distance:Math.hypot(pointer[0]-a[0]-dx*t,pointer[1]-a[1]-dy*t)};
}
/** Extend across collinear tessellation subdivisions, not across corners or branches. */
function straightEdge(t:Topology,id:number,world:(p:Vec3)=>Vec3):[Vec3,Vec3]{
  const edge=t.edges[id],a=world(t.points[edge.a]),b=world(t.points[edge.b]);
  const axis=unit(sub(b,a));
  const extend=(start:number,previous:number,direction:Vec3):Vec3=>{
    let current=start,prev=previous;
    const seen=new Set([start]);
    for(let n=0;n<2048;n++){
      const next=t.adjacent[current].filter(e=>e!==prev);
      if(next.length!==1)break;
      const e=t.edges[next[0]],other=e.a===current?e.b:e.a;
      if(seen.has(other))break;
      const delta=sub(world(t.points[other]),world(t.points[current]));
      if(dot(unit(delta),direction)<0.999999)break;
      prev=next[0];current=other;seen.add(current);
    }
    return world(t.points[current]);
  };
  return [extend(edge.a,id,scale(axis,-1)),extend(edge.b,id,axis)];
}
export function pickFeature(t:Topology,triangle:number[],world:(p:Vec3)=>Vec3,project:(p:Vec3)=>Vec2,pointer:Vec2,mode:MeasureMode,tolerance:number):Pick|null {
  const candidates=featureCandidates(t,triangle).map(id=>{
    const e=t.edges[id],a=world(t.points[e.a]),b=world(t.points[e.b]),pa=project(a),pb=project(b);
    return {id,a,b,pa,pb,...screenSegment(pointer,pa,pb)};
  }).filter(e=>e.distance<=tolerance).sort((a,b)=>a.distance-b.distance);
  if(mode==="diameter"||mode==="centers"){
    for(const e of candidates.slice(0,8)){
      const loop=closedLoop(t,e.id),circle=loop&&fitCircle(loop.map(world));
      if(circle)return {kind:"circle",point:circle.center,circle};
    }
    return null;
  }
  if(mode==="distance"){
    const vertices=candidates.flatMap(e=>[{point:e.a,screen:e.pa},{point:e.b,screen:e.pb}]).map(v=>({...v,d:Math.hypot(v.screen[0]-pointer[0],v.screen[1]-pointer[1])})).sort((a,b)=>a.d-b.d);
    if(vertices[0]&&vertices[0].d<=tolerance*0.7)return {kind:"vertex",point:vertices[0].point};
  }
  const e=candidates[0];
  if(!e)return null;
  return {kind:"edge",point:add(e.a,scale(sub(e.b,e.a),e.t)),edge:straightEdge(t,e.id,world)};
}
