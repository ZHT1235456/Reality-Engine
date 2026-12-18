import {Lab} from '../src/experiments/lab.ts'
import {quadruped} from '../src/experiments/legged.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {terrainHeight} from '../src/environment/terrain.ts'
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
const lab=new Lab(quadruped,entryParameters('quadruped'),240)
const terrain=lab.rig.terrain!
assert.ok(terrain.trail&&!terrain.deck)
let lo=Infinity,hi=-Infinity
for(let i=0;i<240*8;i++){
 lab.step()
 const p=lab.frame().bodies.base.p,h=terrainHeight(terrain,p[0],p[2])
 lo=Math.min(lo,h);hi=Math.max(hi,h)
}
const end=lab.frame().values
const row={seconds:8,x:end.x,y:end.y,speed:end.speed,lo,hi}
console.log(row)
assert.ok(end.x>4&&end.speed>.3&&hi-lo>.06)
writeFileSync('reports/solo/trail.json',JSON.stringify(row,null,2)+'\n')
