import {readFileSync} from 'node:fs'
import {sandCourse} from '../src/environment/sand.ts'
import {soilShear} from '../src/vehicle/sand-contact.ts'

export const width=.060,radius=.0625
export const prior=sandCourse(width)
export function observations(){
 const text=readFileSync('data/sand/trials.csv','utf8').trim().split(/\r?\n/).slice(1)
 return text.map(s=>{
  const [wheel,...fields]=s.split(',')
  const [row,fit,nominal,angle,v,rim,beta,slip,N,fx,fz,h]=fields.map(Number)
  if(!Number.isInteger(row)||!Number.isFinite(h+fx+fz+v+rim+beta)||!(N>0&&h>0))throw Error('试验记录无效 '+wheel+' '+row)
  return {id:wheel+'-'+row,wheel,row,fit:!!fit,nominal,angle,v,rim,beta,slip,N,fx,fz,h}
 })
}
type Sample=ReturnType<typeof observations>[number]
const chord=(z:number)=>Math.sqrt(z*(2*radius-z))
const factor=(z:number)=>width*chord(z)*z**prior.exponent

/** Single-parameter least squares. Inputs may contain only the designated
 * nine near-rolling smooth-wheel tests, never held-out depth labels. */
export function calibrate(training:Sample[]){
 if(training.length!==9||training.some(p=>!p.fit||p.wheel!=='smooth'||p.angle!==0||![8,10,12].includes(p.nominal)))throw Error('标定子集不匹配')
 let xx=0,xy=0
 for(const p of training){
  const x=factor(p.h)
  xx+=x*x;xy+=p.N*x
 }
 return xy/xx
}
type Inputs=Pick<Sample,'N'|'v'|'rim'|'beta'>
/** A separate quasi-static bench calculation. Use the same pressure law
 * and shear integration as the vehicle, with rigid wheels, a virgin
 * half chord, and compaction work per metre as the resisting force.
 * No road-tire clipping or standstill regularisation at this low speed. */
export function bench({N,v,rim,beta}:Inputs,modulus:number){
 let lo=0,hi=radius
 if(N>modulus*factor(hi))throw Error('超出浅层试验模型的载荷范围')
 for(let i=0;i<50;i++){
  const mid=(lo+hi)/2
  if(modulus*factor(mid)<N)lo=mid
  else hi=mid
 }
 const h=(lo+hi)/2,L=chord(h),p={width,length:L,spec:{...prior,modulus}}
 const a=Math.cos(beta),b=Math.sin(beta)
 const vx=v*a,z=v*b,x=vx-rim
 const {cx}=soilShear(p,N,1,vx,x,z,1e-9)
 const projected=width*Math.abs(a)+L*Math.abs(b)
 const resistance=projected*modulus*h**(prior.exponent+1)/(prior.exponent+1)
 return {h,fx:-cx*x-resistance*a,fz:-cx*z-resistance*b,normal:modulus*factor(h)}
}

function stats(a:number[]){
 const mean=(v:number[])=>v.reduce((s,t)=>s+t,0)/v.length
 return {bias:mean(a),mae:mean(a.map(Math.abs)),rmse:Math.sqrt(mean(a.map(t=>t*t))),max:Math.max(...a.map(Math.abs))}
}
export function scores(samples:Sample[],k:number){
 const pairs=samples.map(x=>[x,bench(x,k)] as const)
 return {count:samples.length,depth_mm:stats(pairs.map(([a,b])=>1000*(b.h-a.h))),
  long_N:stats(pairs.map(([a,b])=>b.fx-a.fx)),lat_N:stats(pairs.map(([a,b])=>b.fz-a.fz)),
  inPlane_normalized:stats(pairs.map(([a,b])=>Math.hypot(b.fx-a.fx,b.fz-a.fz)/a.N))}
}
export function evaluate(){
 const rows=observations(),train=rows.filter(r=>r.fit),held=rows.filter(r=>!r.fit),k=calibrate(train)
 const group=(name:string,selected:Sample[])=>({name,prior:scores(selected,prior.modulus),estimated:scores(selected,k)})
 const groups=[group('标定 · 光轮近纯滚动',train),group('独立 · 全部',held),
  group('独立 · 光轮',held.filter(r=>r.wheel==='smooth')),
  group('独立 · 带齿轮',held.filter(r=>r.wheel==='grouser')),
  group('独立 · 直行',held.filter(r=>r.angle===0)),
  group('独立 · 侧滑角 15° 至 45°',held.filter(r=>r.angle>0&&r.angle<=45)),
  group('独立 · 侧滑角 60° 至 90°',held.filter(r=>r.angle>45))]
 const pairs=rows.map(x=>({sample:x,prior:bench(x,prior.modulus),estimated:bench(x,k)}))
 return {groups,pairs,fit:train.map(x=>x.id),prior:prior.modulus,estimated:k}
}
