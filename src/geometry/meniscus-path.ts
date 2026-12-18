import type {V} from '../math/linear.ts'
import {OpticalCells} from './water-path.ts'
import type {MeniscusSurface} from './meniscus-surface.ts'

/** For one patch, height - ray is affine plus two absolute values.
 * The zeros of the absolute values locate the two diagonal crossings.
 * Integrating each linear interval preserves all intervening air. */
function integral(x:number,y:number,z:number,X:number,Y:number,Z:number,h:Float32Array,i:number){
 const a=h[i],b=h[i+1],c=h[i+2],d=h[i+3]
 const mean=.25*(a+b+c+d),u=.5*(b+c-a-d),v=.5*(d+c-a-b),w=.25*(a-b+c-d)
 const linear=(x:number,y:number,z:number)=>mean+u*x+v*z-y
 const l=linear(x,y,z),r=linear(X,Y,Z)
 const p=x+z,q=X+Z,s=x-z,t=X-Z
 const crossing=(p:number,q:number)=>p*q<0?p/(p-q):1
 const k=crossing(p,q),m=crossing(s,t),lo=Math.min(k,m),hi=Math.max(k,m)
 const gap=(f:number)=>l+(r-l)*f+w*(Math.abs(p+(q-p)*f)-Math.abs(s+(t-s)*f))
 const f0=gap(0),f1=gap(lo),f2=gap(hi),f3=gap(1)
 const portion=(a:number,b:number)=>a>=0&&b>=0?1:a<=0&&b<=0?0:Math.max(a,b)/Math.abs(a-b)
 return lo*portion(f0,f1)+(hi-lo)*portion(f1,f2)+(1-hi)*portion(f2,f3)
}

/** The texture contains two rows in Y. Row 0 stores the four heights at
 * each element's corners. Row 1 stores X and Z bounds of the element.
 * No uniform resampling of steep contact angles. */
export class MeniscusPath extends OpticalCells{
 constructor(net:MeniscusSurface){
  super(net.spec,[net.nx,1,net.nz],2)
 }
 load(net:MeniscusSurface){
  const {nx,nz,xyz:p,spec:{lo,size}}=net
  if(nx!==this.dims[0]||nz!==this.dims[2])throw Error('Incompatible optical grid')
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
   const k=4*(i+2*nx*j),a=3*(i*(nz+1)+j),b=a+3*(nz+1)
   const h=this.planes
   h[k]=p[a+1]-lo[1];h[k+1]=p[b+1]-lo[1];h[k+2]=p[b+4]-lo[1];h[k+3]=p[a+4]-lo[1]
   const r=k+4*nx
   h[r]=i?p[a]-lo[0]:0;h[r+1]=i+1<nx?p[b]-lo[0]:size[0]
   h[r+2]=j?p[a+2]-lo[2]:0;h[r+3]=j+1<nz?p[a+5]-lo[2]:size[2]
  }
 }
 override path(position:V,direction:V){
  const {spec:{lo,size},planes:h,dims:[nx,,nz]}=this
  const d=Math.hypot(...direction)
  if(!(d>0&&Number.isFinite(d))||!position.every(Number.isFinite))throw RangeError('Invalid ray')
  const inside=(k:number)=>Math.max(0,Math.min(size[k],position[k]-lo[k]))
  const x=inside(0),y=inside(1),z=inside(2)
  const u=direction[0]/d,v=direction[1]/d,w=direction[2]/d
  const entry=(t:number,n:number,start:number,stride:number)=>{
   let a=0,b=n
   while(a+1<b){
    const c=(a+b)>>1
    if(h[start+c*stride]<=t)a=c
    else b=c
   }
   return a
  }
  let i=entry(x,nx,4*nx,4),k=entry(z,nz,4*nx+2,8*nx)
  const top=v===0?Infinity:((v>0?size[1]:0)-y)/v
  let start=0,wet=0
  for(let j=0;j<nx+nz;j++){
   const a=4*(i+2*nx*k),b=a+4*nx
   const left=h[b],right=h[b+1],back=h[b+2],front=h[b+3]
   const tx=u===0?Infinity:((u>0?right:left)-x)/u
   const tz=w===0?Infinity:((w>0?front:back)-z)/w
   const stop=Math.max(start,Math.min(top,tx,tz))
   if(stop>start){
    const px=(t:number)=>(x+t*u-left)/(right-left)-.5
    const pz=(t:number)=>(z+t*w-back)/(front-back)-.5
    wet+=(stop-start)*integral(px(start),y+v*start,pz(start),px(stop),y+v*stop,pz(stop),h,a)
   }
   if(top<=stop)break
   if(tx<=stop)i+=u>0?1:-1
   if(tz<=stop)k+=w>0?1:-1
   if(i<0||k<0||i>=nx||k>=nz)break
   start=stop
  }
  return wet
 }
}
