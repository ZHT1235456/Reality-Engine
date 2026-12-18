import {add,sub,cross,scale,plus,dot,norm2,zero,type V,type Q} from '../math/linear.ts'
import {Body,inertialAcceleration,type MovingFrame,type BodySpec,type BodyState} from './body.ts'
import {sharedSurface} from '../geometry/triangle-tree.ts'
import {mixedSweep,pairSweep} from '../multibody/sweep.ts'
import {BroadPhase} from '../collision/bvh.ts'
import {firstTOI} from '../collision/ccd.ts'
import {ContactRow,contacts,type Cache,type ContactEvent,type Constraint,type Point} from '../constraints/contact.ts'

export interface WorldOptions{
 impactIterations?:number
 gravity:V;iterations:number;fastJoints:boolean;fastMixed:boolean;positionIterations:number;skin:number;slop:number;bounceThreshold:number;maxSplits:number;midpointConstraints:boolean;ccd:boolean;sweepBoxes:boolean;sweepHulls:boolean;sweepPlanes:boolean;coupledImpact:boolean;warmStart:boolean
}
const defaults:WorldOptions={gravity:[0,-9.81,0],iterations:24,fastJoints:true,fastMixed:false,positionIterations:4,skin:0.0004,slop:1e-5,bounceThreshold:0.06,maxSplits:32,midpointConstraints:false,ccd:true,sweepBoxes:false,sweepHulls:false,sweepPlanes:false,coupledImpact:false,warmStart:true}
export type Snapshot={time:number;tick:number;bodies:Record<string,BodyState>;cache:[string,import('../constraints/contact.ts').CachePoint[]][];previousH:number}
export class World{
 options:WorldOptions
 traceImpacts=false
 /** Read-only access to a realised drift, including its projected starting
  * pose, mid-step velocity and the exact rotation vector used by Body.drift.
  * Vectors are borrowed. An undefined acceleration denotes linear drift. */
 onDrift?:(id:string,t:number,h:number,p:V,q:Q,v:V,omega?:V,acceleration?:V)=>void
 bodies:Body[]=[]
 constraints:Constraint[]=[]
 disabled=new Set<string>()
 broad=new BroadPhase()
 cache:Cache=new Map()
 time=0;tick=0;previousH=0
 events:ContactEvent[]=[]
 /** Additional contacts on a sampled boundary (e.g. a deforming heightfield).
  * A user of this API must disable the corresponding infinite plane pairs. */
 surfaceContacts?:(skin:number)=>Point[]
 contactFilter?:(p:Point)=>boolean
 /** Called once per nominal substep. The callback owns clearing any loads it replaces. */
 beforeSubstep?: (dt:number,t:number)=>void
 afterSubstep?: (dt:number,t:number)=>void
 frame?:MovingFrame
 stats={candidates:0,contacts:0,splits:0,maxDepth:0}
 constructor(options:Partial<WorldOptions>={}){
  this.options={...defaults,...options}
  if(!(this.options.iterations>=1&&this.options.maxSplits>=1))throw Error('Invalid solver budget')
 }
 add(spec:BodySpec){
  if(this.bodies.some(b=>b.id===spec.id)||/[|:]/.test(spec.id))throw Error('Invalid or duplicate body id '+spec.id)
  const existing=spec.colliders
  const reuse=existing?.some(c=>c.refinement&&sharedSurface(c.refinement))
  const copy:BodySpec=reuse&&existing&&spec.colliders?structuredClone({...spec,colliders:existing.map(c=>
   c.refinement&&sharedSurface(c.refinement)?{...c,refinement:undefined}:c)}):structuredClone(spec)
  if(reuse&&existing&&copy.colliders)for(const [i,c] of existing.entries()){
   if(c.refinement&&sharedSurface(c.refinement))copy.colliders[i].refinement=c.refinement
  }
  const b=new Body(copy);this.bodies.push(b);return b
 }
 get(id:string){const b=this.bodies.find(b=>b.id===id);if(!b)throw Error('Body missing: '+id);return b}
 remove(b:Body){
  this.bodies=this.bodies.filter(x=>x!==b);this.constraints=this.constraints.filter(c=>!c.bodies.includes(b))
  this.cache.clear();this.broad.clear()
 }
 disablePair(a:Body,b:Body){this.disabled.add(a.id+'|'+b.id)}
 save():Snapshot{
  return {time:this.time,tick:this.tick,bodies:Object.fromEntries(this.bodies.map(b=>[b.id,b.state()])),cache:structuredClone([...this.cache]),previousH:this.previousH}
 }
 restore(s:Snapshot){
  if(Object.keys(s.bodies).length!==this.bodies.length||!this.bodies.every(b=>s.bodies[b.id]))throw Error('Snapshot topology mismatch')
  for(const b of this.bodies){b.restore(s.bodies[b.id]);b.clear()}
  this.cache=new Map(structuredClone(s.cache));this.previousH=s.previousH;this.broad.clear();this.tick=s.tick;this.time=s.time;this.events=[]
 }
 diagnostics(){
  let linear=zero(),angular=zero(),kinetic=0,potential=0
  for(const b of this.bodies){
   const p=scale(b.v,b.mass)
   linear=add(linear,p);angular=add(angular,add(b.L,cross(b.p,p)))
   kinetic+=b.energy();potential-=b.mass*dot(this.options.gravity,b.p)
  }
  return {linear,angular,kinetic,potential,total:kinetic+potential}
 }
 detect(proxies=this.broad.proxies(this.bodies)){
  const {skin}=this.options,pairs=proxies.length?this.broad.pairs(this.bodies,skin,this.disabled,proxies):[]
  // Preserve near-coplanar support polygons, but do not support a lone point across an air gap.
  const all=contacts(pairs,skin)
  if(this.surfaceContacts)all.push(...this.surfaceContacts(skin))
  if(!all.length){this.stats.candidates+=pairs.length;return all}
  const raw=this.contactFilter?all.filter(this.contactFilter):all
  const touching=new Set(raw.filter(p=>p.depth>=-1e-8).map(p=>p.key))
  const {bounceThreshold:threshold,slop}=this.options
  const resting=new Set(raw.filter(p=>p.depth>=-1e-8&&Math.abs(p.pre)<threshold).map(p=>p.a.id+'|'+p.b.id))
  const points=raw.filter(p=>{
   if(p.depth>=-1e-8)return true
   if(Math.abs(p.pre)>=threshold)return false
   if(touching.has(p.key)){
    // A second triangle can be in proximity to a supported sphere
    // without carrying load. Only oppose speed that would cross its gap.
    if(p.facet)p.speculative=true
    return true
   }
   // A nearby foot of a supported compound object does not follow a free
   // parabola. Bound its closing distance by the actual gap instead of
   // splitting repeatedly at a fictitious ballistic time of impact.
   if(p.depth< -slop||!resting.has(p.a.id+'|'+p.b.id))return false
   if(!p.a.colliders.some(c=>c.shape.kind==='plane')&&!p.b.colliders.some(c=>c.shape.kind==='plane'))return false
   p.speculative=true
   return true
  })
  this.stats.candidates+=pairs.length;this.stats.contacts+=points.length
  for(const p of points)this.stats.maxDepth=Math.max(this.stats.maxDepth,p.depth)
  return points
 }
 private solve(points:Point[],h:number,instant:boolean,nominalH=h){
  const {positionIterations,bounceThreshold,slop,warmStart}=this.options
  const iterations=instant?Math.max(this.options.impactIterations??0,this.options.iterations):this.options.iterations
  const warm=!instant&&warmStart&&Math.abs(this.previousH-h)<0.01*h
  const rows=points.filter(p=>!instant||!p.speculative).map(p=>{
   const row=new ContactRow(p,bounceThreshold,warm?this.cache.get(p.key):undefined)
   if(p.speculative)row.target=p.depth/h
   return row
  })
  const joints=instant?[]:this.constraints
  // Stabilize constraints over a nominal step, even for arbitrarily short CCD splits.
  for(const j of joints)j.prepare(h,nominalH)
  const impacts=instant&&this.options.coupledImpact?this.constraints.flatMap(c=>c.impactProjection?.()??[]):[]
  for(const row of rows)row.warm()
  const sweep=this.options.fastMixed?mixedSweep:pairSweep
  const fast=this.options.fastJoints&&(joints.length>0||impacts.length>0)&&sweep(instant?impacts:joints,rows,iterations)
  if(!fast&&(rows.length||joints.length||impacts.length))for(let i=0;i<iterations;i++){
    for(const j of joints)j.solve()
    for(const j of impacts)j.solve()
    for(const r of rows)r.solve()
  }
  for(const r of rows)r.measure(instant&&this.traceImpacts)
  for(let i=0;i<positionIterations;i++)for(const r of rows)r.project(slop)
  if(!instant){this.cache.clear();this.previousH=h}
  for(const r of rows){
   if(!instant&&warmStart)r.save(this.cache)
   if(r.normal>1e-12)this.events.push(r.event(this.time,instant?0:h))
  }
 }
 /** F and torque are held over dt and cleared exactly once. Re-evaluate state-dependent loads between calls. */
 step(dt:number,substeps=1,endOfRecord=true){
  if(!(Number.isFinite(dt)&&dt>0&&Number.isInteger(substeps)&&substeps>0))throw Error('Invalid step')
  this.events=[];this.stats={candidates:0,contacts:0,splits:0,maxDepth:0}
  const dynamic=this.bodies.filter(b=>b.invMass)
  if(!dynamic.length&&!this.constraints.length&&!this.afterSubstep&&!this.beforeSubstep){
   this.time+=dt;if(endOfRecord)this.tick++
   this.cache.clear();this.previousH=0
   return
  }
  const before=dynamic.map(b=>({v:b.v,w:b.w}))
  const start=this.time
  for(let i=0;i<substeps;i++)this.substep(dt/substeps,dynamic)
  this.time=start+dt;if(endOfRecord)this.tick++
  dynamic.forEach((b,i)=>{
   b.a=scale(sub(b.v,before[i].v),1/dt);b.alpha=scale(sub(b.w,before[i].w),1/dt)
   b.assertFinite()
  })
  for(const b of this.bodies)b.clear()
 }
 private substep(dt:number,dynamic:Body[]){
  this.beforeSubstep?.(dt,this.time)
  const o=this.options,acc=new Map<Body,V>()
  for(const b of dynamic){
   let a=plus(o.gravity,b.force,b.invMass)
   if(this.frame)a=add(a,inertialAcceleration(this.frame,b.p,b.v))
   acc.set(b,a)
  }
  // The swept test starts at exactly the pose just examined. Rebuild
  // only after a split, projection or any other configuration change.
  let remaining=dt,splits=0
  const bounds=()=>this.broad.clearSweep?.(this.bodies,this.disabled,acc,remaining,o.skin)?[]:this.broad.proxies(this.bodies)
  let proxies=bounds(),points=this.detect(proxies)
  while(remaining>1e-13){
   if(++splits>o.maxSplits)throw Error('TOI split budget exceeded. Reduce dt.')
   if(points.some(p=>p.pre< -o.bounceThreshold)){
    this.solve(points,0,true);proxies=bounds();points=this.detect(proxies)
   }
   const covered=points.some(p=>p.speculative&&!p.facet)?new Set(points.filter(p=>p.speculative&&!p.facet).map(p=>p.key)):undefined
   const supported=points.some(p=>p.facet)?new Set(points.filter(p=>p.facet&&!p.speculative&&Math.abs(p.pre)<=o.bounceThreshold).map(p=>p.key)):undefined
   const h=o.ccd&&proxies.length?firstTOI(proxies,acc,remaining,this.disabled,o.skin,o.bounceThreshold,o.sweepBoxes,covered,o.sweepPlanes,supported,undefined,o.sweepHulls):remaining
   if(h<remaining)this.stats.splits++
   const active=points.filter(p=>p.pre<=o.bounceThreshold||p.depth>o.slop)
   const constrained=new Set<Body>()
   for(const p of active){constrained.add(p.a);constrained.add(p.b)}
   for(const j of this.constraints)for(const b of j.bodies)constrained.add(b)
   const initial=o.midpointConstraints?new Map<Body,{v:V;L:V}>():undefined
   if(initial){
    for(const b of constrained)if(b.invMass)initial.set(b,{v:b.v,L:b.L})
    for(const j of this.constraints)j.beginMidpoint?.()
   }
   for(const b of dynamic)b.kick(acc.get(b)!,constrained.has(b)?h:h/2)
   this.solve(active,h,false,dt)
   for(const b of dynamic){
    const old=initial?.get(b),p=b.p,q=b.q
    if(old){
     const endV=b.v,endL=b.L
     b.v=scale(add(old.v,endV),.5);b.L=scale(add(old.L,endL),.5);b.sync()
     const omega=b.drift(h)
     this.onDrift?.(b.id,this.time,h,p,q,b.v,omega)
     b.v=endV;b.L=endL;b.sync()
    }else{
     const omega=norm2(b.v)||norm2(b.L)?b.drift(h):undefined
     this.onDrift?.(b.id,this.time,h,p,q,b.v,omega,constrained.has(b)?undefined:acc.get(b))
    }
    if(!constrained.has(b))b.kick(acc.get(b)!,h/2)
   }
   this.time+=h;remaining-=h
   for(const j of this.constraints)j.complete?.(h,this.time)
   this.afterSubstep?.(h,this.time)
   proxies=bounds();points=this.detect(proxies)
  }
  if(points.some(p=>p.pre< -o.bounceThreshold))this.solve(points,0,true)
 }
}
