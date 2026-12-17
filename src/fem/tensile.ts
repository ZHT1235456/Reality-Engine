import {PhaseField} from '../damage/phasefield.ts'
import {Tetrahedra,regularBox} from './tetra.ts'
import {vec} from '../math/sparse.ts'

/** Synthetic coupon with a local toughness contrast. Units are SI. Axial displacement
 * imposed at both ends with slip on end faces. Orthogonal symmetry planes prevent drift. */
export class FractureCoupon{
 length=.06;width=.004
 solid:Tetrahedra;model:PhaseField
 right:number[]=[]
 fixed=new Map<number,number>()
 extension=0;load=0;peak=0;work=0
 result:ReturnType<PhaseField['step']>
 constructor(nx=16,notch=.026,weak=40,gc=120,ell=.006,E=2e9){
  const solid=this.solid=new Tetrahedra(regularBox([this.length,this.width,this.width],[nx,1,1]),1200)
  const toughness=Float64Array.from(solid.elements,e=>{
   const x=e.nodes.reduce((z,i)=>z+solid.mesh.nodes[i][0],0)/4
   return Math.abs(x-notch)<.003?weak:gc
  })
  this.model=new PhaseField(solid,{E,nu:0},ell,toughness)
  solid.mesh.nodes.forEach(([x,y,z],i)=>{
   if(x===0)this.fixed.set(3*i,0)
   else if(Math.abs(x-this.length)<1e-10)this.right.push(3*i)
   if(y===0)this.fixed.set(3*i+1,0)
   if(z===0)this.fixed.set(3*i+2,0)
  })
  if(!this.right.length)throw Error('Right end missing')
  this.result=this.solve(0)
 }
 solve(extension:number){
  for(const i of this.right)this.fixed.set(i,extension)
  const r=this.model.step(vec(this.solid.size),this.fixed)
  const load=this.right.reduce((s,i)=>s+r.reactions[i],0)
  this.work+=.5*(load+this.load)*(extension-this.extension)
  this.extension=extension;this.load=load;this.peak=Math.max(this.peak,load)
  this.result=r
  return r
 }
 get critical(){
  const d=this.model.d,value=Math.max(...d)
  const location=this.solid.mesh.nodes[d.indexOf(value)][0]
  return {value,location}
 }
}
