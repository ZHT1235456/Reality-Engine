import {windSea,elevation,dynamicHead,orbital} from './wind-sea.ts'
import {type V,zero,plus,scale} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'

export type SurfaceSpec={
 depth:number;g:number;rho:number;current:V;length:number;band:number;spread:number;decay:number
}
export const calm:SurfaceSpec={depth:2,g:9.81,rho:998.2,current:[0,0,0],length:9.6,band:10,spread:.16,decay:.42}
export type WaveSpec={height:number;period:number;direction:number;chop?:number;windHeading?:number;windSeed?:number}
export const still:WaveSpec={height:0,period:2,direction:0}
const tau=2*Math.PI
/** Positive solution to ω²=gk tanh(kH). */
export function waveNumber(omega:number,g:number,depth:number){
 if(!(omega>0&&g>0&&depth>0&&Number.isFinite(omega+g+depth)))throw Error('Unsupported free wave')
 const y=omega*omega*depth/g
 let z=Math.max(y,Math.sqrt(y))
 for(let j=0;j<16;j++){
  const t=Math.tanh(z)
  const delta=(z*t-y)/(t+z*(1-t*t))
  z-=delta
  if(Math.abs(delta)<1e-14*z)break
 }
 return z/depth
}
export class Incident{
 spec:WaveSpec;surface:SurfaceSpec;k:number;omega:number;direction:V
 train:ReturnType<typeof windSea>;active:boolean
 amplitude:number;phaseSpeed:number;frequency:number
 constructor(surface:SurfaceSpec,wave:WaveSpec){
  this.spec=wave;this.surface=surface;this.omega=tau/wave.period
  this.k=waveNumber(this.omega,surface.g,surface.depth);this.amplitude=.5*wave.height
  this.train=windSea(surface,wave.chop??0,wave.windHeading??wave.direction,wave.windSeed)
  this.active=this.amplitude!==0||this.train.resolved.length>0
  if(this.k*this.amplitude>.32)throw Error('此波陡超出线性波模型范围，请减小波高或增大周期')
  const d=this.direction=[Math.cos(wave.direction),0,Math.sin(wave.direction)] as V
  this.frequency=this.omega+this.k*(surface.current[0]*d[0]+surface.current[2]*d[2])
  this.phaseSpeed=this.omega/this.k
 }
 phase(x:number,z:number,t:number){return this.k*(x*this.direction[0]+z*this.direction[2])-this.frequency*t}
 level(x:number,z:number,t:number){
  const eta=this.amplitude?this.amplitude*Math.cos(this.phase(x,z,t)):0
  return this.train.resolved.length?eta+elevation(this.train.resolved,x,z,t):eta
 }
 /** Gauge pressure head. Extend linearly to the crest above still water.
  * In deep water use exponentials to avoid overflow in the cosh ratio. */
 head(p:V,t:number){
  if(!this.active)return -p[1]
  const h=this.surface.depth,k=this.k,y=Math.min(0,Math.max(-h,p[1]))
  const shape=(Math.exp(k*y)+Math.exp(-k*(2*h+y)))/(1+Math.exp(-2*k*h))
  const long=this.amplitude*Math.cos(this.phase(p[0],p[2],t))*shape-p[1]
  return this.train.resolved.length?long+dynamicHead(this.train.resolved,p[0],y,p[2],t):long
 }
 velocity(p:V,t:number):V{
  const {depth:H,current}=this.surface
  if(!this.active)return [...current]
  const k=this.k,y=Math.min(0,Math.max(-H,p[1])),a=this.phase(p[0],p[2],t)
  const c=this.amplitude*this.omega/(1-Math.exp(-2*k*H))
  const u=Math.exp(k*y),v=Math.exp(-k*(2*H+y))
  const out=plus(current,this.direction,c*(u+v)*Math.cos(a))
  out[1]+=c*(u-v)*Math.sin(a)
  return this.train.resolved.length?orbital(this.train.resolved,p[0],y,p[2],t,out):out
 }
}
export type Patch={
 p:V                 // horizontal center of this compact displacement distribution
 area:number         // differential waterplane area
 volume:number       // volume below still water
 flotation:V         // centroid of the instantaneous waterplane
}
export type Sink={p:V;volume:number}
export type WaveLoad={side:V;lift:V;eta:number}
export type Mode={kx:number;kz:number;i:number;j:number;K:number;omega:number;filter:number}
export function modes(s:SurfaceSpec){
 const list:Mode[]=[]
 const b=s.band
 if(!Number.isInteger(b)||b<0||b>64||!(s.depth>0&&s.g>0&&s.rho>0&&s.spread>0&&s.length>0&&s.decay>=0))throw Error('Invalid spectral domain')
 // One mode from each conjugate pair, represented by real sine/cosine coefficients.
 for(let j=0;j<=b;j++)for(let i=j===0?1:-b;i<=b;i++){
  const kx=tau*i/s.length,kz=tau*j/s.length,k=Math.hypot(kx,kz)
  const K=k*Math.tanh(k*s.depth)
  list.push({kx,kz,K,omega:Math.sqrt(s.g*K),i,j,filter:Math.exp(-.5*(k*s.spread)**2)})
 }
 return list
}
/** Reduced two-way radiation model in a periodic horizontal patch moving with
 * the current. The linear kinematic condition has a compact displacement
 * source. Force is the negative transpose of the same source derivative.
 * The zero mode accounts for mass, not for a mean return current. */
