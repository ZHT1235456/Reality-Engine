import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {Lab} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {conditions,conditionIndex} from '../src/experiments/conditions.ts'

function run(p:Record<string,number>,seconds:number){
 const l=new Lab(fleet,p),worst={load:0,roll:0,pitch:0,peakAir:0,peakSpeed:0}
 let contacts=0,closest=Infinity,record=0,level=0,jet=0
 for(let i=0;i<seconds*30;i++){
  l.step()
  const f=l.frame(),s=f.values
  assert.ok(Object.values(s).every(Number.isFinite))
  for(const a of f.surf??[])record+=a.cells.byteLength+a.drops.byteLength
  worst.load=Math.max(worst.load,s.wakeForce)
  worst.roll=Math.max(worst.roll,Math.abs(s.shipRoll))
  worst.pitch=Math.max(worst.pitch,Math.abs(s.shipPitch))
  worst.peakAir=Math.max(worst.peakAir,s.spray)
  worst.peakSpeed=Math.max(worst.peakSpeed,s.fleetSpeed)
  contacts+=s.contacts
  closest=Math.min(closest,s.nearest)
  level+=s.wakeEta**2
  jet+=s.wakeJet**2
 }
 const end=l.read()
 const row={p,seconds,contacts,closest,...worst,levelRmsMm:Math.sqrt(level/(seconds*30)),jetRms:Math.sqrt(jet/(seconds*30)),
  maxCfl:end.surfCfl,waterResidual:end.surfMassError,saturation:end.spraySaturated,recordMiB:record/2**20,
  reefs:end.knownReefs,progress:end.x,finalSpeed:end.fleetSpeed,finalRoll:end.shipRoll,finalPitch:end.shipPitch}
 console.log(row)
 assert.ok(row.waterResidual<1e-8&&row.maxCfl<=.291&&row.saturation===0)
 assert.ok(row.progress>0&&row.peakSpeed<5&&row.roll<40&&row.pitch<40)
 return row
}
for(const [i,[,values]] of conditions.fleet.entries())assert.equal(conditionIndex(fleet,new Lab(fleet,values).p),i)
const result=[run({wave:.22,shortSea:50,windDir:152,cruise:2.4},40),
 run({chart:2,cruise:.6,wave:.035,shortSea:15},12)]
for(const interaction of [0,1,2,3]){
 const r=run({chart:0,wave:0,shortSea:0,interaction},8)
 if(interaction===0)assert.equal(r.load,0)
 else assert.ok(r.load>0)
 if(interaction===1)assert.equal(r.jetRms,0)
 if(interaction===3)assert.ok(r.jetRms>0&&r.levelRmsMm>0)
 result.push(r)
}
writeFileSync('reports/fleet-seastates.json',JSON.stringify(result,null,2)+'\n')
