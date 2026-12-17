import {SymmetricBand} from '../math/band.ts'
import {mv,type M} from '../math/linear.ts'
import {inner,prescribe,SparseBuilder} from '../math/sparse.ts'
import type {Elastic} from '../materials/constitutive.ts'
import {isotropic} from '../materials/database.ts'
import type {Tetrahedra} from './tetra.ts'

/** Assemble exactly the same elastic operator as Tetrahedra.stiffness.
 * Blocks R(g_i ⊗ g_j)Rᵀ require just Rg_i and Rg_j. A narrow graph permits
 * direct factorization with no change in mesh, force, time step or precision. */
export class FastElastic{
 s:Tetrahedra;band?:SymmetricBand
 constructor(s:Tetrahedra){
  this.s=s
  let width=0
  for(const e of s.elements)width=Math.max(width,3*(Math.max(...e.nodes)-Math.min(...e.nodes))+2)
  if(width<=160&&s.size*(width+1)<4e6)this.band=new SymmetricBand(s.size,width)
 }
 solve(law:Elastic,f:ArrayLike<number>,fixed:Map<number,number>,rotation?:M[],weights?:ArrayLike<number>,stiffness=1,mass=0){
  const mat=this.band,s=this.s
  if(!mat){
   const K=s.stiffness(law,rotation,weights)
   const A=new SparseBuilder(K.n).plus(K,stiffness)
   if(mass)A.plus(s.lumpedMass(),mass)
   return prescribe(A.build(),f,fixed)
  }
  const {G,lambda}=isotropic(law.E,law.nu)
  mat.clear()
  const a=mat.values,stride=mat.stride
  if(mass)for(let i=0;i<s.size;i++)a[i*stride]=mass*s.mass[Math.floor(i/3)]
  for(let i=0;i<s.elements.length;i++){
   const el=s.elements[i],vol=el.volume*stiffness*(weights?.[i]??1)
   const grad=rotation?el.grad.map(g=>mv(rotation[i],g)):el.grad
   const mu=G*vol,la=lambda*vol
   for(let p=0;p<4;p++){
    const row=el.nodes[p]*3,u=grad[p]
    for(let q=0;q<4;q++){
     const col=el.nodes[q]*3
     if(row<col)continue
     const v=grad[q],isotropicTerm=mu*inner(el.grad[p],el.grad[q])
     for(let j=0;j<3;j++){
      const start=(row+j)*stride+row+j-col
      const end=col===row?j+1:3
      for(let k=0;k<end;k++)a[start-k]+=(j===k?isotropicTerm:0)+mu*v[j]*u[k]+la*u[j]*v[k]
     }
    }
   }
  }
  return mat.solve(f,fixed)
 }
}
