import {strict as assert} from 'node:assert'
import {Lab} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {WaveGrid} from '../src/hydro/wavegrid.ts'
import {WaveSurface} from '../src/hydro/wave-surface.ts'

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

import {FleetWake} from '../src/hydro/fleet-wake.ts'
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
response.apply(p,n,1,[])
assert.ok(peak(response.foam)>.3)
for(let i=0;i<160;i++)lab.step()
const f=lab.frame(),trail=f.stern!
assert.equal(trail.length,51)
assert.equal(trail[0].length,1+24*7)
const run=()=>{
 surface.fill(sea,f.bodies.ship.p,f.time,p,n)
 const start=performance.now()
 response.apply(p,n,f.time,trail)
 return performance.now()-start
}
run()
const reference=p.slice()
assert.ok(peak(response.height)>.005&&peak(response.foam)>.2)
lab.step()
const ms=Array.from({length:10},run).sort((a,b)=>a-b)
assert.deepEqual(p,reference)
for(let i=0;i<n.length;i+=3)assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<1e-6)
console.log({peakMetres:peak(response.height),peakFoam:peak(response.foam),medianMs:ms[5]})

// Isolate each propeller on flat water from both terrain and hull waves.
const single=new FleetWake(surface.count,0)
function disk(left:number,right:number,age:number){
 surface.fill(grid,[0,0,0],0,p,n)
 single.apply(p,n,age,[new Float32Array([0,0,0,1,0,0,left,right])])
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
