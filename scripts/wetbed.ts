import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {sluice} from '../src/fluid/sluice.ts'
import {phaseState,phaseField} from '../src/fluid/phase-readout.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {section,distance2D,type Segment,type XY} from '../src/geometry/sections.ts'

type Data={depth:number;frames:{time:number;sample:XY[]}[]}
const source=JSON.parse(readFileSync('.local/wetbed.json','utf8')) as {sha256:string;groups:Data[]}
function stats(entries:XY[]){
 const w=entries.reduce((s,r)=>s+r[1],0)
 if(!w||entries.some(([x,y])=>!(y>0&&x>=0&&Number.isFinite(x+y))))throw Error('Invalid interface sample')
 const order=entries.slice().sort((a,b)=>a[0]-b[0])
 let sum=0
 const p95=order.find(r=>{sum+=r[1];return sum>=.95*w})![0]
 return {count:entries.length,weight:w,mae:entries.reduce((s,r)=>s+r[0]*r[1],0)/w,rmse:Math.sqrt(entries.reduce((s,r)=>s+r[0]**2*r[1],0)/w),p95,max:order.at(-1)![0]}
}
function score(sample:XY[],surface:Segment[]){
 const lines:Segment[]=[]
 for(let k=1;k<sample.length;k++){
  const [x,y]=sample[k-1],[u,v]=sample[k]
  if(Math.hypot(u-x,v-y)<=.05)lines.push([x,y,u,v])
 }
 const direct:XY[]=sample.map(([x,y])=>[distance2D(x,y,surface)*1e3,1])
 const reverse:XY[]=[]
 for(const [x,y,u,v] of surface){
  const L=Math.hypot(u-x,v-y),n=Math.ceil(L*1000)
  for(let j=0;j<n;j++){
   const t=(j+.5)/n,a=x+t*(u-x),b=y+t*(v-y)
   if(a<.38||a>1.04||b<0||b>.13)continue
   reverse.push([distance2D(a,b,lines)*1000,L/n])
  }
 }
 return {direct,reverse}
}
function study(data:Data,dx:number,speed=1.5,length=1.40){
 const {depth}=data
 const {flow:s,gate}=sluice({dx,speed,length,depth:depth*.001,instant:speed===0})
 const {m}=s,t0=performance.now()
 const net=new PolyLiquid({lo:m.spec.lo,size:[m.nx*dx,m.ny*dx,dx],pitch:dx,plic:m.spec.cells})
 const A:XY[]=[],B:XY[]=[]
 const frames=data.frames.map(({time,sample})=>{
  while(time-s.time>1e-13){
   const dt=Math.min(.005,time-s.time)
   if(!gate)s.advance(dt,[0,-9.81,0])
   else gate.advance(dt,[0,-9.81,0])
  }
  const q=phaseField(s),r=phaseState(s)
  net.update(q.scalars.fraction,q.vectors.normal)
  const lines=section(net)
  const {direct,reverse}=score(sample,lines)
  A.push(...direct);B.push(...reverse)
  console.log(depth,dx,speed,length,time,s.steps,stats(direct).rmse.toFixed(3),stats(reverse).rmse.toFixed(3),(performance.now()-t0).toFixed(1))
  return {time,bottom:r.wall[2],highest:r.level,cy:r.position[1],water:r.volume,steps:s.steps,lines:lines.filter(([a,,b])=>Math.max(a,b)>=.375&&Math.min(a,b)<=1.04).map(l=>l.map(v=>Math.round(v*1e6)*1e-6)),
   direct:stats(direct),reverse:stats(reverse)}
 })
 return {source:source.sha256,dx,speed,depth,length,dimensions:m.spec.cells,ms:performance.now()-t0,steps:s.steps,iterations:s.iterations,
  residual:s.maxResidual,div:s.maxDivergence,drift:Math.abs(s.volume()/s.volume0-1),direct:stats(A),reverse:stats(B),frames}
}
export type WetResult=ReturnType<typeof study>
export const plan=[
 [0,.010,1.5,1.4],[0,.0076,1.5,1.4],[0,.005,1.5,1.4],[0,.005,0,1.4],[0,.005,1.5,1.8],[1,.005,1.5,1.4]
]
if(import.meta.main){
 mkdirSync('reports/runs/wetbed',{recursive:true})
 for(const index of process.argv.length>2?process.argv.slice(2).map(Number):plan.map((_,i)=>i)){
  const [group,dx,speed,length]=plan[index]
  const report=study(source.groups[group],dx,speed,length)
  writeFileSync('reports/runs/wetbed/'+index+'.json',JSON.stringify(report)+'\n')
 }
}
