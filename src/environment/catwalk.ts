import {type V,unit,sub,norm,scale,clamp} from '../math/linear.ts'

export type Deck={start:number;end:number;half:number;thickness:number;pit:number}
export function platform(human:boolean,width:number):Deck{
 return {start:-3,end:human?9:15,half:width/2,thickness:human?.224:.186,pit:human?-9.3:-2.45}
}
/** Signed plan distance inside the work area. */
export const inset=(d:Deck,x:number,z:number)=>Math.min(x-d.start,d.end-x,d.half-Math.abs(z))
export type Boundary={n:V;point:V;dist:number}
export function floorBelow(d:Deck,p:V):Boundary{
 return {n:[0,1,0],point:[p[0],d.pit,p[2]],dist:p[1]-d.pit}
}
/** Extrusion of the work surface over a finite rectangle. Resolve
 * outside corners with Euclidean distance and an outward unit normal.
 * Height curvature close to the boundary is locally linearized. */
export function deckEdge(d:Deck,p:V,h:(x:number,z:number)=>number):Boundary{
 const [x,y,z]=p,u=clamp(x,d.start,d.end),w=clamp(z,-d.half,d.half)
 const top=h(u,w),bottom=top-d.thickness
 const point:V=[u,clamp(y,bottom,top),w]
 const delta=sub(p,point),r=norm(delta)
 if(r>1e-14){
  const floor=floorBelow(d,p)
  return floor.dist<r?floor:{point,n:scale(delta,1/r),dist:r}
 }
 const gaps=[x-d.start,d.end-x,d.half+z,d.half-z,top-y,y-bottom]
 const min=Math.min(...gaps),k=gaps.indexOf(min)
 const n=unit(([[ -1,0,0],[1,0,0],[0,0,-1],[0,0,1],[0,1,0],[0,-1,0]] as V[])[k])
 return {n,point:[x+n[0]*min,y+n[1]*min,z+n[2]*min],dist:-min}
}
