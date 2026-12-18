import {waterTension} from '../materials/water.ts'
import type {V} from '../math/linear.ts'
import type {SurfaceSpec} from './sea.ts'

/** A reproducible, band-limited directional sea for a small test basin.
 * The tail is S_eta(k) proportional to k^-3. Logarithmic bins give a/k.
 * Hm0 is the requested spectral significant height of the full band.
 * This spectrum is a design input, not an inferred wind-gauge record. */
export type Harmonic={
 k:number;omega:number;kx:number;kz:number;frequency:number;phase:number
 amp:number;vertical:number;horiz:number;bottom:number
}
export const rippleCount=16
export const resolvedCount=10
export const capillaryTension=waterTension(20) // N/m, water at 20 °C
const pi=Math.PI
export function windSea(s:SurfaceSpec,hs:number,heading:number,phaseSeed=19){
 const resolved:Harmonic[]=[],ripples:Harmonic[]=[]
 if(!Number.isFinite(hs+heading+phaseSeed)||hs<0||hs>.05||!(s.depth>0&&s.rho>0&&s.g>0))
  throw RangeError('风浪参数无效。')
 const all=resolvedCount+rippleCount
 const k=(i:number)=>3.35*(240/3.35)**(i/(all-1))
 const shape=Array.from({length:all},(_,i)=>1/k(i))
 const amplitude=hs/(2*Math.SQRT2*Math.hypot(...shape))
 const frac=(n:number)=>n-Math.floor(n)
 for(let j=0;hs>0&&j<all;j++){
  const q=k(j),subgrid=j>=resolvedCount
  // Stratified angles across the directional cone, wider for short waves.
  const a=heading+(subgrid?1.18:.83)*(2*frac(j*.6180339887498948+.37)-1)
  const kx=q*Math.cos(a),kz=q*Math.sin(a)
  // The longer, load-bearing waves use the gravity dispersion relation
  // of the incident-wave solve. The optical tail includes surface tension.
  const sigma=subgrid?capillaryTension:0
  const omega=Math.sqrt((s.g+sigma*q*q/s.rho)*q*Math.tanh(s.depth*q))
  const phase=2*pi*frac((j+phaseSeed)**2*Math.SQRT2)
  const amp=amplitude/q,bottom=Math.exp(-2*q*s.depth)
  const vertical=amp*omega/(1-bottom),horiz=vertical/q
  const frequency=omega+s.current[0]*kx+s.current[2]*kz
  const wave={k:q,kx,kz,omega,amp,bottom,frequency,phase,vertical,horiz}
  ;(subgrid?ripples:resolved).push(wave)
 }
 const rms=(m:Harmonic[])=>Math.sqrt(m.reduce((v,x)=>v+x.amp*x.amp*.5,0))
 const height=rms(resolved),fine=rms(ripples)
 return {resolved,ripples,height,fine,hs:4*Math.hypot(height,fine),slope:amplitude*Math.sqrt(all*.5)}
}
export function elevation(list:Harmonic[],x:number,z:number,t:number){
 let y=0
 for(const m of list)y+=m.amp*Math.cos(m.kx*x+m.kz*z+m.phase-m.frequency*t)
 return y
}
export function surfaceSlope(list:Harmonic[],x:number,z:number,t:number):V{
 let u=0,w=0
 for(const m of list){
  const s=-m.amp*Math.sin(m.kx*x+m.kz*z+m.phase-m.frequency*t)
  u+=s*m.kx;w+=s*m.kz
 }
 return [u,0,w]
}
export function dynamicHead(list:Harmonic[],x:number,y:number,z:number,t:number){
 let h=0
 for(const m of list){
  const a=Math.exp(m.k*y)
  const b=m.bottom/a
  h+=m.amp*Math.cos(m.kx*x+m.kz*z+m.phase-m.frequency*t)*(a+b)/(1+m.bottom)
 }
 return h
}
export function orbital(list:Harmonic[],x:number,y:number,z:number,t:number,v:V){
 for(const m of list){
  const u=Math.exp(m.k*y),w=m.bottom/u
  const a=m.kx*x+m.kz*z+m.phase-m.frequency*t
  const f=m.horiz*(u+w)*Math.cos(a)
  v[0]+=m.kx*f;v[1]+=m.vertical*(u-w)*Math.sin(a);v[2]+=m.kz*f
 }
 return v
}
