import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {tankSeat} from '../geometry/tank-frame.ts'
import {surface} from '../tracing/interface.ts'
import {glassMesh,plateDimensions,type TraceMesh} from '../tracing/mesh.ts'

/** Remove only the upper face of the axis-aligned seat block in local
 * coordinates. The glass mesh below supplies this face at world scale. */
export function withoutSeatTop(m:TraceMesh){
 const n=m.normal
 if(!n)throw Error('底座缺少法线。')
 const t=m.index,ids:number[]=[]
 for(let k=0;k<t.length;k+=3){
  if(n[3*t[k]+1]>.999&&n[3*t[k+1]+1]>.999&&n[3*t[k+2]+1]>.999)continue
  ids.push(t[k],t[k+1],t[k+2])
 }
 if(ids.length!==t.length-6)throw Error('密封垫上表面不符合设计。')
 return {...m,index:new Uint32Array(ids)}
}

/** All surfaces sharing the pane bottom use the SAME FP32 vertex values
 * without translating a millimetre-scale part through a second transform.
 * Replace the underside of the glass by the opaque, bonded contact.
 * Include the exposed outer lip of the seat. No faces inside the clear
 * aperture are added. The independent dry-vessel diagnostic is unchanged. */
export function bondedWindow(s:VolumeDisplay,segments=24){
 const g=glassMesh(s,segments),{lo,size}=s
 const y=Math.fround(lo[1]),{wall}=plateDimensions(s),{width}=tankSeat(s)
 const side:number[]=[],base:number[]=[],p=g.position,t=g.index
 for(let j=0;j<t.length;j+=3){
  const a=t[j],b=t[j+1],c=t[j+2]
  if(p[3*a+1]===y&&p[3*b+1]===y&&p[3*c+1]===y)base.push(a,c,b)
  else side.push(a,b,c)
 }
 const glass:TraceMesh={position:p,index:new Uint32Array(side),tag:surface.glass}
 const seal:TraceMesh={position:p,index:new Uint32Array(base),tag:surface.bed}
 const outer:number[]=[],ids:number[]=[]
 const lip=(x:number,z:number,x1:number,z1:number)=>{
  const i=outer.length/3
  outer.push(x,y,z,x1,y,z,x1,y,z1,x,y,z1)
  ids.push(i,i+2,i+1,i,i+3,i+2)
 }
 const xmin=lo[0],xmax=xmin+size[0],zmin=lo[2],zmax=zmin+size[2]
 lip(xmin-width,zmin-width,xmax+width,zmin-wall)
 lip(xmin-width,zmax+wall,xmax+width,zmax+width)
 lip(xmin-width,zmin-wall,xmin-wall,zmax+wall)
 lip(xmax+wall,zmin-wall,xmax+width,zmax+wall)
 const exposed:TraceMesh={position:new Float32Array(outer),index:new Uint32Array(ids),tag:surface.bed}
 return {glass,seal,exposed}
}
