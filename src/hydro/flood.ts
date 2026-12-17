import {type M,type V,type Q,add,sub,scale,dot,cross,zero,plus,inverse,mv,diag,madd,transpose,mm,trace,
 rotate,unrotate,clamp,Y} from '../math/linear.ts'
import {type MassPart,combine,type Collider} from '../geometry/shapes.ts'
import {Body,checkInertia} from '../dynamics/body.ts'
import {slotStep} from './opening.ts'
import type {HullCell} from '../models/hulls.ts'
import {type Compartment,liquidMass,waterMoment} from './section.ts'

export type Fill=ReturnType<Compartment['fill']>
export type Flux={mass:number;p:V;velocity:V}
export type Orifice={outside:number;inside:number;area:number;surface:number;cd:number;g:number;step:number}
/** Constant upstream pressure over a step. Linearize the internal free surface
 * around its instantaneous area when the opening is submerged internally.
 * The positive quadratic root avoids flipping flow at a vanishing head. */
export function orifice(r:Orifice){
 const head=r.outside-r.inside
 if(!head||!r.area)return 0
 const b=r.step*r.area*r.cd*Math.sqrt(2*r.g)
 const c=r.inside>0&&r.surface>1e-10?b/r.surface:0
 return Math.sign(head)*2*b*Math.abs(head)/(Math.sqrt(c*c+4*Math.abs(head))+c)
}
/** Update inertial properties about the new mass center. External mass flux
 * enters at its physical port with its own inertial momentum. Internal water
 * redistribution leaves system COM, P and angular momentum about O intact. */
export function changeMass(b:Body,props:MassPart,flow:Flux[]){
 const m=props.mass
 let sum=b.mass,first=scale(b.p,b.mass),P=scale(b.v,b.mass),H=add(b.L,cross(b.p,P))
 for(const f of flow){
  sum+=f.mass;first=plus(first,f.p,f.mass)
  const dp=scale(f.velocity,f.mass)
  P=add(P,dp);H=add(H,cross(f.p,dp))
 }
 if(!(m>0&&Math.abs(m-sum)<1e-8*Math.max(1,m)))throw Error('Unbalanced mass transfer')
 checkInertia(props.inertia)
 b.mass=m;b.invMass=1/m
 b.p=scale(first,b.invMass);b.v=scale(P,b.invMass)
 b.inertia=props.inertia;b.localInv=inverse(b.inertia)
 b.L=sub(H,cross(b.p,P));b.sync()
}
export function massAffine(p:MassPart,S:M,pivot:V):MassPart{
 const C=madd(diag(.5*trace(p.inertia)),p.inertia,-1)
 const t=mm(mm(S,C),transpose(S))
 return {mass:p.mass,center:add(mv(S,sub(p.center,pivot)),pivot),inertia:madd(diag(trace(t)),t,-1)}
}
export function designPoint(b:Body,center:V,x:V){return b.world(sub(x,center))}
export function waterNormal(q:Q){return unrotate(q,Y)}
export function planeLevel(b:Body,center:V,n:V){return dot(n,center)-b.p[1]}
export const initialFill=(c:HullCell,n:V)=>c.cavity.fill(n,0)
export type Chamber={
 cell:HullCell;volume:number;water:Fill;area:number;cd:number;rate:number
}
export type Outlet={p:V;head:number;ambient:V;direction:V}
/** Vented compartments, constant fluid density, negligible sloshing delay.
 * Porosity acts on both the liquid mass and its free-surface moment. */
export class Flooding{
 chambers:Chamber[];rho:number;nu?:number;total=0;rate=0;dry:MassPart;props:MassPart
 inflow=0;outflow=0;openings=0
 constructor(cells:HullCell[],dry:MassPart,rho:number,nu?:number){
  this.nu=nu;this.rho=rho;this.props=dry;this.dry=dry
  this.chambers=cells.map(cell=>({cell,volume:0,area:0,cd:.62,water:initialFill(cell,Y),rate:0}))
 }
 capacity(i:number){const c=this.chambers[i].cell;return c.cavity.capacity*c.porosity}
 update(n:V){
  const masses=[this.dry]
  this.total=0
  for(const c of this.chambers){
   const u=c.cell.porosity
   c.water=c.cell.cavity.fill(n,c.volume/u)
   if(c.volume<=0)continue
   masses.push(liquidMass(c.water,this.rho*u));this.total+=c.volume
  }
  this.props=masses.length===1?this.dry:combine(masses)
  return this.props
 }
 freeMoment(axis:V){
  return this.chambers.reduce((a,c)=>a+c.cell.porosity*waterMoment(c.water,axis),0)
 }
 /** A positive jet speed is inward. The caller accounts for the pressure
  * across the open port and for the mass removed from exterior water. */
 step(h:number,b:Body,g:number,outlet:(c:Chamber)=>Outlet){
  const n=waterNormal(b.q),old=this.props
  const flow:Flux[]=[]
  this.rate=0;this.openings=0
  let thrust=zero(),moment=zero()
  for(let i=0;i<this.chambers.length;i++){
   const c=this.chambers[i],cell=c.cell
   c.rate=0
   const cap=this.capacity(i)
   if(!c.area&&c.volume<=cap)continue
   const {p,head,ambient,direction}=outlet(c)
   const inside=c.volume>0?c.water.level-dot(n,cell.opening):-1
   const height=Math.min(Math.sqrt(c.area),cell.zone===2?.038:.066)
   const a=slotStep({outside:head,inside,g,height:height*Math.abs(n[1]),area:c.area,cd:c.cd,nu:this.nu},h,c.water.area*cell.porosity)
   const diff=clamp(a.volume,-c.volume,cap-c.volume)
   if(Math.abs(diff)<1e-16)continue
   const vertical=Math.abs(n[1])>1e-5?scale(rotate(b.q,Y),1/n[1]):zero()
   const source=plus(p,vertical,a.flowY)
   const velocity=plus(diff>0?ambient:b.velocityAt(source),direction,-a.jet)
   this.openings++
   c.volume+=diff;c.rate=diff/h;this.rate+=c.rate
   if(diff>0)this.inflow+=diff
   else this.outflow-=diff
   flow.push({p:source,mass:this.rho*diff,velocity})
   const F=scale(direction,this.rho*g*a.pressure)
   thrust=add(thrust,F);moment=add(moment,cross(sub(plus(p,vertical,a.pressureY),b.p),F))
  }
  if(this.total||flow.length||this.dry!==old){
   this.update(n)
   if(this.props!==old)changeMass(b,this.props,flow)
  }
  return {flow,thrust,moment}
 }
}
export function outward(cell:HullCell,q:Q):V{
 const d:V=cell.zone===0?[-1,0,0]:cell.zone===1?[0,0,cell.side?1:-1]:[1,0,0]
 return rotate(q,d)
}
export function rebase(colliders:Collider[],original:Collider[],displacement:V){
 if(colliders.length!==original.length)throw Error('Collider counts differ')
 for(let j=0;j<original.length;j++)colliders[j].offset=add(original[j].offset,displacement)
}
