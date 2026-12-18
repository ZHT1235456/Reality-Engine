import {add,cross,dot,mv,plus,scale,sub,tangent,norm,norm2,zero,clamp,expQ,qnorm,mul,fromTo,Y,type V} from '../math/linear.ts'
import {type Pose,type Shape,worldShape} from '../geometry/shapes.ts'
import type {Body} from '../dynamics/body.ts'
import {narrow,type Hit} from '../collision/narrow.ts'
import type {Proxy} from '../collision/bvh.ts'

export type Point=Hit & {tangentPlane?:boolean;speculative?:boolean;a:Body;b:Body;tagA:string;tagB:string;indexA:number;indexB:number;key:string;pre:number}
export type CachePoint={localA:V;localB:V;n:V;normal:number;tangent:V}
export type Cache=Map<string,CachePoint[]>
export interface Constraint{impactProjection?():{solve():void}|undefined;beginMidpoint?():void;prepare(h:number,nominalH?:number):void;solve():void; complete?(h:number,t:number):void; bodies:Body[]}
/** Original contact shape transform in world coordinates. The attached
 * triangulation is static per recipe and is referenced by index. */
export type ImpactShape=Pose&{index:number;shape:Shape|{kind:'facets';triangles:number};center:V}
export type ImpactSample={a:ImpactShape;b:ImpactShape;before:V;after:V}
export type ContactEvent={sample?:ImpactSample;time:number;duration:number;a:string;b:string;tagA:string;tagB:string;x:V;n:V;depth:number;jn:number;jt:V;before:number;after:number;impact:boolean;work:number}
const relative=(a:Body,b:Body,x:V)=>sub(b.velocityAt(x),a.velocityAt(x))
export function contacts(pairs:[Proxy,Proxy][],skin:number){
 const out:Point[]=[]
 for(const [A,B] of pairs){
  const a=A.body,b=B.body,key=a.id+':'+A.index+'|'+b.id+':'+B.index
  for(const h of narrow(A,B,skin))out.push({...h,a,b,tagA:A.tag,tagB:B.tag,indexA:A.index,indexB:B.index,key,pre:dot(h.n,relative(a,b,h.x))})
 }
 return out
}
export const inverseMass=(a:Body,b:Body,x:V,d:V)=>a.contactResponse(x,d)+b.contactResponse(x,d)
function push(a:Body,b:Body,x:V,j:V){
 a.contactImpulse(scale(j,-1),x);b.contactImpulse(j,x)
}
function turn(a:Body,b:Body,j:V){
 a.contactTurn(scale(j,-1));b.contactTurn(j)
}
function correction(b:Body,x:V,j:V){
 if(!b.invMass)return
 const m=b.contactMetric,angle=mv(m?.angular??b.invI,cross(sub(x,b.p),j))
 b.p=m?add(b.p,mv(m.linear,j)):plus(b.p,j,b.invMass);b.q=qnorm(mul(expQ(angle),b.q));b.sync()
}
function impactShape(b:Body,index:number):ImpactShape{
 const s=worldShape(b,b.colliders[index])
 return {p:s.p,q:s.q,index,center:[...b.p],shape:s.refinement?{kind:'facets',triangles:s.refinement.faces.length}:s.shape}
}

