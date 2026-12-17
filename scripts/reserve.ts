import {writeFileSync} from 'node:fs'
import {layout,run,type Run} from './shoal.ts'
import {batch} from './parallel.ts'
import type {Values} from '../src/experiments/lab.ts'

const fresh=[1376,4472,8612,12653,13371,15270,19425,23561,25193,26626,27308,32055,35383,45871,47665,59411]
const sample=(seed:number,i:number):Values=>({
 seed,temperature:3+(i*11)%31,salinity:(i*17+8)%39,depth:.96+.216*(i%4),shoal:.057+.009*((i*3+2)%5),
 target:.935+.14*(i%4),echoLag:55+33*(i%5),noise:.72+.22*((i+1)%5),
 wind:.85+.73*(i%5),gust:.175*(i%4),bearing:i%2?-67:112,stream:.026+.029*((3*i+1)%6),streamDir:i%3?85:-108,
 wave:.008+.0065*((7*i+3)%6),period:1.35+.19*(i%6),waveDir:i%2?130:-80,payload:.65+1.25*(i%5),dropout:(i%6)*3
})
const base:Run[]=fresh.map((seed,i)=>({set:'复验',label:'W'+(i+1),duration:10,p:sample(seed,i)}))
const outage:Run[]=[1074,3307,12323,23419,34028,56271].map((seed,i)=>({
 set:'失压',label:'T'+(i+1),duration:9,p:{...sample(seed,i+8),target:1.16+.15*(i%3)},
 switches:[[2.5+.375*(i%3),'blackout',1]]
}))
const known:Run[]=[
 {set:'已见',label:'原始断电',p:{},duration:10,switches:[[3,'blackout',1]]},
 {set:'已见',label:'原始横浪',p:{wave:.085,waveDir:90,period:1.2,stream:.2},duration:10}]
const jobs=[...base,...outage,...known].flatMap(t=>[3,4].map(policy=>({...t,p:{...t.p,policy}})))
const runs=await batch(import.meta.url,jobs,run,Number(process.env.RE_WORKERS??3))
if(runs)writeFileSync('reports/reserve.json',JSON.stringify({layout,runs})+'\n')
