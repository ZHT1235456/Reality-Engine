import {plus} from '../math/linear.ts'
import {surface,type Medium} from '../tracing/interface.ts'
import type {Ray} from '../tracing/ray.ts'
import type {TraceMesh} from '../tracing/mesh.ts'

export type Offshore={
 // Bounds of the sampled surface including the transition strip.
 // All coordinates in the model frame. The flat exterior continues to infinity.
 x0:number;z0:number;x1:number;z1:number
 level:number;bottom:number;size:number;material:number
}
export type Pupil={medium:Medium;clearance:number}

/** Do not enlarge the resolved patch or change its normals. Append annular
 * strips, sharing the input boundary indices. The far contour is on the
 * zero Fourier mode. This is an optical far-field assumption only. */
export function horizon(mesh:TraceMesh,n:number,level:number,width:number,layers=4){
 const m=n-1
 if(!Number.isSafeInteger(n)||n<2||mesh.position.length!==3*n*n||mesh.index.length!==6*m*m||
   !Number.isSafeInteger(layers)||layers<1||layers>128||!Number.isFinite(level)||
   !(width>0&&Number.isFinite(width)))throw Error('波面尺寸无效。')
 const p=mesh.position,x0=p[0],x1=p[m*3],z0=p[2],z1=p[n*m*3+2]
 if(x1<=x0||z1<=z0)throw Error('波面需要沿 X 和 Z 正向排列。')
 const edges=new Uint32Array(4*m)
 // Walk around the boundary, linking each corner once.
 for(let j=0;j<m;j++){
  edges[j]=j
  edges[m+j]=m+j*n
  edges[2*m+j]=n*n-1-j
  edges[3*m+j]=(m-j)*n
 }
 const q=edges.length,h=Math.fround(level)
 const position=new Float32Array(p.length+layers*3*q)
 position.set(p)
 const index=new Uint32Array(mesh.index.length+layers*6*q)
 index.set(mesh.index)
 let cursor=mesh.index.length
 for(let i=1;i<=layers;i++){
  const t=i/layers,s=t*t*(3-2*t),d=width*t
  const base=n*n+(i-1)*q
  const previous=(a:number)=>i===1?edges[a]:base-q+a
  for(let j=0;j<q;j++){
   const v=3*edges[j],u=3*(base+j)
   const x=p[v],z=p[v+2]
   position[u]=x+(x===x0?-d:x===x1?d:0)
   position[u+1]=i===layers?h:p[v+1]+s*(h-p[v+1])
   position[u+2]=z+(z===z0?-d:z===z1?d:0)
   const k=(j+1)%q,a=previous(j),b=previous(k),c=base+j,e=base+k
   // With x to the right and z down, winding is counterclockwise
   // as seen from above (+Y). Adjacent rings have opposite half-edges.
   index[cursor++]=a;index[cursor++]=b;index[cursor++]=c
   index[cursor++]=c;index[cursor++]=b;index[cursor++]=e
  }
 }
 const bounds={x0:Math.fround(x0-width),z0:Math.fround(z0-width),x1:Math.fround(x1+width),
  z1:Math.fround(z1+width),level:h}
 return {mesh:{position,index,tag:surface.free} as TraceMesh,bounds}
}

export function outside(p:Offshore,x:number,z:number){
 return x<=p.x0||x>=p.x1||z<=p.z0||z>=p.z1
}

/** Analytic extension for a ray outside the sampled patch. The seabed
 * has the original material and identical world-space grid repeat. */
export function offshoreHit(p:Offshore,r:Ray,tmin=0,tmax=Infinity){
 if(r.dir[1]===0)return
 const t=(p.level-r.origin[1])/r.dir[1]
 let rayAbove=false
 if(t>tmin&&t<tmax){
  const point=plus(r.origin,r.dir,t)
  if(outside(p,point[0],point[2])){rayAbove=true;tmax=t}
 }
 const d=(p.bottom-r.origin[1])/r.dir[1]
 if(d>tmin&&d<tmax)return {t:d,tag:surface.bed,point:plus(r.origin,r.dir,d),name:'海床'}
 if(rayAbove)return {t,tag:surface.free,point:plus(r.origin,r.dir,t),name:'远处水面'}
}
