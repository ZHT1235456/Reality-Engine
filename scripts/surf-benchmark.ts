/** USACE/NOAA run-up benchmark #3. Force the upwave station ONLY.
 * Do not tune H, phase, arrival time or water depth to downstream gauges. */
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {SurfTile} from '../src/native/surf.ts'
const file='data/experiments/revere-1995.csv'
const source='https://nctr.pmel.noaa.gov/benchmark/Solitary_wave/'
const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).slice(1)
const wall=23.22,g=9.81,depth=.218
const gauges=[15.04,17.22,19.40,20.86,22.33,22.80]
const inlet={a:12.64,b:14.06,c:14.40}
const bed=(x:number)=>-depth+Math.max(0,Math.min(19.40,x)-15.04)/53+
 Math.max(0,Math.min(22.33,x)-19.40)/150+Math.max(0,x-22.33)/13
function score(a:number[],b:number[]){
 assert.equal(a.length,b.length)
 const delta=a.map((x,i)=>x-b[i])
 const absolute=delta.map(Math.abs)
 const crest=Math.max(...a),measured=Math.max(...b)
 return {mae:sum(absolute)/a.length,rmse:Math.sqrt(sum(delta.map(x=>x*x))/a.length),
  maximum:Math.max(...absolute),crest,measured,peakDifference:crest-measured,
  timeDifference:.05*(a.indexOf(crest)-b.indexOf(measured))}
}
function sum(a:number[]){return a.reduce((s,x)=>s+x,0)}
const series=['case,dx_m,t_s,gauge,observed_m,computed_m']
function compare(id:keyof typeof inlet,grid:number,cf:number,save=false,firstOrder=false){
 const x0=inlet[id],n=Math.ceil((wall-x0)/grid),dx=(wall-x0)/n
 const tile=new SurfTile(n,dx,2)
 const obs=rows.filter(v=>v.startsWith(id+',')).map(v=>v.split(',').slice(1).map(Number))
 assert.equal(obs.length,600)
 assert.ok(obs.every(r=>r.length===8&&r.every(Number.isFinite)))
 const base=obs[0].map((_,i)=>sum(obs.slice(0,20).map(r=>r[i]))/20)
 const level=(i:number,j=1)=>obs[i][j]-base[j]
 const inputPeak=obs.reduce((k,_,i)=>level(i)>level(k)?i:k,0)
 const start=inputPeak-40,end=inputPeak+240
 const {state,edge}=tile
 for(let k=0;k<2*n;k++){
  state[k*5]=bed(x0+(k%n+.5)*dx)
  state[k*5+1]=-state[k*5]
 }
 const value=(j:number)=>state[5*j]+state[5*j+1]
 const holdout=gauges.map(()=>({calc:[] as number[],data:[] as number[]}))
 let high=0,maxCfl=0
 for(let i=1;i<=end;i++){
  for(let q=0;q<5;q++){
   const eta=level(i-1)+(level(i)-level(i-1))*(q+.5)/5
   edge[0]=edge[3]=eta
   edge[1]=edge[4]=2*(Math.sqrt(g*(depth+eta))-Math.sqrt(g*depth))
   // Reflective sidewalls and downstream seawall, open inlet. No
   // airborne mass exchange in the transversely uniform flume.
   tile.advance(.01,firstOrder?30:14,cf,false)
   maxCfl=Math.max(maxCfl,tile.cfl)
   high=Math.max(high,value(n-1))
  }
  if(i<start)continue
  gauges.forEach((x,j)=>{
   const xi=(x-x0)/dx-.5,l=Math.floor(xi)
   const y=value(l)+(value(l+1)-value(l))*(xi-l)
   holdout[j].calc.push(y)
   holdout[j].data.push(level(i,j+2))
   if(save)series.push([id,dx,obs[i][0],j+5,level(i,j+2),y].join(','))
  })
 }
 const metrics=holdout.map(({calc,data},j)=>({gauge:j+5,x:gauges[j],...score(calc,data)}))
 const rmse=Math.sqrt(sum(metrics.map(m=>m.rmse**2))/metrics.length)
 assert.ok(tile.minDepth>=0&&maxCfl<.291&&Number.isFinite(rmse))
 return {id,grid,dx,n,cf,method:firstOrder?'HLL':'MUSCL-Hancock',inputPeak:level(inputPeak),period:[obs[start][0],obs[end][0]],
  rmse,high,wallMeasured:{a:.0274,b:.4572,c:.2743}[id],maxCfl,metrics}
}
const tests=[]
for(const id of ['a','b','c'] as const){
 for(const grid of [.116,.058,.029,.0145]){
  const r=compare(id,grid,.022,grid===.116||grid===.0145)
  tests.push(r)
  console.log(id,r.dx.toFixed(4),'RMSE mm',+(r.rmse*1000).toFixed(3),'wall m',+r.high.toFixed(4),'vs',r.wallMeasured)
 }
 tests.push(compare(id,.029,0),compare(id,.116,.022,false,true))
}
writeFileSync('reports/surf-gauges.csv',series.join('\n')+'\n')
writeFileSync('reports/surf-benchmark.json',JSON.stringify({source,file,units:'m, s',tests},null,2)+'\n')
