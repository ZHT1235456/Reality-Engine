import {Lab} from '../src/experiments/lab.ts'
import {quadruped} from '../src/experiments/legged.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {terrainHeight} from '../src/environment/terrain.ts'
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
const lab=new Lab(quadruped,entryParameters('quadruped'),240)
const terrain=lab.rig.terrain!
assert.ok(terrain.trail&&!terrain.deck)
let lo=Infinity,hi=-Infinity,minZ=Infinity,maxZ=-Infinity,air=0,landed=false,actions=0,peak=0
for(let i=0;i<240*16;i++){
 lab.step()
 const frame=lab.frame(),v=frame.values,p=frame.bodies.base.p,h=terrainHeight(terrain,p[0],p[2])
 lo=Math.min(lo,h);hi=Math.max(hi,h)
 minZ=Math.min(minZ,v.z);maxZ=Math.max(maxZ,v.z)
 peak=Math.max(peak,v.peakTilt)
 actions|=1<<v.maneuver
 if(v.maneuver===3&&v.support===0)air+=1/240
 landed||=!!v.jumpClear
 if(v.tripped)break
}
const end=lab.frame().values
const row={seconds:16,actions,air,landed,minZ,maxZ,peak,x:end.x,y:end.y,speed:end.speed,lo,hi}
console.log(row)
assert.ok(end.x>8.5&&end.speed>.3&&hi-lo>.06&&landed&&air>.05&&actions===15&&minZ<-.15&&maxZ>.15&&!end.tripped)
writeFileSync('reports/solo/trail.json',JSON.stringify(row,null,2)+'\n')
