import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {Lab} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
const lab=new Lab(fleet,{chart:0})
const count=lab.w.bodies.length
assert.equal(count,30)
assert.equal(lab.w.bodies.filter(b=>b.id.startsWith('air')).length,6)
const schedule=new Map<number,[string,number]>([[3,['form',1]],[16,['gust',1]],[26,['form',2]],[42,['spread',2.25]],[56,['altitude',3.1]],[63,['cruise',1.8]],[71,['form',0]]])
let minGap=Infinity,contacts=0
const checkpoints=[]
for(let i=0;i<90*30;i++){
 const a=schedule.get(i/30)
 if(a)lab.act(...a)
 lab.step()
 const v=lab.read()
 minGap=Math.min(minGap,v.nearest)
 contacts+=v.contacts
 if([15,25,41,55,70,90].includes((i+1)/30))checkpoints.push({seconds:(i+1)/30,error:v.slotError,pattern:v.pattern,alt:v.fleetAlt,speed:v.fleetSpeed})
}
const replay=Lab.restore(fleet,lab.recipe())
assert.deepEqual(replay.frame().bodies,lab.frame().bodies)
const sixty=new Lab(fleet,{chart:0},60)
for(let i=0;i<90*60;i++){
 const a=schedule.get(i/60)
 if(a)sixty.act(...a)
 sixty.step()
}
assert.deepEqual(sixty.frame().bodies,lab.frame().bodies)
const result={count,minGap,contacts,checkpoints,replayMatch:true,recordRateMatch:true}
console.log(result)
assert.ok(contacts===0&&minGap>1.55&&checkpoints.every(v=>v.error<.15))
writeFileSync('reports/fleet.json',JSON.stringify(result,null,2)+'\n')
