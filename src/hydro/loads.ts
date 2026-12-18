import {type M,type V,zero,dot,add,sub,plus,cross,unit,scale,norm,diag,madd,mv,inverse,mm,transform,
      unrotate,rotate,X,Y,Z,clamp,expQ} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
import type {MassPart} from '../geometry/shapes.ts'
import type {HullCell} from '../models/hulls.ts'
import {sideZ} from '../models/hulls.ts'
import {motorPosition,motorHand,rudderArea,rudderPivot} from '../models/vessel.ts'
import {immersed,pressureLoad,wetTriangles,type Cut} from './section.ts'
import {type Incident,type Patch,type Wake} from './sea.ts'
import {waterNormal,planeLevel,designPoint} from './flood.ts'
import type {Reaction} from './potential.ts'
import type {PropellerWash} from './wash.ts'
import {Thruster,diskFraction,diameter} from './propulsion.ts'

export function frictionCoefficient(re:number){
 if(re<=0)return 0
 const laminar=1.328/Math.sqrt(re)
 if(re<3e5)return Math.min(.1,laminar)
 const turbulent=.075/(Math.log10(re)-2)**2
 return laminar+(turbulent-laminar)*Math.min(1,(re-3e5)/4e5)
}
export type Added={linear:M;angular:M}
export function designAdded(m:MassPart):Added{
 return {linear:diag(.035*m.mass,.46*m.mass,.65*m.mass),
 angular:diag(.42*m.inertia[0],.55*m.inertia[4],.38*m.inertia[8])}
}
/** Kirchhoff equations for a constant block-diagonal added inertia attached
 * at the mass center. Express the resulting acceleration as the equivalent
 * dry-body wrench. Return the same effective inertia for constraint impulses. */
export function addedWrench(b:Body,gravity:V,current:V,J:Added){
 const {linear:A,angular:B}=J
 const m=b.mass,q=b.q,u=unrotate(q,sub(b.v,current)),w=unrotate(q,b.w)
 const F=unrotate(q,plus(b.force,gravity,m)),N=unrotate(q,b.torque)
 const P=mv(A,u),L=mv(B,w),H=madd(b.inertia,B)
 const L1=inverse(madd(diag(m),A)),L2=inverse(H)
 const a=mv(L1,add(sub(F,cross(w,P)),mv(A,cross(w,u))))
 const alpha=mv(L2,sub(sub(N,cross(w,mv(H,w))),cross(u,P)))
 const force=scale(sub(rotate(q,a),gravity),m)
 const torque=rotate(q,add(mv(b.inertia,alpha),cross(w,mv(b.inertia,w))))
 const metric={linear:transform(L1,q),angular:transform(L2,q),angularMap:transform(mm(b.inertia,L2),q)}
 return {force,torque,metric,addedEnergy:.5*(dot(P,u)+dot(L,w)),a,alpha}
}
export type Station={cell:HullCell;cut:Cut;patch:Patch}
export function stations(b:Body,center:V,cells:HullCell[]):Station[]{
 const n=waterNormal(b.q),d=planeLevel(b,center,n)
 return cells.map(cell=>{
  const cut=immersed(cell.outer,n,d),x=designPoint(b,center,[.5*(cell.min+cell.max),.065,sideZ(cell.side)])
  const patch={p:x,volume:cut.volume,area:cut.area,flotation:cut.area?designPoint(b,center,cut.flotation):x}
  return {cell,cut,patch}
 })
}
/** Drop common compartment faces for drag. The planar end caps close
 * hydrostatic volumes but only the transom and stem are in the fluid. */
