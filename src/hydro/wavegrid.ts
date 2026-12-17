import {type SurfaceSpec,type WaveSpec,Incident,modes} from './sea.ts'
import {type V} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'

/** Radix-2 inverse transform without normalization. Fourier coefficients
 * already carry 1/L², so no additional division by the sample count. */
export class FourierSquare{
 n:number;bit:Int32Array;c:Vec;s:Vec
 constructor(n:number){
  if(n<2||!Number.isInteger(n)||n>2048||n&(n-1))throw Error('Power-of-two transform size required')
  this.n=n
  this.bit=new Int32Array(n)
  this.c=vec(n/2);this.s=vec(n/2)
  for(let i=0;i<n;i++){
   let r=0
   for(let k=1;k<n;k*=2)r=r*2+Number(!!(i&k))
   this.bit[i]=r
   if(i<n/2){const a=2*Math.PI*i/n;this.c[i]=Math.cos(a);this.s[i]=Math.sin(a)}
  }
 }
 line(re:Vec,im:Vec,o:number,stride:number){
  const {n,bit,c,s}=this
  for(let i=1;i<n;i++)if(bit[i]>i){
   const j=o+i*stride,k=o+bit[i]*stride
   const x=re[j],y=im[j]
   re[j]=re[k];im[j]=im[k];re[k]=x;im[k]=y
  }
  for(let m=1;m<n;m*=2){
   const inc=n/(m*2)
   for(let i=0;i<n;i+=m*2){
    let j=o+i*stride,k=j+m*stride
    for(let u=0;u<n/2;u+=inc,j+=stride,k+=stride){
     const x=c[u]*re[k]-s[u]*im[k],y=s[u]*re[k]+c[u]*im[k]
     re[k]=re[j]-x;im[k]=im[j]-y;re[j]+=x;im[j]+=y
    }
   }
  }
 }
 transform(re:Vec,im:Vec){
  const n=this.n
  for(let i=0;i<n;i++)this.line(re,im,i*n,1)
  for(let i=0;i<n;i++)this.line(re,im,i,n)
 }
}
export class WaveGrid{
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
  this.fft.transform(h,p);this.fft.transform(x,z)
 }
 sample(i:number,j:number,t:number){
  const {n,height,dx,dz,incident:l,step:d}=this,c=l.surface.current
  const q=(j&(n-1))*n+(i&(n-1)),x=i*d+c[0]*t,z=j*d+c[2]*t
  const a=l.phase(x,z,t),delta=-l.amplitude*l.k*Math.sin(a)
  return {p:[x,height[q]+l.amplitude*Math.cos(a),z] as V,
    grad:[dx[q]+delta*l.direction[0],0,dz[q]+delta*l.direction[2]] as V}
 }
}
