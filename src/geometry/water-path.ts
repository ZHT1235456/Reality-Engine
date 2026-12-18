import type {V} from '../math/linear.ts'
import type {LiquidSurface,VolumeDisplay} from './liquid-surface.ts'
import {cutDistance} from '../fluid/plic.ts'

/** Each texel packs the inequality dot(n, localPosition) <= alpha in a
 * unit cell. A zero normal with alpha +/-1 means full/empty. */
export class OpticalCells{
 readonly spec:VolumeDisplay
 readonly dims:V
 readonly inv:V
 readonly planes:Float32Array
 constructor(spec:VolumeDisplay,dims:V,layers=1){
  if(dims.some(n=>!Number.isInteger(n)||n<1)||spec.size.some(d=>!(d>0&&Number.isFinite(d))))
   throw Error('Invalid optical grid')
  this.spec=spec;this.dims=dims
  this.inv=dims.map((n,d)=>n/spec.size[d]) as V
  this.planes=new Float32Array(4*dims[0]*dims[1]*dims[2]*layers)
 }
 fromVolume(fraction:ArrayLike<number>,normal:ArrayLike<number>){
  const p=this.planes
  if(fraction.length*4!==p.length||normal.length!==fraction.length*3)throw Error('Invalid optical PLIC field')
  for(let i=0,j=0;i<fraction.length;i++,j+=4){
   const f=fraction[i]
   if(f<=1e-10||f>=1-1e-10){p[j]=p[j+1]=p[j+2]=0;p[j+3]=f<.5?-1:1;continue}
   const x=normal[3*i],y=normal[3*i+1],z=normal[3*i+2]
   p[j]=x;p[j+1]=y;p[j+2]=z
   p[j+3]=cutDistance(Math.abs(x),Math.abs(y),Math.abs(z),f)+Math.min(0,x)+Math.min(0,y)+Math.min(0,z)
  }
 }
 /** Tangent to the particle density isosurface, centre sampled. The
  * particle view is approximate. Its optical field is never a mass input. */
 fromParticles(n:LiquidSurface){
  const {field:f,dims:[sx,sy],pad}=n,sz=sx*sy
  const {planes:p,dims:[nx,ny,nz]}=this
  let j=0
  for(let z=0;z<nz;z++)for(let y=0;y<ny;y++){
   let i=pad+(y+pad)*sx+(z+pad)*sz
   for(let x=0;x<nx;x++,i++,j+=4){
    const a=.5*((x?f[i-1]:f[i])-(x+1<nx?f[i+1]:f[i]))
    const b=.5*((y?f[i-sx]:f[i])-(y+1<ny?f[i+sx]:f[i]))
    const c=.5*((z?f[i-sz]:f[i])-(z+1<nz?f[i+sz]:f[i]))
    const t=.5*(Math.abs(a)+Math.abs(b)+Math.abs(c))
    if(Math.abs(f[i])>=t){p[j]=p[j+1]=p[j+2]=0;p[j+3]=f[i]>0?1:-1}
    else{p[j]=a;p[j+1]=b;p[j+2]=c;p[j+3]=f[i]+.5*(a+b+c)}
   }
  }
 }
 /** Intersect one half-ray with the volume; clip each interval against
  * the cell half space. The direction need not be a unit vector. */
 path(position:V,direction:V){
  const {dims,inv,spec:{lo},planes:p}=this
  const length=Math.hypot(...direction)
  if(!(length>0&&Number.isFinite(length))||!position.every(Number.isFinite))throw RangeError('Invalid ray')
  const u:V=[0,0,0],a:V=[0,0,0],cell:V=[0,0,0],dirs:V=[0,0,0],next:V=[0,0,0],delta:V=[0,0,0]
  let start=0,end=Infinity
  for(let k=0;k<3;k++){
   a[k]=(position[k]-lo[k])*inv[k]
   u[k]=direction[k]*inv[k]/length
   if(u[k]===0){if(a[k]<0||a[k]>dims[k])return 0;continue}
   const t0=-a[k]/u[k],t1=(dims[k]-a[k])/u[k]
   start=Math.max(start,Math.min(t0,t1));end=Math.min(end,Math.max(t0,t1))
  }
  if(end<=start)return 0
  for(let k=0;k<3;k++){
   dirs[k]=Math.sign(u[k])
   cell[k]=Math.min(dims[k]-1,Math.max(0,Math.floor(a[k]+u[k]*start+1e-11*dirs[k])))
   delta[k]=1/Math.abs(u[k])
   next[k]=u[k]===0?Infinity:(cell[k]+Number(u[k]>0)-a[k])/u[k]
  }
  let result=0
  for(let i=0;i<dims[0]+dims[1]+dims[2]&&start<end;i++){
   const j=4*(cell[0]+dims[0]*(cell[1]+dims[1]*cell[2]))
   const stop=Math.min(end,...next)
   let depth=p[j+3],rate=0
   for(let d=0;d<3;d++){
    depth-=p[j+d]*(a[d]-cell[d])
    rate+=p[j+d]*u[d]
   }
   if(rate===0)result+=depth>=0?stop-start:0
   else if(rate>0)result+=Math.max(0,Math.min(stop,depth/rate)-start)
   else result+=Math.max(0,stop-Math.max(start,depth/rate))
   if(stop>=end)break
   for(let k=0;k<3;k++)if(next[k]<=stop){
    cell[k]+=dirs[k];next[k]+=delta[k]
    if(cell[k]<0||cell[k]>=dims[k])return result
   }
   start=stop
  }
  return result
 }
}
export const particleGrid=(net:LiquidSurface)=>net.dims.map(v=>v-2*net.pad) as V
