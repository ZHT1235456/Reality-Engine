import {type V} from '../math/linear.ts'
import {cutDistance,firstMoment} from './plic.ts'
import type {TwoPhase} from './mixture.ts'

/** Exact volume moments for cut cells and the conservative phase mass.
 * Gas and liquid share the cell velocity in these diagnostics. Kinetic
 * energy is evaluated on the staggered dual volumes. */
export function phaseState(s:TwoPhase){
 const {m,f,cell}=s,{cells,dx,dim}=m
 const normal=s.transport.interface.reconstruct(f)
 const position:V=[0,0,0],velocity:V=[0,0,0]
 let volume=0,front=0,level=0,speed=0,peak=-Infinity,mixed=0
 for(let j=0;j<cells.length;j++){
  const i=cells[j],w=f[i]
  if(!w)continue
  const p=m.coords(i)
  volume+=w
  const cut=w<1
  if(cut&&w>1e-8&&w<1-1e-8)mixed++
  const alpha=cut?cutDistance(Math.abs(normal[0][i]),Math.abs(normal[1][i]),Math.abs(normal[2][i]),w):0
  let v2=0
  for(let d=0;d<dim;d++){
   const n=normal[d][i]
   const moment=cut?firstMoment(w,n,Math.abs(normal[(d+1)%3][i]),Math.abs(normal[(d+2)%3][i]),alpha):.5
   position[d]+=p[d]*w+moment
   const u=.5*(m.v[d][i]+m.v[d][i+m.pitch[d]])
   velocity[d]+=u*w;v2+=u*u
   if(w>=1e-5&&d<2){
    const reach=p[d]+(cut&&n>0?Math.min(1,alpha/n):1)
    if(d===0)front=Math.max(front,reach)
    if(d===1)level=Math.max(level,reach)
   }
  }
  if(w>=.5){speed=Math.max(speed,Math.sqrt(v2));peak=Math.max(peak,m.pressure[i])}
 }
 if(!(volume>0))throw Error('Liquid phase vanished')
 for(let d=0;d<dim;d++){
  position[d]=m.spec.lo[d]+dx*position[d]/volume
  velocity[d]/=volume
 }
 const wall=s.wetted(normal)
 return {volume:volume*cell,position,velocity,front:front*dx,level:level*dx,speed,peak:Number.isFinite(peak)?peak:0,wall,mixed}
}

export function phaseField(s:TwoPhase){
 const {m,f}=s,{cells}=m,n=cells.length
 const center=new Float32Array(3*n),velocity=new Float32Array(3*n),normal=new Float64Array(3*n)
 const fraction=new Float64Array(n),pressure=new Float64Array(n),speed=new Float32Array(n),density=new Float32Array(n)
 const axes=s.transport.interface.reconstruct(f)
 for(let j=0;j<n;j++){
  const i=cells[j]
  center.set(m.center(i),3*j)
  fraction[j]=f[i];pressure[j]=m.pressure[i];density[j]=s.rho[i]
  for(let d=0;d<3;d++){
   velocity[3*j+d]=.5*(m.v[d][i]+m.v[d][i+m.pitch[d]])
   normal[3*j+d]=f[i]>0&&f[i]<1?axes[d][i]:0
  }
  speed[j]=Math.hypot(velocity[3*j],velocity[3*j+1],velocity[3*j+2])
 }
 return {x:center,scalars:{fraction,pressure,speed,density},vectors:{velocity,normal}}
}
