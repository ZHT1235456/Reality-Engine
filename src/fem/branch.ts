import {Beam,rectangle,type Section} from './beam.ts'
import {SparseBuilder,seq,lowestModes,type CSR,vec,axpy,type Vec} from '../math/sparse.ts'

export type Flexure={length:number;elements:number;section:Section;mass:number;inertia?:number}
export type BranchDesign={primary:Flexure;twin?:Flexure}
export function steelRig(twin=true,E=210e9,n=12):BranchDesign{
 return {primary:{length:.380,elements:n,section:rectangle(.050,.005,E,7850),mass:2.19},
  twin:twin?{length:.25,elements:n,section:rectangle(.032,.002,E,7850),mass:.34}:undefined}
}
/** Translation-compatible symmetric flexure pair attached at 90 degrees to
 * the primary cantilever. The side arms share coordinates and each retains
 * all of its bending and consistent inertia. The pair's two torques about X
 * cancel on the trunk in the symmetric subspace. */
export class BranchedBeam{
 readonly main:Beam;readonly pair?:Beam;readonly size:number;readonly hub:number
 readonly K:CSR;readonly M:CSR;readonly trunk:number[];readonly side:number[]
 constructor(spec:BranchDesign){
  function beam(d:Flexure){
   const b=new Beam(d.length,d.elements,d.section,'cantilever',d.mass)
   if(d.inertia){
    if(d.inertia<0)throw Error('Invalid attachment')
    const m=new SparseBuilder(b.size).plus(b.M)
    m.add(b.size-1,b.size-1,d.inertia);b.M=m.build()
   }
   return b
  }
  const a=this.main=beam(spec.primary),b=this.pair=spec.twin?beam(spec.twin):undefined
  const n=this.size=a.size-2+(b?b.size-2:0)
  this.trunk=seq(a.size).map(i=>i<2?-1:i-2)
  this.hub=this.trunk[a.size-2]
  this.side=b?seq(b.size).map(i=>i===0?this.hub:i===1?-1:i+a.size-4):[]
  const assemble=(key:'M'|'K')=>{
   const out=new SparseBuilder(n)
   const add=(span:Beam,map:number[],multiplicity:number)=>{
    span[key].each((i,j,v)=>{if(map[i]>=0&&map[j]>=0)out.add(map[i],map[j],v*multiplicity)})
   }
   add(a,this.trunk,1)
   if(b)add(b,this.side,2)
   return out.build()
  }
  this.M=assemble('M');this.K=assemble('K')
 }
 modes(count:number){
  if(!Number.isInteger(count)||count<1||count>this.size)throw Error('Incompatible modal order')
  const n=Math.max(this.main.n,this.pair?.n??0)
  return lowestModes(this.K,this.M,count,Math.max(1e-8,n**4*1e-13)).map(e=>({...e,hz:Math.sqrt(e.value)/(2*Math.PI)}))
 }
 gravity(g:number){
  const out=vec(this.size)
  const add=(beam:Beam,dofs:number[],copies:number)=>{
   const body=beam.M.mul(Float64Array.from(seq(beam.size),i=>i%2?0:-copies*g))
   dofs.forEach((j,i)=>{if(j>=0)out[j]+=body[i]})
  }
  add(this.main,this.trunk,1)
  if(this.pair)add(this.pair,this.side,2)
  return out
 }
 expand(u:Vec){
  if(u.length!==this.size)throw Error('Beam displacement mismatch')
  const span=(map:number[])=>Float64Array.from(map,i=>i<0?0:u[i])
  return {trunk:span(this.trunk),side:span(this.side)}
 }
 unit(){
  const v=vec(this.size);v[this.hub]=1;return v
 }
 force(g:number,atHub:number){return axpy(this.gravity(g),atHub,this.unit())}
}
