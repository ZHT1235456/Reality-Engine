import {add,sub,scale,plus,unit,norm,dot,clamp,fromTo,logQ,mul,conj,rotate,expQ,Y,zero,mv,type V,type M} from '../math/linear.ts'
import {solve} from '../math/integrate.ts'
import {gnssPredict,type Navigation} from '../sensors/sample.ts'
import {propeller,rpmForThrust} from '../aero/propeller.ts'
export class PID{
 kp:number;ki:number;kd:number;limit:number;i=0;last?:number
 constructor(kp:number,ki:number,kd:number,limit=Infinity){this.kp=kp;this.ki=ki;this.kd=kd;this.limit=limit}
 step(e:number,h:number,derivative?:number){
  const d=derivative??(e-(this.last??e))/h;this.last=e
  const u=this.kp*e+this.ki*this.i+this.kd*d
  if(Math.abs(u)<this.limit||u*e<0)this.i+=e*h
  return clamp(u,-this.limit,this.limit)
 }
}
/** Body Y up, X forward. Four full-rank rotor columns [thrust, Mx, My, Mz]. */
export class FlightComputer{
 mass:number;inertia:M;allocation:number[][];positions:V[];compensateGround=false
 integral=zero();targets=[0,0,0,0];setpoint:V;yaw=0;requested=zero()
 constructor(mass:number,inertia:M,positions:V[],hands:number[],goal:V){
  this.mass=mass;this.inertia=inertia;this.setpoint=goal;this.positions=positions
  const nominal=propeller(480,1.225),ratio=nominal.torque/nominal.thrust
  this.allocation=[hands.map(()=>1),positions.map(p=>-p[2]),hands.map(s=>-s*ratio),positions.map(p=>p[0])]
 }
 mix(thrust:number,torque:V,rho:number,heights?:number[]){
  const forces=solve(this.allocation,[thrust,...torque])
  return forces.map((f,j)=>rpmForThrust(Math.max(0,f),rho,heights?.[j]))
 }
 update(t:number,h:number,state:Navigation|undefined,g:number,rho:number){
  if(!state)return this.targets
  const p=gnssPredict(state,t),error=sub(this.setpoint,p),v=state.v
  // Separate integrator action near the setpoint from large commanded steps.
  this.integral=this.integral.map((a,i)=>clamp(a+(Math.abs(error[i])<(i===1?.10:.22)||a*error[i]<0?h*error[i]:0),-.8,.8)) as V
  const xy=add(plus(scale(error,3.4),v,-2.85),scale(this.integral,.92))
  const planar:V=[xy[0],0,xy[2]],flat=scale(planar,Math.min(1,4/(norm(planar)||1)))
  const lift=clamp(g+6.2*error[1]-4.1*v[1]+1.6*this.integral[1],.32*g,1.62*g)
  const acc=plus(flat,Y,lift)
  const target=mul(fromTo(Y,unit(acc,Y)),expQ(Y,this.yaw))
  const angle=logQ(mul(conj(state.q),target))
  const w=state.w
  const alpha:V=[120*angle[0]-19*w[0],26*angle[1]-7*w[1],120*angle[2]-19*w[2]]
  this.requested=mv(this.inertia,alpha)
  const thrust=this.mass*clamp(dot(acc,rotate(state.q,Y)),.36*g,1.65*g)
  // Heights are reconstructed from navigation and nominal rotor arms.
  const heights=this.compensateGround?this.positions.map(x=>p[1]+rotate(state.q,x)[1]):undefined
  this.targets=this.mix(thrust,this.requested,rho,heights)
  return this.targets
 }
}
