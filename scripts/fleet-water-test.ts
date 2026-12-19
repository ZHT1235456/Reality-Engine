import {writeFileSync} from 'node:fs'
import {sourceStride,FleetField} from '../src/hydro/fleet-field.ts'
import {Coast} from '../src/hydro/coast.ts'
import {islands} from '../src/missions/passage.ts'
import {FleetWake} from '../src/hydro/fleet-wake.ts'
import {strict as assert} from 'node:assert'
import {Lab} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {WaveSurface} from '../src/hydro/wave-surface.ts'
import {ReefGrid} from '../src/hydro/reef.ts'
import {coastalSamples,reefVertices,waterIndices} from '../src/view/shore-grid.ts'

for(const shortSea of [0,32,50]){
 const lab=new Lab(fleet,{shortSea})
 const {spec,wave}=lab.rig.ocean!
 const grid=new WaveGrid(spec,wave,256),surface=WaveSurface.fleet()
 const p=new Float32Array(3*surface.count**2),n=new Float32Array(p.length)
 assert.equal(grid.incident.train.ripples.length,shortSea?16:0)
 assert.equal(grid.incident.train.resolved.length,shortSea?10:0)
 let err=0
 for(const t of [0,1.2,75.8]){
  surface.fill(grid,[t*1.25,0,6],t,p,n)
  for(let i=0;i<p.length;i+=3){
   err=Math.max(err,Math.abs(p[i+2]-grid.incident.level(p[i],-p[i+1],t)))
   assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<1e-6)
  }
 }
 console.log({shortSea,maxElevationError:err})
 assert.ok(err<.00001)
}

const lab=new Lab(fleet),ocean=lab.rig.ocean!
const grid=new WaveGrid(ocean.spec,ocean.wave,256),surface=WaveSurface.fleet()
const p=new Float32Array(3*surface.count**2),n=new Float32Array(p.length)
const response=new FleetWake(surface.count,1)
function peak(a:Float32Array){return a.reduce((m,v)=>Math.max(m,Math.abs(v)),0)}
grid.incident.amplitude=0
grid.incident.train.resolved=[]
surface.fill(grid,[38,0,0],0,p,n)
response.apply(p,n,0,[])
assert.equal(peak(response.foam),0)
const sea=new WaveGrid(ocean.spec,ocean.wave,256)
surface.fill(sea,[38,0,0],1,p,n)
const coast=new Coast(islands(1),sea.incident)
for(let i=1;i<=360;i++)coast.step(i/120,38,response.field,3)
surface.fill(sea,[38,0,0],3,p,n)
response.apply(p,n,3,[],coast.snapshot())
assert.ok(peak(response.foam)>.3)
for(let i=0;i<160;i++)lab.step()
const f=lab.frame(),trail=f.stern!
assert.equal(trail.length,50)
assert.equal(trail[0].length,1+24*sourceStride)
const run=(target=response)=>{
 surface.fill(sea,f.bodies.ship.p,f.time,p,n)
 const start=performance.now()
 target.apply(p,n,f.time,trail)
 return performance.now()-start
}
run()
const reference=p.slice()
assert.ok(peak(response.height)>.005&&peak(response.foam)>.2)
lab.step()
const scalar=new FleetWake(surface.count,1,false)
assert.ok(response.native)
const ms:number[]=[],js:number[]=[]
run(scalar)
for(let i=0;i<24;i++){
 if(i%2===0){ms.push(run());js.push(run(scalar))}
 else{js.push(run(scalar));ms.push(run())}
}
const distribution=(a:number[])=>{
 a.sort((a,b)=>a-b)
 return {median:.5*(a[11]+a[12]),p95:a[22]}
}
const performanceMs={simd:distribution(ms),scalar:distribution(js)}
let deltaLevel=0,deltaFoam=0
for(let k=0;k<response.foam.length;k++){
 deltaLevel=Math.max(deltaLevel,Math.abs(response.height[k]-scalar.height[k]))
 deltaFoam=Math.max(deltaFoam,Math.abs(response.foam[k]-scalar.foam[k]))
}
assert.ok(deltaLevel<.000025&&deltaFoam<.002)
assert.deepEqual(p,reference)
for(let i=0;i<n.length;i+=3)assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<1e-6)
console.log({peakMetres:peak(response.height),peakFoam:peak(response.foam),performanceMs,deltaLevel,deltaFoam})

