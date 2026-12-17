import {blockModes} from '../math/modes.ts'
import {Beam,Newmark,rectangle,type Section} from './beam.ts'
import {SparseBuilder,seq,type CSR,vec,axpy,type Vec,cholesky,inner} from '../math/sparse.ts'

export type Flexure={length:number;elements:number;section:Section;mass:number;inertia?:number;mount?:number}
export type BranchDesign={primary:Flexure;twin?:Flexure;junction?:number;mountK?:number}
export function steelRig(twin=true,E=210e9,n=12):BranchDesign{
 return {primary:{length:.380,elements:n,section:rectangle(.050,.005,E,7850),mass:2.19},
  twin:twin?{length:.25,elements:n,section:rectangle(.032,.002,E,7850),mass:.34}:undefined}
}
/** Translation-compatible symmetric flexure pair attached at 90 degrees to
 * the primary cantilever. The side arms share coordinates and each retains
 * all of its bending and consistent inertia. The pair's two torques about X
 * cancel on the trunk in the symmetric subspace. */
export class BranchedBeam{
 readonly joint:number;readonly atJoint:Vec;readonly connector?:number
 readonly main:Beam;readonly pair?:Beam;readonly size:number;readonly hub:number
 readonly K:CSR;readonly M:CSR;readonly trunk:number[];readonly side:number[]
 constructor(spec:BranchDesign){
  function beam(d:Flexure){
   if(!(d.mass>=0&&(d.inertia??0)>=0))throw Error('Invalid attachment')
   const b=new Beam(d.length,d.elements,d.section)
   const {shape,slope,i}=b.at(d.mount??d.length),m=new SparseBuilder(b.size).plus(b.M)
   for(let r=0;r<4;r++)for(let c=0;c<4;c++){
    m.add(2*i+r,2*i+c,d.mass*shape[r]*shape[c]+(d.inertia??0)*slope[r]*slope[c])
   }
   b.M=m.build()
   return b
  }
  const a=this.main=beam(spec.primary),b=this.pair=spec.twin?beam(spec.twin):undefined
  if(spec.mountK!==undefined&&!(spec.mountK>0))throw Error('Connector stiffness must be positive')
  const compliant=!!b&&spec.mountK!==undefined
  const n=this.size=a.size-2+(b?b.size-2:0)+Number(compliant)
  this.joint=spec.junction??a.L
  if(compliant)this.connector=n-1
  this.atJoint=vec(n);this.atJoint.set(a.reduce(a.pointLoad(1,this.joint)))
  this.trunk=seq(a.size).map(i=>i<2?-1:i-2)
  this.hub=this.trunk[a.size-2]
  this.side=b?seq(b.size).map(i=>i===0?this.hub:i===1?-1:i+a.size-4):[]
  const connection=this.atJoint.slice()
  if(compliant){connection.fill(0);connection[n-1]=1}
  const jt: [number,number][]=seq(n).filter(i=>connection[i]!==0).map(i=>[i,connection[i]])
  const rows=(dof:number[],i:number,side:boolean):[number,number][]=>
   side&&i===0?jt:dof[i]>=0?[[dof[i],1]]:[]
  const assemble=(key:'M'|'K')=>{
   const out=new SparseBuilder(n)
   const add=(span:Beam,map:number[],multiplicity:number)=>{
    span[key].each((i,j,v)=>{
     for(const [r,p] of rows(map,i,span===b))for(const [c,q] of rows(map,j,span===b))out.add(r,c,p*q*v*multiplicity)
    })
   }
   add(a,this.trunk,1)
   if(b)add(b,this.side,2)
   if(compliant&&key==='K'){
    const slip=axpy(this.atJoint.slice(),-1,connection)
    for(let i=0;i<n;i++)if(slip[i])for(let j=0;j<n;j++)if(slip[j])out.add(i,j,spec.mountK!*(slip[i]*slip[j]))
   }
   return out.build()
  }
  this.M=assemble('M');this.K=assemble('K')
 }
 modes(count:number){
  if(!Number.isInteger(count)||count<1||count>this.size)throw Error('Incompatible modal order')
  const n=Math.max(this.main.n,this.pair?.n??0)
  return blockModes(this.K,this.M,count,Math.max(1e-8,n**4*1e-13)).map(e=>({...e,hz:Math.sqrt(e.value)/(2*Math.PI)}))
 }
 gravity(g:number){
  const out=vec(this.size)
  const add=(beam:Beam,dofs:number[],copies:number)=>{
   const body=beam.M.mul(Float64Array.from(seq(beam.size),i=>i%2?0:-copies*g))
   dofs.forEach((j,i)=>{
    if(i===0&&beam===this.pair){
     if(this.connector!==undefined)out[this.connector]+=body[0]
     else axpy(out,body[0],this.atJoint)
    }else if(j>=0)out[j]+=body[i]
   })
  }
  add(this.main,this.trunk,1)
  if(this.pair)add(this.pair,this.side,2)
  return out
 }
 expand(u:Vec){
  if(u.length!==this.size)throw Error('Beam displacement mismatch')
  const span=(map:number[])=>Float64Array.from(map,i=>i<0?0:u[i])
  const trunk=span(this.trunk),side=span(this.side)
  if(side.length)side[0]=this.connector===undefined?inner(this.atJoint,u):u[this.connector]
  return {trunk,side}
 }
 unit(){
  const v=vec(this.size);v[this.hub]=1;return v
 }
 force(g:number,atHub:number){return axpy(this.gravity(g),atHub,this.unit())}
}

/** Fully assembled Newmark solution about the statically sagged state.
 * No frequency-dependent response is assigned. A force applied directly
 * at the tip is the sole external work during forced motion. */
export class BranchMotion{
 structure:BranchedBeam
 equilibrium:Vec
 linear:Newmark
 start:number;force=0;alpha:number;beta:number
 constructor(structure:BranchedBeam,h:number,zeta:number,preload:number,gravity=9.81,hz=8){
  if(!(zeta>=0&&hz>0&&Number.isFinite(h+preload+zeta+gravity+hz)))throw Error('Invalid dynamics')
  this.structure=structure
  const omega=2*Math.PI*hz
  this.alpha=zeta*omega;this.beta=zeta/omega
  const solve=cholesky(structure.K)
  this.equilibrium=solve(structure.gravity(gravity))
  this.linear=new Newmark(structure.M,structure.K,h,this.alpha,this.beta)
  this.linear.reset(solve(structure.force(0,preload)))
  this.start=this.linear.energy()
 }
 get residual(){return this.linear.energy()+this.linear.dissipation-this.start-this.linear.work}
 get displacement(){return this.linear.u[this.structure.hub]}
 get total(){return axpy(this.equilibrium.slice(),1,this.linear.u)}
 step(force:number){
  if(!Number.isFinite(force))throw Error('Nonfinite forcing')
  const f=vec(this.structure.size)
  f[this.structure.hub]=this.force=force
  this.linear.step(f)
 }
}
