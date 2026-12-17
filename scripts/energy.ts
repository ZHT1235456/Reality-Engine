import {writeFileSync,readFileSync,mkdirSync} from 'node:fs'
import {testPack,type EnergyJob} from '../reference/energy.ts'
import {conditions} from '../src/experiments/conditions.ts'
const jobs:EnergyJob[]=[]
for(const [name,params] of conditions.thermal)jobs.push({label:name,scene:'thermal',seconds:720,params})
for(const [name,params] of conditions.endurance)jobs.push({label:name,scene:'endurance',seconds:24,params})
jobs.push({label:'恒流放电 · Ah',scene:'thermal',seconds:720,params:{reading:1}},
 {label:'自由悬停 · 关闭地效前馈',scene:'endurance',seconds:24,params:{compensate:0}})
for(const hz of [480,960])jobs.push({label:'弱片 · '+hz+' Hz',scene:'endurance',seconds:14,hz,params:conditions.endurance[1][1]})
for(const resolution of [1,2,3,4])for(const hz of resolution===1?[1,2,4,8]:[1])
 jobs.push({label:'接触高阻 · '+resolution+' 倍网格 · '+hz+' Hz',scene:'thermal',seconds:72,hz,params:{...conditions.thermal[2][1],resolution}})
for(const [name,params] of [['Wh 读法',{}],['Ah 读法',{reading:1}],['2 号剩 63%',{capacity:63}],['2 号极耳高阻',{tab:16}],['载重 420 g',{payload:.42}]] as [string,Record<string,number>][])
 jobs.push({label:'耗尽试验 · '+name,scene:'endurance',seconds:1500,params,untilContact:true})
mkdirSync('reports/runs/energy-face',{recursive:true})
const table=jobs.map((j,id)=>{
 const path='reports/runs/energy-face/'+id+'.json'
 if(process.argv.includes('--reuse'))return JSON.parse(readFileSync(path,'utf8')) as ReturnType<typeof testPack>
 const a=testPack(j)
 console.log(id,j.label,a.steps,a.peak.toFixed(4),a.balance.toExponential(3),a.restricted,a.contact,a.ms.toFixed())
 writeFileSync(path,JSON.stringify(a))
 return a
})
writeFileSync('reports/energy.json',JSON.stringify({node:process.version,jobs,table})+'\n')
