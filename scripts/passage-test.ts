import {writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {Lab} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {PassagePlanner,islands,solvePassage} from '../src/missions/passage.ts'
const blank=new PassagePlanner()
blank.observe([],islands(1),0,1.95)
assert.equal(blank.known.length,0)
assert.ok(solvePassage([{x:5,z:0,r:12}],2).blocked)
const results=[]
for(const chart of [1,2]){
 const lab=new Lab(fleet,{chart}),terrain=islands(chart)
 const boats=lab.w.bodies.filter(b=>b.mass>0&&!b.id.startsWith('air'))
 assert.equal(boats.length,24)
 let foamFrames=0,peakAir=0,peakPower=0,highest=0,peakWakeLoad=0,maxRoll=0,maxPitch=0
 let gap=Infinity,nearest=Infinity,contacts=0,risks=0,lead=Infinity
 const turns:number[]=[],phases:number[]=[],recover:number[]=[]
 for(let i=0;i<160*30;i++){
  if(chart===2&&i===30*30)lab.act('gust',1)
  if(chart===2&&i===29*30)boats[2].impulse([0,0,.9*boats[2].mass])
  lab.step()
  const v=lab.read()
  if(phases.at(-1)!==v.navPhase){
   phases.push(v.navPhase)
   if(i&&v.navPhase===0)recover.push(v.slotError)
  }
  if(v.spray)foamFrames++
  peakAir=Math.max(peakAir,v.spray);peakPower=Math.max(peakPower,v.surfPower);highest=Math.max(highest,v.sprayHigh)
  peakWakeLoad=Math.max(peakWakeLoad,v.wakeForce);maxRoll=Math.max(maxRoll,Math.abs(v.shipRoll));maxPitch=Math.max(maxPitch,Math.abs(v.shipPitch))
  contacts+=v.contacts;risks+=v.risks
  nearest=Math.min(nearest,v.nearest)
  const x=boats.reduce((s,b)=>s+b.p[0]/24,0)
  if(turns.length<3&&x>=terrain[3*turns.length].x)turns.push(boats.reduce((s,b)=>s+b.p[2]/24,0))
  for(const b of boats)for(const a of terrain)gap=Math.min(gap,Math.hypot(b.p[0]-a.x,b.p[2]-a.z)-a.r-Math.hypot(.73,.38))
  lead=Math.min(lead,...lab.w.bodies.filter(b=>b.id.startsWith('air')).map(b=>b.p[0]-x))
 }
 const {knownReefs,slotError,surfMassError,surfCfl,breakWork,sprayEmitted}=lab.read()
 assert.equal(lab.read().spraySaturated,0)
 assert.ok(surfMassError<1e-8&&surfCfl<=.291&&breakWork>0&&sprayEmitted>0&&highest>.02&&peakWakeLoad>0)
 results.push({chart,knownReefs,lead,contacts,gap,nearest,turns,phases,risks,recover,slotError,
  foamFrames,peakAir,peakPower,highest,peakWakeLoad,maxRoll,maxPitch,surfMassError,surfCfl,breakWork,sprayEmitted})
 console.log(results.at(-1))
 if(chart===2)assert.ok(risks>0)
 assert.ok(lead>8&&contacts===0&&gap>0&&knownReefs===9&&slotError<.1)
 assert.ok(turns.length===3&&turns.every((z,i)=>z*(chart===1?-1:1)*(-1)**i>4))
 assert.equal(recover.length,3)
 assert.ok(recover.every(x=>x<.15))
}
writeFileSync('reports/passage.json',JSON.stringify(results,null,2)+'\n')
