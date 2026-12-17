import {type V,plus,scale,X,zero,diag,rotate,clamp} from '../math/linear.ts'
import {type HullCell,bow,foreFrame} from '../models/hulls.ts'
import {type MassPart,type Collider,combine} from '../geometry/shapes.ts'
import type {AssemblyModel} from '../geometry/assembly.ts'
import type {Skin} from '../geometry/loft.ts'
import {property} from '../materials/database.ts'
import type {Body} from '../dynamics/body.ts'
import type {Constraint,Point} from '../constraints/contact.ts'
import {Compartment} from './section.ts'
import {massAffine,designPoint,type Flooding} from './flood.ts'

export const bay=bow-foreFrame
const pivot:V=[foreFrame,0,0]
export function shorten(p:V,s:number):V{return [foreFrame+(p[0]-foreFrame)*s,p[1],p[2]]}
export function compressed(skin:Skin,s:number):Skin{return {vertices:skin.vertices.map(p=>shorten(p,s)),faces:skin.faces}}
export function crushLaw(thickness:number){
 const E=property('al6061','E'),sy=property('al6061','yield'),limit=property('al6061','failureStrain')
 const span=.041,width=.115
 // Equivalent flexural strips with a plastic hinge at either end.
 // Effective dimensions and post-yield stiffness are design assumptions.
 const k=E*width*thickness**3/span**3
 const yieldForce=.5*sy*width*thickness**2/span
 const hardening=.017*k,maxPlastic=.42*bay
 const tear=span*Math.sqrt((1+limit)**2-1)
 return {k,yieldForce,hardening,maxPlastic,tear,width}
}
export function compression(law:ReturnType<typeof crushLaw>,p:number,d:number){
 const {k,yieldForce:y,hardening:H,maxPlastic}=law
 const a=clamp((k*d-y)/(k+H),p,maxPlastic)
 const force=k*Math.max(0,d-a)
 const plasticWork=(a-p)*y,hardening=.5*H*(a*a-p*p)
 const tangent=d<=p?0:a>p&&a<maxPlastic?k*H/(k+H):k
 return {force,plastic:a,tangent,plasticWork,hardening}
}
/** Unilateral bow-to-quay contact with a backward-Euler elastoplastic
 * return map in the global contact solve. Normal crushing only. */
export class BowContact implements Constraint{
 bodies:Body[];b:Body;cell:HullCell;flood:Flooding;wall:number;law:ReturnType<typeof crushLaw>
 plastic=0;work=0;hardening=0;peak=0;load=0;impulse=0;elastic=0;area=0
 at=zero();gap=0;c=0;h=0;inv=0;j=0;tag:string;support:V[];duration=0
 constructor(b:Body,cell:HullCell,flood:Flooding,wall:number,thickness:number){
  this.b=b;this.bodies=[b];this.cell=cell;this.flood=flood;this.wall=wall;this.law=crushLaw(thickness)
  this.tag=cell.colliders[0].tag
  this.support=cell.outer.vertices.filter(p=>p[0]===bow)
 }
 captures(p:Point){
  if(p.a.id!=='quay'&&p.b.id!=='quay'||(p.tagA!==this.tag&&p.tagB!==this.tag))return false
  return rotate(this.b.q,X)[0]>.7&&Math.abs(p.n[0])>.985
 }
 prepare(h:number){
  const b=this.b
  this.h=h;this.j=0;this.c=rotate(b.q,X)[0]
  this.gap=-Infinity
  if(this.c<=.7)return
  const center=this.flood.props.center
  let support=this.support[0],d=-Infinity
  for(const v of this.support){
   const u=designPoint(b,center,v)[0]-this.wall
   if(u>d){d=u;support=v}
  }
  if(d-this.plastic*this.c< -.065)return
  this.gap=d
  this.at=designPoint(b,center,plus(support,X,-d/this.c))
  this.inv=b.contactResponse(this.at,X)
 }
 solve(){
  if(!Number.isFinite(this.gap))return
  // Coupling ds/dx = 1/c is used in both velocity and force directions.
  const free=this.gap+this.h*(this.b.velocityAt(this.at)[0]+this.j*this.inv)
  const d=free/this.c
  const {plastic:p,law:{k,hardening:H,yieldForce:y,maxPlastic}}=this
  if(!this.j&&d<=p)return
  const r=this.h*this.inv/this.c,g=this.h/this.c
  let J=g*k*(d-p)/(1+g*k*r)
  if(J>g*(y+H*p)){
   J=g*k*(y+H*d)/(k+H+g*k*H*r)
   if(k*(d-r*J)>y+(k+H)*maxPlastic)J=g*k*(d-maxPlastic)/(1+g*k*r)
  }
  J=Math.max(0,J)
  this.b.contactImpulse(scale(X,this.j-J),this.at)
  this.j=J
 }
 complete(h:number){
  this.load=this.j/h;this.peak=Math.max(this.peak,this.load)
  this.impulse+=this.j;this.elastic=0
  if(!this.j)return
  this.duration+=h
  const s=(this.gap+h*this.b.velocityAt(this.at)[0])/this.c
  const a=compression(this.law,this.plastic,s)
  this.plastic=a.plastic;this.work+=a.plasticWork;this.hardening+=a.hardening
  this.elastic=Math.max(0,s-this.plastic)
  this.area=clamp(.9*this.law.width*(this.plastic-this.law.tear),0,.0023)
 }
}
/** Affine permanent shortening of one watertight bay at constant shell
 * mass. Design dimensions remain immutable for replay and CAD overlays. */
export class CrushZones{
 contacts:BowContact[];model:AssemblyModel;source:HullCell[]
 rest:MassPart;tips:MassPart[];flood:Flooding;s=[1,1];b:Body
 constructor(b:Body,model:AssemblyModel,flood:Flooding,wall:number,thickness:number){
  this.b=b;this.model=model;this.flood=flood
  const cells=flood.chambers.filter(v=>v.cell.zone===2).map(v=>v.cell)
  this.source=cells.map(cell=>({...cell}))
  this.contacts=cells.map(c=>new BowContact(b,c,flood,wall,thickness))
  this.tips=cells.map(c=>combine(model.parts.filter(p=>p.group===c.name).map(p=>p.props)))
  this.rest=combine(model.parts.filter(p=>!cells.some(c=>p.group===c.name)).map(p=>p.props))
 }
 update(){
  let changed=false
  for(const [i,c] of this.contacts.entries()){
   const s=1-c.plastic/bay
   if(this.s[i]===s)continue
   changed=true;this.s[i]=s
   const src=this.source[i],tip=c.cell
   tip.outer=compressed(src.outer,s)
   tip.cavity=new Compartment(compressed(src.cavity.mesh,s))
   tip.opening=shorten(src.opening,s)
   tip.max=tip.opening[0]
   this.b.colliders.forEach((out:Collider,k)=>{
    const v=this.model.colliders[k]
    if(v.tag===c.tag&&v.shape.kind==='hull')out.shape={kind:'hull',...compressed(v.shape,s)}
   })
   const chamber=this.flood.chambers.find(z=>z.cell===tip)!
   chamber.area=Math.max(chamber.area,c.area)
  }
  if(changed)this.flood.dry=combine([this.rest,...this.tips.map((p,i)=>massAffine(p,diag(this.s[i],1,1),pivot))])
  return changed
 }
}
