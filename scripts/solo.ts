import {operations} from '../src/experiments/operations.ts'
import {solo} from '../src/experiments/solo.ts'
import {Lab} from '../src/experiments/lab.ts'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('reports/solo',{recursive:true})
for(const d of operations.filter(x=>process.argv.length===2||process.argv.includes(x.id))){
 const lab=new Lab(d,solo(d.id),10),m=lab.rig.mission!
 while(!m.ended)lab.step()
 const row={id:d.id,inputs:lab.p,seconds:m.t,wh:m.energy,path:m.path,fault:m.fault,events:m.events}
 console.log(d.id,m.t,m.energy,m.fault,m.index,m.count)
 writeFileSync('reports/solo/'+d.id+'.json',JSON.stringify(row,null,2)+'\n')
 const valid=Object.entries(m.events).reduce((s,[k,v])=>s+(k.startsWith("valid")?v:0),0)
 if(valid<59.999||m.fault||m.t<60||m.reached!==m.period)process.exitCode=1
}
