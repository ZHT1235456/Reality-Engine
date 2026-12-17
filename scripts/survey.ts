import {readFileSync,writeFileSync} from 'node:fs'
import {trial,type Job} from '../reference/survey.ts'
const jobs:Job[]=JSON.parse(readFileSync('data/survey-batch.json','utf8'))
for(const seed of [41,53,67,71,97,103,109,127,137,149,163,179,193,221,229,233])jobs.push({label:'噪声种子 '+seed,seconds:7,params:{pixels:0,seed}})
for(const [i,seed] of [18,22,46,58,74,150,253,402,411,427,882,896].entries())jobs.push({
 label:'留出组合 '+seed,seconds:10,params:{pixels:0,seed,wall:5.2+1.3*(i%4),target:1.65+.9*(i%3),margin:.45+.18*(i%5),offset:(i%3-1)*.295,noise:1+.2*(i%4),latency:30+25*(i%5)}
})
const path='reports/survey.json'
const results:ReturnType<typeof trial>[]=process.argv.includes('--reuse')?JSON.parse(readFileSync(path,'utf8')).results:jobs.map(j=>{
 const t=trial(j)
 console.log(t.label,t.ms.toFixed(1),t.driving.trueGap,t.nav.estimate.rmse,t.bad,t.arrival.max,t.driving.wallImpulse)
 return t
})
if(results.length!==jobs.length)throw Error('Incomplete table')
if(!process.argv.includes('--reuse'))writeFileSync(path,JSON.stringify({node:process.version,jobs,results},null,2)+'\n')
await import('../reference/parking-report.ts').then(m=>m.publish(results))
