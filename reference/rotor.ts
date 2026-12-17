import {buildSpin} from '../src/models/spin.ts'
import {ElasticRotor} from '../src/fem/rotor.ts'
import {rectangle} from '../src/fem/beam.ts'
export function harmonic(s:ElasticRotor,frequency:number,h=0){
 // Complex amplitude of q(t) for 1 N cos(Omega*t) at free end.
 const w=2*Math.PI*frequency,warped=h?2*Math.tan(.5*w*h)/h:w
 const sec=1/Math.cos(.5*w*h)
 let re=0,im=0
 for(let j=0;j<s.tip.length;j++){
  const a=s.stiffness[j]-warped**2,b=s.damping[j]*warped
  const scale=sec*s.tip[j]**2/(a*a+b*b)
  re+=scale*a;im-=scale*b
 }
 return {re,im,amplitude:Math.hypot(re,im),phase:Math.atan2(im,re)}
}
export function transfer(fs:number,f=85){
 const s=buildSpin(.25,0,65e9,.02).solver
 if(!Number.isInteger(f)||!Number.isInteger(fs))throw Error('Integer frequencies required')
 const h=1/fs,w=2*Math.PI*f
 const exact=harmonic(s,f),disc=harmonic(s,f,h)
 let re=0,im=0
 for(let i=1;i<=4*fs;i++){
  s.step(h,{shaft:0,thrust:0,drag:0,lateral:Math.cos(w*h*(i-.5))})
  if(i>3*fs){re+=2*h*s.bendZ*Math.cos(w*h*i);im-=2*h*s.bendZ*Math.sin(w*h*i)}
 }
 const amplitude=Math.hypot(re,im),phase=Math.atan2(im,re)
 return {f,fs,exact,disc,amplitude,phase,energyResidual:s.residual,
  relative:Math.hypot(re-exact.re,im-exact.im)/exact.amplitude,
  relativeAmplitude:Math.abs(amplitude/exact.amplitude-1),phaseError:Math.abs(phase-exact.phase),
  relativeDiscrete:Math.hypot(re-disc.re,im-disc.im)/disc.amplitude}
}
/** Özer et al. (2015), bare primary structure, §3 and Figs 6/7.
 * Steel modulus/density from EPD-BFS, unknown precise grade. */
export function stationarySteel(E=210e9,length=.380,n=16){
 const section=rectangle(.050,.005,E,7850)
 const s=new ElasticRotor({length,section,elements:n,loads:[{x:length,mass:2.19}],modes:3,damping:0,
  inertia:1,eccentricity:0,gravity:0})
 // Rotor is stationary. Its spin inertia is a decoupled dummy value.
 const hz=s.fundamental
 return {E,length,n,hz,rpm:60*hz,other:s.modes.slice(1).map(m=>m.hz),nominal:8,relativeToRounded:Math.abs(hz/8-1)}
}
