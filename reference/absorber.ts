import {readFileSync} from 'node:fs'
import {BranchedBeam,BranchMotion,steelRig} from '../src/fem/branch.ts'
import {resolvent} from '../src/fem/frf.ts'
import {errorStats,relative} from '../tests/harness.ts'
type Measured={tracedHz:number[];binnedHz:number[];curve:number[][];rulerMaxErrorHz:number}
type Study={primary:Measured;twin:Measured;doi:string;attribution:string;sha256:string;
 ringdown:{amplitudeV:number[];fittedCycles:number;estimatedDamping:number;zeroAmplitudeV:number;decayPerSecond:number}}
export const observed:Study=JSON.parse(readFileSync(new URL('../data/absorber.json',import.meta.url),'utf8'))
export function compareResponse(){
 const cases:{n:number;arm:number;mass:number;inset:number;stiffness:number;frequencies:number[];staticTip:number;real:number;imag:number}[]=
  JSON.parse(readFileSync(new URL('../data/branch.json',import.meta.url),'utf8'))
 return cases.map(t=>{
  const s=steelRig(true,210e9,t.n)
  s.twin!.mount=t.arm;s.twin!.mass=t.mass;s.junction=.38-t.inset;s.mountK=t.stiffness||undefined
  const b=new BranchedBeam(s),m=b.modes(2),d=new BranchMotion(b,1/1920,.0026,0)
  const x=resolvent(b.K,b.M,d.linear.C,8,b.unit())
  return {n:t.n,hz:m.map(q=>q.hz),frequencyError:Math.max(...m.map((q,i)=>relative(q.hz,t.frequencies[i]))),
   staticError:Math.abs(d.equilibrium[b.hub]-t.staticTip),
   dynamicError:Math.hypot(x.real[b.hub]-t.real,x.imag[b.hub]-t.imag)/Math.hypot(t.real,t.imag),residual:x.residual}
 })
}
export function modalTrial(twin:boolean,inset=0,k=0,E=210,arm=250,n=12){
 const spec=steelRig(twin,E*1e9,n)
 spec.junction=.38-inset*.001
 if(spec.twin)spec.twin.mount=arm*.001
 if(k)spec.mountK=k*1000
 const b=new BranchedBeam(spec),m=b.modes(2)
 const hz=twin?m.map(e=>e.hz):[m[0].hz]
 const target=twin?observed.twin.binnedHz:observed.primary.binnedHz
 const diff=hz.map((v,i)=>v-target[i]),percent=diff.map((v,i)=>v/target[i]*100)
 const widthError=twin?diff[1]-diff[0]:undefined
 const residual=Math.max(...m.map(e=>e.relative))
 return {twin,inset,k,E,arm,n,hz,target,diff,percent,widthError,residual,metrics:errorStats(hz,target)}
}
/** Fit applied only to the scale and rate estimates of the first 16
 * cycles of Fig 6a, no motion data used for the split-mode predictions. */
export function ringdown(fs=1920){
 const o=observed.ringdown
 const b=new BranchedBeam(steelRig(false))
 const d=new BranchMotion(b,1/fs,o.estimatedDamping,1,0)
 const start=d.displacement,duration=5,n=o.amplitudeV.length,period=fs*duration/n
 if(!Number.isInteger(period))throw Error('Choose an integer number of samples per cycle')
 const predicted:number[]=[]
 for(let j=0;j<n;j++){
  let hi=-Infinity,lo=Infinity
  for(let k=0;k<period;k++){
   const v=d.displacement/start*o.zeroAmplitudeV
   hi=Math.max(hi,v);lo=Math.min(lo,v);d.step(0)
  }
  predicted.push((hi-lo)*.5)
 }
 const m=o.fittedCycles
 const validation=o.amplitudeV.slice(m)
 return {fs,observed:o.amplitudeV,predicted,calibration:o.fittedCycles,
  trained:errorStats(predicted.slice(0,m),o.amplitudeV.slice(0,m)),
  holdout:errorStats(predicted.slice(m),validation),
  constant:errorStats(predicted.slice(m).fill(o.amplitudeV[m-1]),validation),residual:d.residual}
}
export function curve(twin:boolean,inset=0,n=12){
 const s=steelRig(twin,210e9,n)
 s.junction=.38-inset*.001
 const b=new BranchedBeam(s),d=new BranchMotion(b,1/1920,.0026,0)
 const samples=Array.from({length:551},(_,i)=>{
  const hz=2+.02*i
  const x=resolvent(b.K,b.M,d.linear.C,hz,b.unit()),re=x.real[b.hub],im=x.imag[b.hub]
  return {hz,re,im,amplitude:Math.hypot(re,im),phase:Math.atan2(im,re),residual:x.residual}
 })
 return {twin,inset,samples}
}
