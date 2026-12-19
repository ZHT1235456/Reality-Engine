import {surfaceSlope} from './wind-sea.ts'
import {type SurfaceSpec,type WaveSpec,Incident,modes} from './sea.ts'
import {type V} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'

import {FourierPlan} from '../math/fft.ts'

/** Positive sign inverse. Wave coefficients already carry 1/L². */
export class FourierSquare extends FourierPlan{
 constructor(n:number){
  if(n>2048)throw Error('Square transform is too large')
  super(n)
 }
 transform(re:Vec,im:Vec){
  const n=this.n
  for(let i=0;i<n;i++)this.line(re,im,i*n,1)
  for(let i=0;i<n;i++)this.line(re,im,i,n)
 }
}
export class WaveGrid{
 native=true
 swell?:import('../native/swell.ts').Swell
 n:number;step:number;fft:FourierSquare;incident:Incident
 m:ReturnType<typeof modes>;height:Vec;padding:Vec;dx:Vec;dz:Vec
 constructor(s:SurfaceSpec,w:WaveSpec,n=128){
  if(n<=2*s.band)throw Error('Insufficient spatial sampling')
  this.n=n;this.fft=new FourierSquare(n);this.incident=new Incident(s,w);this.step=s.length/n
  this.m=modes(s)
  this.height=vec(n*n);this.padding=vec(n*n);this.dx=vec(n*n);this.dz=vec(n*n)
 }
 /** The second complex transform packs ∂xη and ∂zη. */
 reconstruct(state:ArrayLike<number>){
  if(state.length!==1+4*this.m.length)throw Error('Wake frame size mismatch')
  const {n,height:h,padding:p,dx:x,dz:z}=this
  h.fill(0);p.fill(0);x.fill(0);z.fill(0)
  h[0]=state[0]
  if(!this.m.length){if(state[0])h.fill(state[0]);return}
  const mask=n-1
  let j=1
  for(const q of this.m){
   const a=.5*state[j],b=-.5*state[j+1]
   const u=q.j*n+(q.i&mask),v=(-q.j&mask)*n+(-q.i&mask)
   h[u]=a;p[u]=b;h[v]=a;p[v]=-b
   x[u]=-q.kx*b-q.kz*a;z[u]=q.kx*a-q.kz*b
   x[v]=-q.kx*b+q.kz*a;z[v]=-q.kx*a-q.kz*b
   j+=4
  }
  if(this.native&&this.swell)this.swell.api.transform()
  else {this.fft.transform(h,p);this.fft.transform(x,z)}
 }
 sample(i:number,j:number,t:number){
  const {n,height,dx,dz,incident:l,step:d}=this,c=l.surface.current
  const q=(j&(n-1))*n+(i&(n-1)),x=i*d+c[0]*t,z=j*d+c[2]*t
  const a=l.phase(x,z,t),delta=-l.amplitude*l.k*Math.sin(a)
  const short=surfaceSlope(l.train.resolved,x,z,t)
  return {p:[x,height[q]+l.level(x,z,t),z] as V,
    grad:[dx[q]+delta*l.direction[0]+short[0],0,dz[q]+delta*l.direction[2]+short[2]] as V}
 }
}