export class ContactRow{
 p:Point;target:number;normal=0;friction=zero();spin=0;roll=zero()
 t:V;u:V;kn:number;kt:number;ku:number
 mus:number;mud:number;mr:number;ms:number;impact:boolean
 la:V;lb:V;initialV:V;initialW:V;work=0;post?:V;sample?:ImpactSample
 constructor(p:Point,threshold:number,cache?:CachePoint[]){
  const {a,b,x,n,pre}=p
  this.initialV=relative(a,b,x);this.initialW=sub(b.w,a.w)
  this.p=p;this.t=tangent(n);this.u=cross(n,this.t)
  this.kn=1/inverseMass(a,b,x,n)
  this.kt=1/inverseMass(a,b,x,this.t)
  this.ku=1/inverseMass(a,b,x,this.u)
  const A=a.surface,B=b.surface
  this.mud=Math.sqrt(A.friction*B.friction)
  this.mus=Math.max(this.mud,Math.sqrt(A.staticFriction*B.staticFriction))
  this.mr=Math.sqrt(A.rolling*B.rolling);this.ms=Math.sqrt(A.twist*B.twist)
  this.impact=pre< -threshold
  this.target=this.impact?-Math.min(A.restitution,B.restitution)*pre:0
  this.la=a.local(x);this.lb=b.local(x)
  if(!this.impact&&cache?.length){
   let best=-1,d=2*0.015**2
   for(let i=0;i<cache.length;i++){
    const c=cache[i],r=norm2(sub(c.localA,this.la))+norm2(sub(c.localB,this.lb))
    if(r<d&&dot(c.n,n)>.98){d=r;best=i}
   }
   if(best>=0){
    const c=cache.splice(best,1)[0]
    this.normal=c.normal
    this.friction=plus(c.tangent,n,-dot(c.tangent,n))
   }
  }
 }
 warm(){const {a,b,x,n}=this.p;if(this.normal>0)push(a,b,x,plus(this.friction,n,this.normal))}
 solve(){
  const {a,b,x,n}=this.p
  const dn=(this.target-dot(n,relative(a,b,x)))*this.kn
  const next=Math.max(0,this.normal+dn)
  if(next===0&&this.normal===0)return
  push(a,b,x,scale(n,next-this.normal));this.normal=next
  const v=relative(a,b,x)
  let trial=plus(plus(this.friction,this.t,-dot(v,this.t)*this.kt),this.u,-dot(v,this.u)*this.ku)
  const length=norm(trial)
  if(length>this.mus*next)trial=scale(trial,this.mud*next/length)
  push(a,b,x,sub(trial,this.friction));this.friction=trial
  if(this.mr||this.ms){
   const step=(d:V)=>-dot(d,sub(b.w,a.w))/dot(d,add(mv(a.contactMetric?.angular??a.invI,d),mv(b.contactMetric?.angular??b.invI,d)))
   if(this.ms){
    const limit=next*this.ms,s=clamp(this.spin+step(n),-limit,limit)
    turn(a,b,scale(n,s-this.spin));this.spin=s
   }
   if(this.mr){
    let r=plus(plus(this.roll,this.t,step(this.t)),this.u,step(this.u))
    const l=norm(r)
    if(l>this.mr*next)r=scale(r,this.mr*next/l)
    turn(a,b,sub(r,this.roll));this.roll=r
   }
  }
 }
 /** Impulse work with both velocities sampled before changing configuration. */
 measure(trace=false){
  const {a,b,x,n,indexA,indexB}=this.p
  this.post=relative(a,b,x)
  if(trace&&this.impact&&this.normal>1e-12){
   const ground=impactShape(a,indexA)
   if(this.p.tangentPlane){
    ground.p=plus(x,n,.5*this.p.depth);ground.q=fromTo(Y,n)
   }
   this.sample={a:ground,b:impactShape(b,indexB),before:this.initialV,after:this.post}
  }
  this.work=.5*(dot(plus(this.friction,n,this.normal),add(this.initialV,this.post))+
   dot(plus(this.roll,n,this.spin),add(this.initialW,sub(b.w,a.w))))
 }
 /** Nonlinear position projection with no extra separating speed. */
 project(slop:number){
  const {a,b,x,n,depth}=this.p
  if(depth<=slop)return
  const d=depth-dot(sub(b.world(this.lb),a.world(this.la)),n)-slop
  if(d<=0)return
  const j=scale(n,Math.min(0.02,0.45*d)*this.kn)
  correction(a,x,scale(j,-1));correction(b,x,j)
 }
 save(cache:Cache){
  if(this.impact)return
  const {key,n}=this.p
  let list=cache.get(key)
  if(!list){list=[];cache.set(key,list)}
  list.push({localA:this.la,localB:this.lb,n,normal:this.normal,tangent:this.friction})
 }
 event(time:number,duration:number):ContactEvent{
  const {a,b,tagA,tagB,x,n,pre,depth}=this.p
  return {time,duration,a:a.id,b:b.id,tagA,tagB,x,n,depth,jn:this.normal,jt:this.friction,work:this.work,before:pre,after:dot(this.post??relative(a,b,x),n),...(this.sample?{sample:this.sample}:{}),impact:this.impact}
 }
}
