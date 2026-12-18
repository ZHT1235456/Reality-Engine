import {Lab,type Experiment,type Frame,type Values,type Recipe} from './lab.ts'
import {type Q,type V,expQ,mul,plus,qnorm} from '../math/linear.ts'

export type ExposurePoint={time:number;bodies:Record<string,{p:V;q:Q}>;extra:Values}
export type Interval={time:number;duration:number;samples:ExposurePoint[];order:number[];segments:number;maxAngle:number;integrated:number}
export type ExposureJob={op:'expose';recipe:Recipe;count:number;seconds:number;target:Pick<Frame,'time'|'extra'|'bodies'>}
export type ExposureResult={interval?:Interval;ms:number;error?:string}

const scenes=new Set(['drop','projectile','elastic','stack','incline','rotor','wall','double','spring','pendulum','gears','uav','takeoff','landing','prop','clearance'])
export function canSample(scene:string){return scenes.has(scene)}

/** Integrate constant angular acceleration within the Rotor.step interval.
 * Signed angular speeds carry the direction, independent of wrap count. */
export function shaftAngle(start:number,w0:number,w1:number,h:number,s:number){
 return start+s*(w0+.5*(w1-w0)*(s/h))
}

function orderIndices(n:number){
 // Separate prime base from aperture and pixel locations. Each time bin
 // occurs once. The first progressive samples span the shutter interval.
 function reverse(k:number){
  let value=0,b=1
  while(k>0){value+=(b/=11)*(k%11);k=Math.floor(k/11)}
  return value
 }
 const ranked=Array.from({length:n},(_,i)=>i).sort((a,b)=>reverse(a)-reverse(b))
 const rank=Array<number>(n)
 ranked.forEach((k,i)=>rank[k]=i)
 return rank
}

/** Only accepted inputs are fixed-step lab recordings. Replaying the
 * original controls in a separate Lab leaves both live and archived data
 * untouched. The observer is installed only over the exposed interval. */
export function expose(def:Experiment,job:ExposureJob):Interval{
 const {recipe:r,seconds,count:n,target}=job
 if(!canSample(def.id)||def.id!==r.scene||r.project||r.tick<1||!Number.isInteger(r.tick)||
    !(seconds>0&&seconds<=.25)||!Number.isInteger(n)||n<1||n>1024||r.tick>Math.ceil(def.duration*r.hz))
  throw Error('当前记录不支持此曝光')
 const h=1/r.hz,end=r.tick*h,duration=Math.min(seconds,end)
 const start=Math.max(0,r.tick-Math.ceil(duration*r.hz))
 const early=r.actions.filter(a=>a.tick<=start)
 const l=Lab.restore(def,{...r,tick:start,actions:early})
 const samples:ExposurePoint[]=Array.from({length:n},(_,i)=>({
  time:end-duration*(1-(i+.5)/n),bodies:{},extra:{}
 }))
 const world=l.w,rotors=l.rig.shafts??[]
 let first=0,limit=0,segments=0,observed=0,maxAngle=0
 let before=l.frame()
 const dynamic=world.bodies.filter(b=>b.invMass).length
 const lastSample=new Map<string,number>()
 let lastStamp=-Infinity,pad:Values|undefined
 world.onDrift=(id,t,dt,p,q,v,w,a)=>{
  segments++
  if(def.id==='landing'&&t!==lastStamp){
   // Deformation available to the solver at this actual contact substep.
   pad=l.rig.extra?.()
   lastStamp=t
  }
  let i=Math.max(first,lastSample.get(id)??first)
  for(;i<limit&&samples[i].time<t+dt-1.e-13;i++){
   const sample=samples[i]
   if(sample.time<t-1.e-9||sample.bodies[id])throw Error('运动区间不连续')
   const z=Math.max(0,Math.min(dt,sample.time-t)),linear=plus(p,v,z)
   // Symmetric partial kick for free motion. Constrained motion has
   // already received its full impulse or midpoint velocity.
   sample.bodies[id]={p:a?plus(linear,a,.5*z*(z-dt)):linear,
    q:w?qnorm(mul(expQ(w,z),q)):q}
   if(pad)sample.extra=pad
   observed++
  }
  lastSample.set(id,i)
 }
 let j=early.length
 while(world.tick<r.tick){
  const tick=world.tick
  limit=first
  while(limit<n&&samples[limit].time<(tick+1)*h-1.e-13)limit++
  l.step()
  const after=l.frame()
  const shafts=rotors.map(({angle,rpm,hand})=>{
   const c=hand*Math.PI/30,w0=before.values[rpm]*c,w1=after.values[rpm]*c
   const z=before.extra[angle]
   const err=shaftAngle(z,w0,w1,h,h)-after.extra[angle]
   if(!(Math.abs(Math.atan2(Math.sin(err),Math.cos(err)))<1e-8))throw Error('旋翼角度与电机积分不一致')
   maxAngle=Math.max(maxAngle,Math.abs(w0),Math.abs(w1))
   return {angle,z,w0,w1}
  })
  for(let i=first;i<limit;i++){
   const sample=samples[i],s=Math.max(0,Math.min(h,sample.time-tick*h))
   const extra=sample.extra={...before.extra,...sample.extra}
   for(const {angle,z,w0,w1} of shafts)extra[angle]=shaftAngle(z,w0,w1,h,s)
   for(const b of world.bodies)if(!b.invMass)sample.bodies[b.id]={p:b.p,q:b.q}
  }
  first=limit
  const k=j
  while(j<r.actions.length&&r.actions[j].tick===world.tick)l.apply(r.actions[j++])
  before=j===k?after:l.frame()
 }
 if(j!==r.actions.length||limit!==n||observed!==n*dynamic)throw Error('曝光采样不完整')
 if(Math.abs(before.time-target.time)>1.e-10||JSON.stringify(before.bodies)!==JSON.stringify(target.bodies)||
    JSON.stringify(before.extra)!==JSON.stringify(target.extra))
  throw Error('复算末态与当前记录不一致，已停止成像')
 return {time:before.time,duration,samples,order:orderIndices(n),segments,maxAngle:maxAngle*duration/n,integrated:r.tick-start}
}