export function exterior(cell:HullCell){
 const {vertices,faces}=cell.outer,n=faces.length
 const f=faces.slice(0,n-2)
 if(!cell.zone)f.push(faces[n-2])
 if(cell.zone===2)f.push(faces[n-1])
 return {vertices,faces:f}
}
export function wetDrag(b:Body,center:V,incident:Incident,t:number,cell:HullCell,depth:number[],nu:number){
 const mesh=exterior(cell)
 let force=zero(),moment=zero(),loss=0,area=0
 const v0=unrotate(b.q,sub(b.v,incident.surface.current)),omega=unrotate(b.q,b.w)
 const rho=incident.surface.rho
 wetTriangles(mesh,depth,(a,d,e)=>{
  const N=cross(sub(d,a),sub(e,a)),A=.5*norm(N)
  if(A<1e-17)return
  const r=sub(scale(add(add(a,d),e),1/3),center)
  const n=scale(N,.5/A)
  const v=incident.active
   ?unrotate(b.q,sub(b.v,incident.velocity(b.world(r),t))):v0
  const u=add(v,cross(omega,r)),vn=dot(u,n),vt=plus(u,n,-vn),s=norm(vt)
  const cf=frictionCoefficient(1.4*s/nu)
  const f=scale(plus(scale(n,(.08+.5*.79*Math.abs(vn))*vn),vt,.5*cf*s),-rho*A)
  force=add(force,f);moment=add(moment,cross(r,f));loss-=dot(f,u);area+=A
 })
 return {force:rotate(b.q,force),torque:rotate(b.q,moment),loss,area}
}
export function sheets(b:Body,center:V,slices:Station[]){
 return slices.map(({cell,patch})=>({
  patch,mesh:{faces:exterior(cell).faces,vertices:cell.outer.vertices.map(x=>designPoint(b,center,x))}
 }))
}
export function hullLoads(b:Body,center:V,slices:Station[],incident:Incident,wake:Wake,t:number,nu:number,panels?:Reaction[]){
 const {rho,g}=incident.surface,rg=rho*g,q=b.q
 let pressure=zero(),resistance=zero(),dragPower=0,wet=0,wavePower=0,feedback=zero()
 const zones=slices.map(({cell,cut,patch},j)=>{
  const skin=cell.outer,n=waterNormal(b.q),d=planeLevel(b,center,n)
  const depth=skin.vertices.map(v=>incident.active?incident.head(designPoint(b,center,v),t):d-dot(n,v))
  let force:V
  if(!incident.active){
   force=scale(Y,cut.volume*rg)
   b.applyForce(force,designPoint(b,center,cut.center))
  }else{
   const r=pressureLoad(skin,depth,rg,center)
   force=rotate(q,r.force)
   b.applyForce(force);b.applyTorque(rotate(q,r.torque))
  }
  pressure=add(pressure,force)
  const drag=wetDrag(b,center,incident,t,cell,depth,nu)
  b.applyForce(drag.force);b.applyTorque(drag.torque)
  dragPower+=drag.loss;resistance=add(resistance,drag.force);wet+=drag.area
  let load:V
  if(panels){
   const w=panels[j]
   load=w.force;b.applyForce(load);b.applyTorque(w.torque)
   wavePower+=dot(w.force,sub(b.v,incident.surface.current))+dot(w.torque,b.w)
  }else{
   const wave=wake.load(patch)
   b.applyForce(wave.side,patch.p);b.applyForce(wave.lift,patch.flotation)
   load=add(wave.side,wave.lift)
   wavePower+=dot(wave.side,sub(b.velocityAt(patch.p),incident.surface.current))+dot(wave.lift,b.velocityAt(patch.flotation))
  }
  feedback=add(feedback,load)
  return {depth,pressure:force,drag:drag.force,feedback:load}
 })
 return {pressure,resistance,dragPower,wet,wavePower,feedback,zones}
}
export function rudderForce(velocity:V,normal:V,area:number,rho:number){
 const n=unit(normal),vn=dot(velocity,n),speed=norm(velocity)
 // Odd, bounded cross-flow law with positive work loss in the inflow frame.
 const slope=3.45/Math.sqrt(1+(2.35*vn/Math.max(1e-10,speed))**2)
 return scale(plus(scale(n,slope*vn),velocity,.016),-.5*rho*area*speed)
}
export class Drives{
 motors=[new Thruster(),new Thruster()]
 rudder=0;duty=[0,0];sideForce=[0,0];appendageDrag=0;servoWork=0
 active=[true,true]
 get energy(){return this.motors[0].energy+this.motors[1].energy+this.servoWork}
 get power(){return this.motors[0].power+this.motors[1].power}
 get thrust(){return this.motors[0].thrust+this.motors[1].thrust}
 step(h:number,b:Body,center:V,incident:Incident,wake:Wake,t:number,angle:number,voltage:number,wash?:PropellerWash){
  const {rho}=incident.surface,q=b.q,forward=rotate(q,X)
  this.appendageDrag=0
  const delta=clamp((angle-this.rudder)*(1-Math.exp(-h/.12)),-h*2.65,h*2.65)
  this.rudder+=delta
  const qr=expQ(Y,this.rudder),normal=rotate(q,rotate(qr,Z)),ax=rotate(q,Y)
  for(const i of [0,1]){
   const m=this.motors[i],p=designPoint(b,center,motorPosition(i))
   const u=sub(b.velocityAt(p),incident.velocity(p,t)),v=dot(forward,u)
   const depth=incident.head(p,t)+wake.sample(p,true).eta
   const wet=diskFraction(depth,Math.max(1e-6,.5*diameter*Math.sqrt(Math.max(0,1-forward[1]**2))))
   m.step(h,this.active[i]?this.duty[i]:0,voltage,rho,wet,v)
   wash?.release(i,t,h,p,depth,forward,m.thrust,m.jet,wet)
   b.applyForce(scale(forward,m.thrust),p)
   b.applyTorque(scale(add(scale(forward,m.drive),scale(cross(b.w,forward),m.inertia*m.omega)),-motorHand(i)))
   const drag=scale(plus(scale(u,.007),forward,-.0059*v),-.5*rho*wet*norm(u))
   b.applyForce(drag,p);this.appendageDrag-=dot(drag,forward)
   const r=designPoint(b,center,rudderPivot(i)),l=rotate(q,rotate(qr,[-.024,-.024,0]))
   const x=add(r,l),flow=plus(sub(b.velocityAt(x),incident.velocity(x,t)),forward,.73*Math.max(0,m.jet))
   const extent=.124*Math.abs(ax[1])+.07*Math.abs(rotate(q,rotate(qr,X))[1])
   const area=rudderArea*clamp(.5+(incident.head(x,t)+wake.sample(x,true).eta)/Math.max(.0001,extent),0,1)
   const f=rudderForce(flow,normal,area,rho)
   this.sideForce[i]=dot(f,normal)
   b.applyForce(f,x)
   this.servoWork+=Math.abs(dot(cross(l,f),ax)*delta)/.55
  }
 }
}
