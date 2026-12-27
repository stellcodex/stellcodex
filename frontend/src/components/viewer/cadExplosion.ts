/** Display-only part displacement. Values are absolute percentages, not CAD dimensions. */
export type Explosion = { global: number; parts: Record<string, number> };
export const emptyExplosion = (): Explosion => ({global:0,parts:{}});
export function clampSpread(value:number): number {
  return Number.isFinite(value) ? Math.round(Math.max(0,Math.min(100,value))) : 0;
}
export function partSpread(state:Explosion,id?:string):number {
  const value=id&&Object.prototype.hasOwnProperty.call(state.parts,id)?state.parts[id]:state.global;
  return clampSpread(value);
}
export function setSpread(state:Explosion,value:number,id?:string):Explosion {
  const amount=clampSpread(value);
  return id ? {...state,parts:{...state.parts,[id]:amount}} : {...state,global:amount};
}
export function resetPart(state:Explosion,id:string):Explosion {
  const parts={...state.parts};
  delete parts[id];
  return {...state,parts};
}
export function isExploded(state:Explosion):boolean {
  return clampSpread(state.global)>0||Object.values(state.parts).some(v=>clampSpread(v)>0);
}
/** Stable alternate ray for a part whose center coincides with the assembly center. */
export function alternateExplosionRay(index:number,count:number):[number,number,number] {
  const n=Math.max(1,count), y=1-2*(Math.max(0,Math.min(n-1,index))+0.5)/n;
  const phi=index*Math.PI*(3-Math.sqrt(5)), r=Math.sqrt(Math.max(0,1-y*y));
  return [r*Math.cos(phi),y,r*Math.sin(phi)];
}
