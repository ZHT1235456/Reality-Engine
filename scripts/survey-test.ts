import {selectMove,TrailPilot} from '../src/missions/trail-pilot.ts'
import {strict as assert} from 'node:assert'
import {rockRoute} from '../src/missions/rock-route.ts'
import {extreme,worstGate} from '../src/missions/survey.ts'
import {checkpoints} from '../src/environment/apron.ts'
const flat=rockRoute(()=>0)
assert.ok(flat.every(z=>z===0))
for(const side of [-1,1]){
 const route=rockRoute((x,z)=>x>2&&x<4&&z*side>.1?.04:0)
 assert.ok(route.some(z=>z*side<0))
 for(const i of [0,2,20,38,40])assert.equal(route[i],0)
 assert.ok(route.every((z,i)=>!i||Math.abs(z-route[i-1])<.051))
}
for(let i=0;i<4;i++){
 const readings=Object.fromEntries(checkpoints.map((c,k)=>['arrivalZ'+k,c.z+Number(k===i)*.1]))
 assert.equal(worstGate(readings),i)
 assert.equal(extreme({mean0:2,mean1:3,mean2:4,mean3:5,['mean'+i]:1},4,-1),i)
}
console.log('survey branches passed')

assert.equal(selectMove(.02,.2,false,true),2)
assert.equal(selectMove(.12,.2,true,true),1)
assert.equal(selectMove(-.08,.04,false,true),3)
assert.equal(selectMove(-.08,.04,false,false),4)
assert.equal(selectMove(-.08,.12,false,true),4)
for(const side of [-1,1]){
 const pilot=new TrailPilot((x,z)=>Math.abs(x-3)<.28&&Math.abs(z-side*.16)<.12?.16:0)
 assert.ok(side*pilot.path[12]<0)
}
console.log('trail choices passed')
