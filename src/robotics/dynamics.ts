import {Factor,denseProduct} from '../math/dense.ts'
import {norm,scale,zero,type V} from '../math/linear.ts'
import {axpy,inner,vec,type Vec} from '../math/sparse.ts'
import {FloatingTree,advanceConfiguration,pointVelocity,type ArticulatedState,type SystemPose} from '../multibody/floating.ts'
import {Actuator,type JointSpec} from './actuator.ts'
import {contactBlock,measureSupport,sites,type FootReading,type Pad} from './contact.ts'
import type {Terrain} from '../environment/terrain.ts'

export type Anatomy={tree:FloatingTree;pads:Pad[];joints:JointSpec[];initial:ArticulatedState}
export type WrenchAt={link:number;point:V;force:V}
export type Environment={gravity:V;terrain:Terrain;iterations:number;self:boolean}
/** One unilateral angular spring-dashpot. Compute the response column only
 * after contact, including a limit hit triggered by another contact impulse. */
function limitRow(A:Factor,index:number,sign:number,gap:number,k:number,c:number,h:number){
 const soft=1/(h*(c+h*k)),bias=gap>=0?gap/h:k*gap/(c+h*k)
 let impulse=0,response:Vec|undefined
 return {
  solve(u:Vec){
   const v=sign*u[index]
   if(!impulse&&v+bias>=0)return
   if(!response){
    const e=vec(u.length);e[index]=sign;response=A.solve(e)
   }
   const next=Math.max(0,impulse-(v+bias+soft*impulse)/(sign*response[index]+soft))
   axpy(u,next-impulse,response);impulse=next
  },
  energy(u:Vec){
   const v=sign*u[index],d0=Math.max(0,-gap),d1=Math.max(0,-gap-h*v)
   if(!impulse)return {loss:.5*k*Math.max(0,d0*d0-d1*d1),discrete:0}
   return {loss:c*(d1-d0)**2/h,discrete:.5*k*(d1-d0)**2+impulse*Math.max(0,gap)/h}
  }
 }
}
export class Articulated{
 tree:FloatingTree;motors:Actuator[];pads:Pad[];s:ArticulatedState;k:SystemPose;time=0
 env:Environment;factor:Factor
 feet:FootReading[]=[];support=measureSupport([])
 discrete=0;separation=0;padEnergy=0;peakPad=0;totalSlip=0;normalDissipation=0;stopLoss=0;externalWork=0;peakCompression=0
 maxResidual=0;maxShaftError=0;nonlinearIterations=0
 reactions=0;selfContacts=0;contacts=0
 constructor(anatomy:Anatomy,environment:Environment){
  const {tree,initial,joints,pads}=anatomy
  if(joints.length!==tree.n-6)throw Error('Actuator count must match joints')
  this.s=structuredClone(initial)
  this.tree=tree;this.motors=joints.map(j=>new Actuator(j));this.pads=pads
  this.env=environment;this.factor=new Factor(tree.n)
  this.motors.forEach((m,i)=>m.reset(this.s.j[i]))
  this.k=tree.pose(this.s)
  this.senseAtRest()
 }
 private stop(i:number){
  const {lo,hi}=this.motors[i].limit,q=this.s.j[i]
  const cfg=this.motors[i].spec.drive
  const k=2.6*cfg.kt*cfg.limit*cfg.gear/.044
  const c=2*.54*Math.sqrt(k*cfg.inertia*3.2)
  return {lo:lo-q,hi:hi-q,k,c}
 }
 senseAtRest(){
  const {tree,k,pads,env}=this
  const {pos,gaps,rows}=sites(tree,k,pads,env.terrain,0,env.self)
  this.padEnergy=0
  const atRest=pads.map((a,i)=>({p:pos[i],force:zero(),pressure:0,gap:gaps[i],slip:0}))
  for(const r of rows){
   const d=Math.max(0,-r.gap),f=d*r.k
   this.padEnergy+=.5*d*f
   if(!r.b)atRest[r.id]={...atRest[r.id],p:r.p,force:scale(r.n,f),pressure:f/r.a.area}
  }
  this.feet=atRest
  this.support=measureSupport(this.feet)
 }
 /** Generalized impulse at a material point. There is no state projection. */
 kick(link:number,p:V,impulse:V){
  const {tree,k,factor}=this
  const rhs=tree.row(k,link,p,impulse)
  const before=tree.diagnostics(k,this.env.gravity)
  const u=axpy(this.s.u.slice(),1,factor.factor(tree.matrix(k)).solve(rhs))
  const next=tree.pose({...this.s,u})
  const work=tree.diagnostics(next,this.env.gravity).kinetic-before.kinetic
  if(!Number.isFinite(work))throw Error('Impulse energy outside numeric range')
  this.s.u=u;this.k=next
  this.externalWork+=work
  return work
 }
 diagnostics(){
  const d=this.tree.diagnostics(this.k,this.env.gravity)
  let loss=0,stored=0,work=0,bus=0,heat=0,stop=0,plastic=0,numerical=this.discrete
  this.motors.forEach((m,i)=>{
   loss+=m.loss;numerical+=m.discrete;stored+=m.energy(this.s.j[i]);work+=m.work;bus+=m.bus;heat+=m.heat;plastic+=m.dissipated
   const {lo,hi,k}=this.stop(i)
   stop+=.5*k*Math.max(0,lo,-hi)**2
  })
  const all=d.total+stored+stop+this.padEnergy
  const ledger=all+loss+this.stopLoss+this.totalSlip+this.normalDissipation+this.separation-work-this.externalWork
  return {...d,total:all,pad:this.padEnergy,work,loss,stored,stop,bus,heat,plastic,ledger,numerical}
 }
 /** Backward elastic and viscous loads, semi-implicit rigid motion. Each trial
  * solves a dense 6+n SPD problem before applying unilateral constraint impulses. */
 step(h:number,commands:ArrayLike<number>,external:WrenchAt[]=[]){
  const {tree,s,motors,env,k,factor,pads}=this,n=tree.n
  if(!(h>0&&commands.length===n-6))throw Error('Invalid articulated step')
  const M=tree.matrix(k),bias=tree.inverse(k,env.gravity),rhs=bias.map(x=>-h*x)
  for(const {link,point,force} of external)tree.row(k,link,point,force,rhs,h)
  const {rows,pos,gaps}=sites(tree,k,pads,env.terrain,h,env.self)
  const stops=motors.map((m,i)=>{m.prepare(h,commands[i]);return this.stop(i)})
  const twists=motors.map((m,i)=>m.theta-s.j[i])
  let limits:ReturnType<typeof limitRow>[]=[]
  let u:Vec=vec(n),blocks:ReturnType<typeof contactBlock>[]=[]
  const maxIt=6
  for(let it=0;it<maxIt;it++){
   const A=M.slice(),r=rhs.slice()
   for(let i=0;i<motors.length;i++){
    const {drive,dragToLink}=motors[i].linearize(s.j[i],twists[i])
    const j=i+6
    r[j]+=h*(drive-dragToLink*s.u[j])
    A[j*n+j]+=h*dragToLink
   }
   factor.factor(A);factor.solve(r,u);axpy(u,1,s.u)
   limits=[]
   stops.forEach(({lo,hi,k,c},i)=>{
    limits.push(limitRow(factor,i+6,1,-lo,k,c,h),limitRow(factor,i+6,-1,hi,k,c,h))
   })
   blocks=rows.map(r=>contactBlock(tree,k,r,factor,h))
   for(let i=0;i<env.iterations;i++){
    for(let j=0;j<blocks.length;j++)blocks[i%2?blocks.length-1-j:j].solve(u)
    for(const limit of limits)limit.solve(u)
   }
   let changed=false
   for(let i=0;i<motors.length;i++){
    const {twist,error}=motors[i].trial(s.j[i],u[i+6])
    twists[i]=twist
    if(Math.abs(error)>1e-7)changed=true
   }
   this.nonlinearIterations=it+1
   if(!changed)break
  }
  const du=axpy(u.slice(),-1,s.u)
  this.discrete+=.5*inner(du,denseProduct(M,du))
  this.contacts=0;this.selfContacts=0;this.reactions=0
  this.feet=pads.map((p,i)=>({p:pos[i],gap:gaps[i],slip:0,pressure:0,force:zero()}))
  this.padEnergy=0
  for(const b of blocks){
   const z=b.read(u),r=b.site
   if(z.normal>0){
    if(r.b)this.selfContacts++;else this.contacts++
    this.reactions+=Number(r.a.foot!==undefined&&!r.b)
   }
   if(!r.b)this.feet[r.id]=z
   this.discrete+=z.discrete;this.separation+=z.unload
   this.totalSlip+=z.loss;this.normalDissipation+=z.damping
   const d=z.compression
   this.peakCompression=Math.max(this.peakCompression,Math.max(0,-r.gap))
   this.peakPad=Math.max(this.peakPad,z.normal)
   this.maxResidual=Math.max(this.maxResidual,z.residual)
   this.padEnergy+=.5*r.k*d*d
  }
  this.support=measureSupport(this.feet)
  for(let i=0;i<motors.length;i++){
   const m=motors[i],rate=u[i+6]
   this.maxShaftError=Math.max(this.maxShaftError,Math.abs(m.trial(s.j[i],rate).error))
   m.complete(s.j[i],rate)
  }
  for(const limit of limits){
   const {loss,discrete}=limit.energy(u)
   this.stopLoss+=loss;this.discrete+=discrete
  }
  const prev=k
  s.u=u;advanceConfiguration(s,u,h);this.time+=h
  this.k=tree.pose(s)
  for(const {link,point,force} of external){
   const old=pointVelocity(prev[link],point),v=pointVelocity(this.k[link],point)
   this.externalWork+=.5*h*((v[0]+old[0])*force[0]+(v[1]+old[1])*force[1]+(v[2]+old[2])*force[2])
  }
  if(!u.every(Number.isFinite)||norm(s.p)>1e5)throw Error('Articulated state failed at '+this.time.toFixed(6)+' s')
 }
}
