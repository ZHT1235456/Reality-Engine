import {diagnosis} from '../src/missions/record.ts'
import {operations} from '../src/experiments/operations.ts'
import {solo} from '../src/experiments/solo.ts'
import {Lab} from '../src/experiments/lab.ts'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('reports/solo',{recursive:true})
for(const d of operations.filter(x=>process.argv.length===2||process.argv.includes(x.id))){
 const lab=new Lab(d,solo(d.id),10),m=lab.rig.mission!
 let minZ=Infinity,maxZ=-Infinity
 while(!m.ended){
  lab.step()
  minZ=Math.min(minZ,m.z);maxZ=Math.max(maxZ,m.z)
 }
 const v=lab.frame().values
 const row={id:d.id,route:m.route,...(m.route?{minZ,maxZ}:{}),leftPeak:v.opLeftPeak,rightPeak:v.opRightPeak,inputs:lab.p,seconds:m.t,wh:m.energy,path:m.path,fault:m.fault,events:m.events}
 console.log(d.id,m.t,m.energy,m.fault,m.index,m.count)
 writeFileSync('reports/solo/'+d.id+'.json',JSON.stringify(row,null,2)+'\n')
 if((d.id==="relayRun"&&!(v.opLeftPeak>0&&v.opRightPeak>0))||!diagnosis(m.plan,lab.p,m.events).length||!lab.p.survey||m.fault||lab.p.observation!==0||m.reached!==m.period)process.exitCode=1
}
