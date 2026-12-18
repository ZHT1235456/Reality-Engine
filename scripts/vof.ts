import {readFileSync,writeFileSync} from 'node:fs'
import {Lab} from '../src/experiments/lab.ts'
import {twoPhase} from '../src/experiments/vof.ts'
import {tank} from '../src/experiments/tank.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {LiquidSurface} from '../src/geometry/liquid-surface.ts'
import {wetGeometry} from '../src/geometry/wetted.ts'
import {TwoPhase} from '../src/fluid/mixture.ts'
import {phaseState} from '../src/fluid/phase-readout.ts'
import {errorStats,relative} from '../tests/harness.ts'
import {strict as assert} from 'node:assert'

type Series={role:string;aspect:number;Z:number[];T:number[]}
const data=JSON.parse(readFileSync('data/column.json','utf8')) as {a:number;source:string;anchor:number;series:Series[]}
export function advance({aspect,Z,T,role}:Series,n:number,dt=.0025){
 const a=data.a,H=a*aspect,inv=Math.sqrt(9.81*H)/a
 const s=new TwoPhase({lo:[0,0,0],cells:[n*7,n*(aspect+1),1],dx:a/n},([x,y])=>Number(x<a&&y<H),{iterations:600})
 const arrivals:number[]=[]
 const start=performance.now()
 let prevZ=1,prevT=0,peak=0
 while(s.time*inv<6&&arrivals.length<Z.length){
  s.advance(dt,[0,-9.81,0])
  const q=phaseState(s),t=s.time*inv,z=q.front/a
  peak=Math.max(peak,q.level/H)
  while(z>=Z[arrivals.length])arrivals.push(prevT+(t-prevT)*(Z[arrivals.length]-prevZ)/(z-prevZ))
  prevZ=z;prevT=t
 }
 assert.equal(arrivals.length,T.length)
 const anchor=Z.indexOf(data.anchor),omit=(_:number,i:number)=>i!==anchor
 const aligned=arrivals.map(v=>v-arrivals[anchor]+T[anchor])
 const raw=errorStats(arrivals,T),trend=errorStats(aligned.filter(omit),T.filter(omit))
 const result={aspect,role,n,dt,peak,inv,raw,trend,rawRMSEms:1000*raw.rmse/inv,trendRMSEms:1000*trend.rmse/inv,
  offsetMs:1000*(T[anchor]-arrivals[anchor])/inv,steps:s.steps,maxDivergence:s.maxDivergence,drift:relative(s.volume(),s.volume0),
  iterations:s.iterations,ms:performance.now()-start,
  rows:Z.map((z,i)=>({z,T:T[i],estimate:arrivals[i],aligned:aligned[i],errMs:1000*(arrivals[i]-T[i])/inv}))}
 console.log('Column',aspect,n,dt,result.rawRMSEms,result.trendRMSEms,result.ms)
 return result
}
export function run(solver:'APIC'|'PLIC',n:number,cfl=.32,hz=60){
 const l=solver==='PLIC'?new Lab(twoPhase,{n,cfl},hz):new Lab(tank,{n,kernel:0},hz)
 const spec=l.rig.grid!.liquid!
 const net=spec.plic?new PolyLiquid(spec):new LiquidSurface(spec)
 const rows=[]
 let ms=0,triMs=0,drift=0,area=0,excess=0,arrival=NaN
 const E=l.read().total
 for(let i=0;i<=2*hz;i++){
  const t=performance.now()
  if(i)l.step()
  ms+=performance.now()-t
  const f=l.frame(),q=f.field!,v=f.values,b=performance.now()
  if(net instanceof PolyLiquid)net.update(q.scalars.fraction,q.vectors!.normal)
  else net.update(q.x)
  triMs+=performance.now()-b
  const w=wetGeometry(net)
  const wall=solver==='PLIC'?[v.left,v.right,v.bottom,v.ceiling,v.back,v.near]:w.wall
  if(wall[1]>1e-7&&!Number.isFinite(arrival))arrival=i/hz
  drift=Math.max(drift,Math.abs(v.volume/54-1))
  area=Math.max(area,...wall.map((x,k)=>Math.abs(x-w.wall[k])))
  excess=Math.max(excess,v.total/E-1)
  rows.push({tick:i,t:i/hz,wall,level:v.level,cy:v.cy,volume:v.volume,mesh:w.volume*1e3,pressure:v.press,
   front:v.front,kinetic:v.kinetic,total:v.total,div:v.div,CFL:v.courant,steps:v.steps,iterations:v.iterations,clipped:v.clip,
   triangles:net.length/3})
 }
 const impact=rows[Math.round(.9*hz)]
 const minBottom=Math.min(...rows.slice(Math.ceil(.8*hz),Math.floor(1.2*hz)+1).map(r=>r.wall[2]))
 const e=rows.map(r=>Math.abs(r.mesh/r.volume-1))
 assert(Number.isFinite(arrival)&&rows.every(r=>r.wall.every(x=>Number.isFinite(x)&&x>=0)))
 if(solver==='PLIC')assert(drift<1e-7)
 const result={solver,n,cfl:spec.plic?cfl:undefined,hz,area,minBottom,arrival,excess,drift,
  rmsMesh:Math.sqrt(e.reduce((sum,x)=>sum+x*x,0)/e.length),peakMesh:Math.max(...e),
  steps:rows.at(-1)!.steps,ratio:rows.at(-1)!.total/E,ms,triMs,impact,rows}
 console.log('Tank',solver,n,hz,cfl,'coverage',impact.wall[2]/.45,'rhs',impact.wall[1],impact.wall[3],area,ms)
 return result
}
if(import.meta.main){
const [dev,test]=data.series
const columns=[...[8,12,18,24].map(n=>advance(dev,n)),advance(dev,24,.00125),advance(dev,24,.000625),advance(test,24)]
writeFileSync('reports/column-vof.json',JSON.stringify(columns,null,2)+'\n')
const runs=[...[5,6,8].map(n=>run('APIC',n)),...[5,6,8,10,12].map(n=>run('PLIC',n)),run('PLIC',6,.22),run('PLIC',6,.12),run('PLIC',6,.32,120)]
writeFileSync('reports/vof.json',JSON.stringify(runs)+'\n')

await import('./vof-report.ts')

}
