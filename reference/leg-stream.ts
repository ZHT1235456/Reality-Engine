import {readFileSync} from 'node:fs'
import {go2Foot} from '../src/robotics/go2.ts'
import {read3} from '../src/multibody/floating.ts'
import {qnorm,rotate,Y,X,plus,type V,type Q} from '../src/math/linear.ts'
export const dir='.local/jeplo/'
export function binary(p:string){
 const b=readFileSync(dir+p+'.f64')
 return new Float64Array(b.buffer,b.byteOffset,b.byteLength/8)
}
export function quantile(d:number[],q:number){return [...d].sort((a,b)=>a-b)[Math.min(d.length-1,Math.floor(q*d.length))]}
export function metrics(d:number[]){
 if(!d.length||!d.every(Number.isFinite))throw Error('Empty or invalid error series')
 return {n:d.length,mae:d.reduce((s,f)=>s+Math.abs(f),0)/d.length,
  rmse:Math.sqrt(d.reduce((s,f)=>s+f*f,0)/d.length),p95:quantile(d.map(Math.abs),.95),
  max:d.reduce((s,f)=>Math.max(s,Math.abs(f)),0),mean:d.reduce((s,f)=>s+f,0)/d.length}
}
export const yaw=(q:Q)=>{const v=rotate(q,X);return Math.atan2(-v[2],v[0])}
export const qq=(a:ArrayLike<number>,i:number)=>qnorm([a[i],a[i+1],a[i+2],a[i+3]])
export type Ref={t:number;q:Q;p:V;v:V;use:boolean}
export const offsets=[7,0,6,10]
export const deg=180/Math.PI
export function samples(a:Float64Array){
 const states=[]
 if(a.length%39)throw Error('Bad JEPLO obs stride')
 for(let k=0;k<a.length;k+=39){
  const q=qq(a,k+1),w=read3(a,k+5)
  const f=Array.from({length:4},(_,i)=>go2Foot(i,a.subarray(k+11,k+23),a.subarray(k+23,k+35),q,w,a[k+35+i]-offsets[i]))
  states.push({t:a[k],q,f,acc:plus(rotate(q,read3(a,k+8)),Y,-9.81)})
 }
 return states
}
export function reference(a:Float64Array){
 const truth:Ref[]=[]
 if(a.length%12)throw Error('Bad JEPLO ref stride')
 for(let k=0;k<a.length;k+=12)truth.push({t:a[k],p:read3(a,k+1),q:qq(a,k+4),v:read3(a,k+8),use:a[k+11]===1})
 return truth
}
