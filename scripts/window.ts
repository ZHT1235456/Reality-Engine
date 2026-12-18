import {strict as assert} from 'node:assert'
import {Director} from '../src/missions/director.ts'
import {plans} from '../src/missions/plans.ts'
const plan=plans.find(p=>p.id==='tideLine')!
const d=new Director(plan,{observation:1.2,rounds:1})
function feed(time:number,ready=true){
 d.t=time
 return d.sample({time,value:[1]},ready,3,.2)
}
for(const t of [0,.1,.2,.2])assert.equal(feed(t),false)
assert.equal(d.validTime,.2)
feed(.3,false)
for(const t of [1,1.1,2,2.1])assert.equal(feed(t),false)
assert.ok(Math.abs(d.validTime-.4)<1e-9)
assert.equal(feed(2.2),true)
d.complete()
assert.equal(d.validTime,0)
assert.ok(Math.abs(d.events.valid0-.5)<1e-9)
console.log('sampling gate passed')