// Isolate each propeller on flat water from both terrain and hull waves.
const single=new FleetWake(surface.count,0)
function disk(left:number,right:number,age:number){
 surface.fill(grid,[0,0,0],0,p,n)
 single.apply(p,n,age,[new Float32Array([0,0,0,1,0,0,left,right,.02,.02,1,1,0,-.56,-.258,-.56,.258])])
 let port=0,starboard=0
 for(let i=0;i<single.foam.length;i++){
  if(p[3*i+1]>0)port+=single.foam[i]
  else starboard+=single.foam[i]
 }
 return {port,starboard}
}
const left=disk(9,0,.2),right=disk(0,9,.2)
assert.ok(left.port>1&&left.port>10*left.starboard)
assert.ok(right.starboard>1&&right.starboard>10*right.port)
assert.deepEqual(disk(0,0,.2),{port:0,starboard:0})
assert.deepEqual(disk(9,9,5.1),{port:0,starboard:0})
const fast=new Lab(fleet,{},60)
for(let i=0;i<320;i++)fast.step()
assert.deepEqual(fast.frame().stern,trail)
console.log({isolatedPropellers:true,decay:true,historyRateMatch:true})

// Compare both selectable GPU attributes to direct analytic evaluations.
// Cover all positions including the nonuniform mesh edges and the far sea.
const sample=new FleetField(islands(1))
sample.rebuild(trail,f.time)
const checks=[]
for(const mode of ['wake-level','wake-jet']){
 surface.fill(sea,f.bodies.ship.p,f.time,p,n)
 response.apply(p,n,f.time,trail,[],mode)
 let error=0,max=0,sum=0,samples=0
 for(let i=0;i<response.foam.length;i++){
  const w=sample.sample(p[3*i],-p[3*i+1])
  const target=mode==='wake-level'?1000*w.eta:Math.hypot(w.jetX,w.jetZ)
  const e=Math.abs(response.foam[i]-target)
  if(target||response.foam[i]){sum+=e*e;samples++}
  error=Math.max(error,e)
  max=Math.max(max,Math.abs(target))
 }
 const rmse=Math.sqrt(sum/samples)
 console.log({mode,samples,error,max,rmse})
 checks.push({mode,samples,error,max,rmse})
 assert.ok(samples>1000&&error/max<.002)
}
// Round-trip a just-wet 0.11 mm film through the actual 1 mm replay codec.
// Check the interior of the coastal blend, where no offshore wave is mixed
// in. Both surfaces share the same triangulation, so positive nodal depth
// also guarantees positive depth inside each fully wet triangle.
function shorelineCheck(){
 assert.deepEqual(waterIndices(2),[0,2,1,1,2,3])
 assert.equal(sea.n,coastalSamples)
 const step=sea.step,m=surface.count,mid=(m-1)/2
 let samples=0,minDepth=Infinity,maxDepth=0,maxDryHeight=-Infinity
 for(const chart of [1,2]){
  const wake=new FleetWake(m,chart,false)
  for(const [id,r] of islands(chart).entries()){
   const g=new ReefGrid(id,r),{n:count,dx,x0,z0,blend,bed,active}=g
   const {vertices}=reefVertices(g,step)
   const cells=new Uint16Array(active.length)
   const frame={id,time:0,cells,drops:new Int16Array()}
   for(const wet of [false,true]){
    if(wet)for(let i=0;i<active.length;i++)cells[i]=Math.min(1023,Math.max(1,512+Math.round((bed[active[i]]+.00011)*1000)))
    surface.fill(sea,[r.x,0,r.z],0,p,n)
    wake.apply(p,n,0,[],[frame])
    const center=3*mid*(m+1)
    for(let k=0;k<vertices.length;k+=3){
     const x=vertices[k],z=vertices[k+2],h=vertices[k+1]
     if(Math.abs(h)>.35)continue
     const i=Math.floor((x-x0)/dx),j=Math.floor((z-z0)/dx),l=j*count+i
     if(i<0||j<0||i>=count-1||j>=count-1||
        Math.min(blend[l],blend[l+1],blend[l+count],blend[l+count+1])!==1)continue
     const s=center+3*(Math.round((x-p[center])/step)+m*Math.round((z+p[center+1])/step))
     assert.ok(p[s]===x&&-p[s+1]===z,'Rock and water coordinates differ')
     const depth=p[s+2]-h
     if(wet){samples++;minDepth=Math.min(minDepth,depth);maxDepth=Math.max(maxDepth,depth)}
     else maxDryHeight=Math.max(maxDryHeight,depth)
    }
   }
  }
 }
 assert.ok(samples>10000&&minDepth>.000099&&maxDepth<.000611&&maxDryHeight<-.01799)
 return {samples,minDepth,maxDepth,maxDryHeight,units:'m'}
}
const shoreline=shorelineCheck()
console.log({shoreline})
writeFileSync('reports/fleet-raster.json',JSON.stringify({checks,performanceMs,deltaLevel,deltaFoam,size:surface.count,shoreline},null,2)+'\n')
