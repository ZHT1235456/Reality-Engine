import {faces,MAC,AIR,WALL,type Faces} from './mac.ts'
import {vec,type Vec} from '../math/sparse.ts'
import {clamp} from '../math/linear.ts'

/** Smoothed volume-fraction normals, curvature and free-boundary pressure.
 * The normal points from liquid to gas. The pressure jump is imposed on
 * exactly the same stencil used for pressure projection. */
export class SurfaceStress{
 m:MAC;normal:Faces;level:Vec;scratch:Vec;kappa:Vec
 constructor(grid:MAC){
  this.m=grid
  this.normal=faces(grid.n);this.level=vec(grid.n);this.scratch=vec(grid.n);this.kappa=vec(grid.n)
 }
 curvature(fill:Vec,passes=2){
  const {m,normal,kappa}=this,{cells,kind,pitch,dim,dx}=m
  let a=this.level,b=this.scratch
  for(const i of cells)a[i]=clamp(fill[i],0,1)
  for(let j=0;j<passes;j++)for(let d=0;d<dim;d++){
   const h=pitch[d]
   for(const i of cells)b[i]=.25*((kind[i-h]===WALL?a[i]:a[i-h])+2*a[i]+(kind[i+h]===WALL?a[i]:a[i+h]))
   const c=a;a=b;b=c
  }
  for(const i of cells){
   let sum=1e-16
   for(let d=0;d<dim;d++){
    const h=pitch[d]
    const r=(kind[i-h]===WALL?a[i]:a[i-h])-(kind[i+h]===WALL?a[i]:a[i+h])
    normal[d][i]=r;sum+=r*r
   }
   const length=Math.sqrt(sum)
   for(let d=0;d<dim;d++)normal[d][i]/=length
  }
  for(const i of cells){
   let k=0
   for(let d=0;d<dim;d++){
    const h=pitch[d],n=normal[d]
    k+=((kind[i+h]===WALL?-n[i]:n[i+h])-(kind[i-h]===WALL?-n[i]:n[i-h]))*.5
   }
   kappa[i]=clamp(k,-2,2)/dx
  }
  return kappa
 }
 setBoundary(sigma:number,kappa:Vec=this.kappa){
  const m=this.m,bc=m.jump??=faces(m.n),{kind}=m
  m.forFaces((d,i,low,high)=>{
   if(kind[low]!==AIR&&kind[high]!==AIR)return
   const a=kind[low]===AIR?high:low,b=a===low?high:low
   const alpha=1/m.weight(a,b)
   bc[d][i]=sigma*((1-alpha)*kappa[a]+alpha*kappa[b])
  })
 }
}