export class Wake{
 spec:SurfaceSpec;m:Mode[];state:Vec;prior:Vec;next:Vec;port:Vec;time=0;started=false
 loss=0;work=0;portWork=0;massChange=0
 constructor(spec:SurfaceSpec){
  this.spec=spec;this.m=modes(spec)
  this.state=vec(1+4*this.m.length)
  this.prior=vec(1+2*this.m.length);this.next=vec(this.prior.length);this.port=vec(this.prior.length)
 }
 projection(points:Sink[],time:number,out:Vec,sign=1){
  const {length:L,current:U}=this.spec
  const inverse=1/(L*L)
  for(const p of points){
   const w=inverse*p.volume*sign
   out[0]+=w
   const x=p.p[0]-time*U[0],z=p.p[2]-time*U[2]
   let j=1
   for(const q of this.m){
    const f=2*w*q.filter,a=x*q.kx+z*q.kz
    out[j++]+=f*Math.cos(a);out[j++]+=f*Math.sin(a)
   }
  }
 }
 /** Exact free propagation, with half the integrated source at each end.
  * The supplied sinks contain water volumes acquired since the previous time. */
 advance(points:Patch[],time:number,sinks:Sink[]=[],projected?:Vec){
  const {spec:s,state:v,next:a,prior:b}=this,h=time-this.time
  if(h< -1e-12)throw Error('Surface time cannot run backwards')
  if(projected){
   if(projected.length!==a.length)throw Error('Displaced volume and spectrum differ')
   a.set(projected)
  }else {a.fill(0);this.projection(points,time,a)}
  if(!this.started){b.set(a);this.started=true;this.time=time;return}
  this.time=time
  for(let i=0;i<a.length;i++){const w=b[i];b[i]=a[i];a[i]-=w}
  const ports=this.port
  ports.fill(0)
  if(sinks.length){
   this.projection(sinks,time,ports,-1)
   for(let i=0;i<a.length;i++)a[i]+=ports[i]
  }
  const A=s.length**2,rho=s.rho,g=s.g,E=rho*A*.25
  this.massChange+=rho*A*a[0]
  const potential=rho*A*g*(v[0]+.5*a[0])
  this.work+=potential*a[0];this.portWork+=potential*ports[0]
  v[0]+=a[0]
  let j=1,i=1
  for(const q of this.m){
   const c=Math.cos(q.omega*h),d=Math.sin(q.omega*h)/q.omega
   const damp=Math.exp(-s.decay*h*(1+.045*q.K**2))
   for(let k=0;k<2;k++){
    const delta=.5*a[i],x=v[j]+delta,y=v[j+2],before=v[j]
    this.loss+=E*(g*x*x+q.K*y*y)*(1-damp*damp)
    const u=damp*(c*x+d*q.K*y),z=damp*(c*y-d*g*x)
    v[j]=u+delta;v[j+2]=z
    const p=E*g*(before+x+v[j]+u)
    this.work+=p*delta;this.portWork+=.5*p*ports[i]
    j++;i++
   }
   j+=2
  }
 }
 sample(p:V,smooth=false){
  const {spec:s,state:v,time}=this
  const x=p[0]-s.current[0]*time,z=p[2]-s.current[2]*time
  let eta=v[0],j=1
  const velocity=zero(),grad=zero()
  for(const q of this.m){
   const a=x*q.kx+z*q.kz,t=smooth?q.filter:1
   const u=t*Math.cos(a),w=t*Math.sin(a)
   eta+=u*v[j]+w*v[j+1]
   const gx=u*v[j+1]-w*v[j],f=u*v[j+3]-w*v[j+2]
   grad[0]+=gx*q.kx;grad[2]+=gx*q.kz
   velocity[0]+=f*q.kx;velocity[1]+=q.K*(u*v[j+2]+w*v[j+3]);velocity[2]+=f*q.kz
   j+=4
  }
  return {eta,grad,velocity}
 }
 load(patch:Patch):WaveLoad{
  const {eta,grad}=this.sample(patch.p,true),q=this.spec.rho*this.spec.g
  return {side:scale(grad,-q*patch.volume),lift:[0,q*patch.area*eta,0],eta}
 }
 energy(){
  const {spec:s,state:v}=this
  let sum=2*s.g*v[0]*v[0],j=1
  for(const q of this.m){
   sum+=s.g*(v[j]**2+v[j+1]**2)+q.K*(v[j+2]**2+v[j+3]**2)
   j+=4
  }
  return .25*s.rho*s.length**2*sum
 }
}

/** Linear time-continuous steady resistance for the same reduced source.
 * D_j rotates at kx U. Radiation loss is Re(p* dD/dt) per real mode pair.
 * Not added to instantaneous hull forces. */
export function steadyWake(spec:SurfaceSpec,points:Patch[],speed:number){
 if(!(spec.decay>0&&speed>0))throw Error('Steady radiation requires positive damping and relative speed')
 const w=new Wake(spec)
 w.projection(points,0,w.prior)
 return steadySpectrum(spec,w.prior,speed)
}
export function steadySpectrum(spec:SurfaceSpec,v:Vec,speed:number){
 const w=new Wake(spec),A=spec.length**2
 if(!(spec.decay>0&&speed>0&&v.length===w.prior.length))throw Error('Invalid spectrum')
 w.prior.set(v)
 let power=0
 for(const [j,m] of w.m.entries()){
  const omega=m.kx*speed,gamma=spec.decay*(1+.045*m.K*m.K)
  const a=m.omega*m.omega+gamma*gamma-omega*omega,b=2*gamma*omega
  const imag=(gamma*omega*a+omega*omega*b)/(a*a+b*b)
  const D2=w.prior[1+j*2]**2+w.prior[2+j*2]**2
  power+=.5*spec.rho*spec.g*A*D2*omega*imag
 }
 return power/speed
}
