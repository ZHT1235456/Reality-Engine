import {dot,norm,norm2,plus,rotate,sub,unrotate,Y,zero,type V} from '../math/linear.ts'
import {pointInBox,vertices} from '../geometry/shapes.ts'
import {eligible,type Proxy} from './bvh.ts'
import type {Body} from '../dynamics/body.ts'

const timeEps=1e-10
/** Smallest positive root with closing velocity. */
export function crossing(d:number,v:number,a:number,h:number){
 if(d< -1e-7)return Infinity
 // A touching, non-separating pair is already handled by the support manifold.
 if(d<=1e-8&&v<=1e-6)return Infinity
 if(Math.abs(a)*h<1e-14){
   const t=-d/v;return v<0&&t>timeEps&&t<=h?t:Infinity
 }
 const delta=v*v-2*a*d
 if(delta<=0)return Infinity
 const s=Math.sqrt(delta)
 const t=v<0?2*d/(-v+s):(-v-s)/a
 return t>timeEps&&t<=h?t:Infinity
}
function planeTOI(a:Proxy,b:Proxy,acc:V,h:number,skin:number,threshold:number){
 const n=rotate(a.q,Y),g=dot(n,acc),s=b.shape
 if(s.kind==='plane')return Infinity
 const distance=dot(n,sub(b.p,a.p))
 if(s.kind==='sphere'){
  const v=dot(b.body.velocityAt(b.p),n)
  if(distance-s.r<=1e-8&&v<=threshold)return Infinity
  return crossing(distance-s.r,v,g,h)
 }
 // Conservative for translating, non-spinning polytopes. Rotational sweep needs substeps.
 if(norm2(b.body.w)>1e-18)return Infinity
 let min=Infinity
 for(const v of vertices(s))min=Math.min(min,distance+dot(n,rotate(b.q,v)))
 if(min<skin&&Math.abs(dot(b.body.v,n))<threshold)return Infinity
 return crossing(min,dot(b.body.v,n),g,h)
}
/** Spherical swept volume against a stationary box, using distance to the rounded Minkowski sum.
 * The maximum speed over the remaining time is a Lipschitz bound for the gap. */
export function ballBoxTOI(p:V,v:V,a:V,r:number,half:V,h:number){
 let t=0
 const speed=norm(v)+h*norm(a)
 if(speed<1e-12)return Infinity
 for(let it=0;it<96;it++){
   const x=plus(plus(p,v,t),a,0.5*t*t)
   const delta=sub(x,pointInBox(x,half)),gap=norm(delta)-r
   if(gap<1e-9)return t>timeEps&&dot(plus(v,a,t),delta)<0?t:Infinity
   t+=gap/speed
   if(t>h+timeEps)return Infinity
 }
 return Infinity
}
function ballTOI(a:Proxy,b:Proxy,acc:V,h:number){
 if(a.shape.kind!=='sphere')return Infinity
 const p=sub(a.p,b.p),v=sub(a.body.velocityAt(a.p),b.body.velocityAt(b.p))
 if(b.shape.kind==='sphere'){
  const r=a.shape.r+b.shape.r,c=norm2(p)-r*r
  if(c<=0)return Infinity
  if(norm2(acc)<1e-20){
   const d=dot(p,v),delta=d*d-norm2(v)*c
   if(d>=0||delta<0)return Infinity
   const t=c/(-d+Math.sqrt(delta))
   return t>timeEps&&t<=h?t:Infinity
  }
  return ballBoxTOI(p,v,acc,r,zero(),h)
 }
 if(b.shape.kind!=='box'||norm2(b.body.w)>1e-20)return Infinity
 return ballBoxTOI(unrotate(b.q,p),unrotate(b.q,v),unrotate(b.q,acc),a.shape.r,b.shape.half,h)
}
export function firstTOI(all:Proxy[],accelerations:Map<Body,V>,h:number,disabled:Set<string>,skin:number,threshold:number){
 let t=h
 for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
  const a=all[i],b=all[j],A=a.body,B=b.body
  if(!eligible(A,B)||!(A.invMass&&A.ccd||B.invMass&&B.ccd))continue
  if(disabled.size&&(disabled.has(A.id+'|'+B.id)||disabled.has(B.id+'|'+A.id)))continue
  const aa=accelerations.get(A)??zero(),ab=accelerations.get(B)??zero()
  let time=Infinity
  if(a.shape.kind==='plane')time=planeTOI(a,b,ab,t,skin,threshold)
  else if(b.shape.kind==='plane')time=planeTOI(b,a,aa,t,skin,threshold)
  else if(a.shape.kind==='sphere')time=ballTOI(a,b,sub(aa,ab),t)
  else if(b.shape.kind==='sphere')time=ballTOI(b,a,sub(ab,aa),t)
  t=Math.min(t,time)
 }
 return t
}
