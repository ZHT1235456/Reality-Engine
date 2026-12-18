import {axes,cross,scale,dot,norm,norm2,plus,rotate,sub,unrotate,Y,zero,type V} from '../math/linear.ts'
import {pointInBox,vertices} from '../geometry/shapes.ts'
import {polytopeTOI} from './polytope-sweep.ts'
import {sweptCandidates,turnRadius} from './swept-pairs.ts'
import {triangleTree} from '../geometry/triangle-tree.ts'
import {ballSurfaceTOI,convexBoundary} from './surface-sweep.ts'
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
/** Constant-angular-velocity prediction for d(t) = d0 + v*t + g*t²/2
 * + c*(cos(w*t)-1) + s*sin(w*t). Bound the second derivative over
 * the entire interval and advance to the first root of its lower parabola.
 * The world confirms each event by evaluating the actual configuration. */
export function rotatingTOI(d:number,v:number,g:number,w:number,c:number,s:number,h:number,threshold=0){
 const rate=v+w*s,k=g-w*w*Math.hypot(c,s)
 if(d< -1e-8||d<=1e-8&&rate<=threshold)return Infinity
 let t=0,y=d,slope=rate
 for(let i=0;i<32;i++){
  const dt=crossing(y,slope,k,h-t)
  if(!Number.isFinite(dt))return Infinity
  t+=dt
  const cos=Math.cos(t*w),sin=Math.sin(t*w)
  y=d+t*(v+.5*g*t)+c*(cos-1)+s*sin
  slope=v+g*t+w*(s*cos-c*sin)
  if(y<=1e-8&&slope<0)return t
 }
 return Infinity
}
function planeTOI(a:Proxy,b:Proxy,acc:V,h:number,skin:number,threshold:number,sweep:boolean){
 const n=rotate(a.q,Y),g=dot(n,acc),s=b.shape
 if(s.kind==='plane')return Infinity
 const distance=dot(n,sub(b.p,a.p))
 if(b.refinement){
  const surface=b.refinement,tree=triangleTree(surface),nn=unrotate(b.q,n)
  const omega=norm(b.body.w),v=dot(b.body.v,n)
  if(!sweep&&omega>1e-9)return Infinity
  const reach=turnRadius(b)
  const max= -distance+Math.max(0,-v*h-.5*g*h*h, g>0&&v<0&&-v/g<h?.5*v*v/g:0)+omega*h*reach+1e-9
  let best=Infinity,min=Infinity
  const seen=new Set<number>(),offset=sub(b.p,b.body.p),u=omega?scale(b.body.w,1/omega):zero()
  tree.below(nn,max,t=>{
   for(const k of surface.faces[t]){
    if(seen.has(k))continue
    seen.add(k)
    const p=surface.vertices[k],gap=distance+dot(nn,p)
    min=Math.min(min,gap)
    if(omega<=1e-9||gap>max+distance)continue
    const r=plus(offset,rotate(b.q,p),1)
    const c=dot(r,n)-dot(r,u)*dot(u,n),s=dot(cross(u,r),n)
    if(gap<skin&&Math.abs(v+s*omega)<threshold&&(Math.abs(g)+omega*omega*Math.hypot(c,s))*h<threshold)continue
    best=Math.min(best,rotatingTOI(gap,v,g,omega,c,s,Math.min(h,best),threshold))
   }
  })
  if(omega>1e-9)return best
  if(!Number.isFinite(min)||min<skin&&Math.abs(v)<threshold)return Infinity
  return crossing(min,v,g,h)
 }
 if(sweep&&norm2(b.body.w)>1e-18&&(s.kind!=='sphere'||norm2(b.offset)>1e-28)){
  const omega=norm(b.body.w),u=scale(b.body.w,1/omega),v=dot(n,b.body.v)
  const offset=sub(b.p,b.body.p)
  let best=Infinity
  const test=(r:V,y:number)=>{
   const c=dot(r,n)-dot(r,u)*dot(n,u),s=dot(cross(u,r),n)
   if(y<skin&&Math.abs(v+omega*s)<threshold&&Math.abs(g)*h+omega*omega*h*Math.hypot(c,s)<threshold)return
   const t=rotatingTOI(y,v,g,omega,c,s,Math.min(best,h),threshold)
   if(t<best)best=t
  }
  if(s.kind==='sphere')test(offset,distance-s.r)
  else{
   const lo=b.bounds.lo,hi=b.bounds.hi
   const gap=n.reduce((t,u,i)=>t+u*((u>=0?lo:hi)[i]-a.p[i]),0)
   const reach=turnRadius(b)
   if(gap>(Math.abs(v)+.5*Math.abs(g)*h+omega*reach)*h)return Infinity
   for(const p of vertices(s)){
    const delta=rotate(b.q,p)
    test(plus(offset,delta,1),distance+dot(n,delta))
   }
  }
  return best
 }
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
function ballTOI(a:Proxy,b:Proxy,acc:V,h:number,skin:number,threshold:number){
 if(a.shape.kind!=='sphere')return Infinity
 if(b.refinement||b.shape.kind==='hull'||b.shape.kind==='box'){
  const spin=h*(norm(a.body.w)*turnRadius(a)+norm(b.body.w)*turnRadius(b))
  for(let i=0;i<3;i++){
   const d=h*(Math.abs(a.body.v[i]-b.body.v[i])+.5*Math.abs(acc[i])*h)+spin+5e-8
   if(a.bounds.hi[i]+d<b.bounds.lo[i]||b.bounds.hi[i]+d<a.bounds.lo[i])return Infinity
  }
 }
 if(b.refinement)return ballSurfaceTOI(a,b,acc,h,skin,threshold)
 if(b.shape.kind==='hull'||b.shape.kind==='box'&&(norm2(b.body.w)>1e-20||norm2(a.body.w)*norm2(a.offset)>1e-24))
  return ballSurfaceTOI(a,{...b,refinement:convexBoundary(b.shape)},acc,h,skin,threshold)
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
/** Swept separating axes. For fixed orientations and constant relative
 * velocity, the latest first overlap of 15 projections is a candidate TOI.
 * Rotation expands the two support intervals at a first-order angular speed
 * bound and relies on another narrow-phase evaluation after the split. */
export function boxBoxTOI(a:Proxy,b:Proxy,acc:V,h:number,threshold:number){
 if(a.shape.kind!=='box'||b.shape.kind!=='box')return Infinity
 const aa=a.shape.half,bb=b.shape.half
 const v=sub(b.body.v,a.body.v)
 const angular=norm(a.body.w)*(norm(aa)+norm(a.offset))+norm(b.body.w)*(norm(bb)+norm(b.offset))
 const motion=(norm(v)+angular+.5*norm(acc)*h)*h
 for(let i=0;i<3;i++)if(a.bounds.hi[i]+motion<b.bounds.lo[i]||b.bounds.hi[i]+motion<a.bounds.lo[i])return Infinity
 const u=axes.map(n=>rotate(a.q,n)),w=axes.map(n=>rotate(b.q,n)),delta=sub(b.p,a.p)
 const radius=(r:V[],half:V,n:V)=>Math.abs(dot(n,r[0]))*half[0]+Math.abs(dot(n,r[1]))*half[1]+Math.abs(dot(n,r[2]))*half[2]
 let enter=0,leave=h,fast=false
 const overlap=(n:V)=>{
  const x=dot(n,delta),span=radius(u,aa,n)+radius(w,bb,n)
  const gap=Math.abs(x)-span
  const dir=x<0?-1:1,rate=dir*dot(n,v)-angular,ac=dir*dot(n,acc)
  if(gap>8e-9){
   const t=crossing(gap,rate,ac,h)
   if(!Number.isFinite(t))return false
   if(-rate-ac*t>threshold||gap>1e-4)fast=true
   enter=Math.max(enter,t)
  }
  if(angular===0&&ac===0&&dot(n,v)!==0){
   const vx=dot(n,v)
   leave=Math.min(leave,((vx<0?-span:span)-x)/vx)
  }
  return enter<=leave+timeEps
 }
 for(const n of u)if(!overlap(n))return Infinity
 for(const n of w)if(!overlap(n))return Infinity
 for(const x of u)for(const y of w){
  const n=cross(x,y),len=norm(n)
  if(len>1e-9&&!overlap(scale(n,1/len)))return Infinity
 }
 return fast&&enter>timeEps?enter:Infinity
}
export function firstTOI(all:Proxy[],accelerations:Map<Body,V>,h:number,disabled:Set<string>,skin:number,threshold:number,sweepBoxes=false,covered?:Set<string>,sweepPlanes=false,supported?:Set<string>,prune=all.length>=36,sweepHulls=false){
 let t=h
 function test(i:number,j:number){
  const a=all[i],b=all[j],A=a.body,B=b.body
  if(!eligible(A,B)||!(A.invMass&&A.ccd||B.invMass&&B.ccd))return
  if(disabled.size&&(disabled.has(A.id+'|'+B.id)||disabled.has(B.id+'|'+A.id)))return
  const key=covered||supported?A.id+':'+a.index+'|'+B.id+':'+b.index:''
  if(covered?.has(key))return
  const near=supported?.has(key)?skin:0
  const aa=accelerations.get(A)??zero(),ab=accelerations.get(B)??zero()
  let time=Infinity
  if(a.shape.kind==='plane')time=planeTOI(a,b,ab,t,skin,threshold,sweepPlanes)
  else if(b.shape.kind==='plane')time=planeTOI(b,a,aa,t,skin,threshold,sweepPlanes)
  else if(a.shape.kind==='sphere')time=ballTOI(a,b,sub(aa,ab),t,near,threshold)
  else if(b.shape.kind==='sphere')time=ballTOI(b,a,sub(ab,aa),t,near,threshold)
  else if(sweepHulls)time=polytopeTOI(a,b,aa,ab,t,threshold)
  else if(sweepBoxes&&a.shape.kind==='box'&&b.shape.kind==='box')time=boxBoxTOI(a,b,sub(aa,ab),t,threshold)
  t=Math.min(t,time)
 }
 const n=all.length,candidates=prune?sweptCandidates(all,accelerations,h,sweepBoxes,undefined,sweepHulls):undefined
 if(candidates){
  for(let i=0;i<candidates.length;i++)test(Math.floor(candidates[i]/n),candidates[i]%n)
 }else{
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)test(i,j)
 }
 return t
}
