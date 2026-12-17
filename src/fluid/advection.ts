import type {MAC} from './mac.ts'
import type {Vec} from '../math/sparse.ts'
import {clamp} from '../math/linear.ts'

/** Compatible staggered interpolation. The normal component uses a quadratic
 * cardinal B-spline and the tangential components use linear hats. Taking the
 * derivative replaces the quadratic by a difference of hats. Consequently the
 * continuous divergence is the hat interpolant of discrete cell divergence. */
export function velocityAt(m:MAC,x:number,y:number,z:number,out:Vec,at=0){
 const {first,pitch:[,sy,sz],spec:{lo},dim,dx,nx,ny,nz}=m
 const X=clamp((x-lo[0])/dx,0,nx),Y=clamp((y-lo[1])/dx,0,ny),Z=dim===3?clamp((z-lo[2])/dx,0,nz):.5
 const i=Math.floor(X-.5),j=Math.floor(Y-.5),k=Math.floor(Z-.5)
 const a=X-i-.5,b=Y-j-.5,c=Z-k-.5
 const o=first+i+sy*j+sz*k
 for(let d=0;d<dim;d++){
  const v=m.v[d],s=m.pitch[d],A=d===0?sy:1,B=d===2?sy:sz
  const l=d===0?b:a,r=d===2?b:c
  const f=d===0?a:d===1?b:c
  let sum=0
  for(let u=0;u<(dim===3?2:1);u++)for(let t=0;t<2;t++){
   const q=o+t*A+u*B
   const w=(t?l:1-l)*(u?r:1-r)
   sum+=w*(v[q]*.5*(1-f)**2+v[q+s]*(.75-(f-.5)**2)+v[q+2*s]*.5*f*f)
  }
  out[at+d]=sum
 }
 if(dim===2)out[at+2]=0
}
export function midpoint(m:MAC,x:Vec,h:number,U:Vec){
 for(let i=0;i<x.length;i+=3){
  const a=x[i],b=x[i+1],c=x[i+2]
  velocityAt(m,a,b,c,U,i)
  velocityAt(m,a+.5*h*U[i],b+.5*h*U[i+1],c+.5*h*U[i+2],U,i)
 }
}
