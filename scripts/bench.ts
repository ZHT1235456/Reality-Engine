import {mkdirSync,writeFileSync} from 'node:fs'
import {cpus,totalmem,release} from 'node:os'
import {Lab} from '../src/experiments/lab.ts'
import {catalog,getExperiment} from '../src/experiments/catalog.ts'
const select=process.argv.slice(2),rows=[]
for(const d of select.length?select.map(id=>getExperiment(id)):catalog){
 const n=Math.min(Math.ceil(d.duration*d.hz),Math.max(240,Math.min(1200,d.hz*3)))
 const warm=new Lab(d)
 for(let i=0;i<Math.min(80,n);i++)warm.step()
 const times:number[]=[],lab=new Lab(d)
 const start=performance.now(),cpu=process.cpuUsage()
 for(let i=0;i<n;i++){const t=performance.now();lab.step();times.push(performance.now()-t)}
 const seconds=(performance.now()-start)/1000,elapsed=process.cpuUsage(cpu)
 const row={id:d.id,name:d.name,steps:n,hz:d.hz,bodies:lab.w.bodies.length,meanMs:seconds*1000/n,p95Ms:times.sort((a,b)=>a-b)[Math.ceil(.95*n)-1],rtf:n*lab.dt/seconds,cpuMs:(elapsed.user+elapsed.system)/1000,rssMiB:process.memoryUsage().rss/2**20}
 rows.push(row)
 console.log(d.id,row.meanMs.toFixed(4)+' ms/step',row.rtf.toFixed(2)+'x')
}
const info={timestamp:new Date().toISOString(),os:process.platform+' '+release(),arch:process.arch,node:process.version,cpu:cpus()[0].model,logical:cpus().length,memoryGiB:totalmem()/2**30}
const lines=['# CPU 无界面基准','',info.timestamp+' · '+info.os+' · '+info.arch+' · '+info.node,'',info.cpu+' · '+info.logical+' 逻辑处理器 · '+info.memoryGiB.toFixed(1)+' GiB','',
 '固定场景默认参数，至多 80 步预热，另建初态后测试。只计求解和系统钩子，不含数据复制、画图与写文件。RTF = 模拟时长 / 墙钟时长。RSS 取各场景结束时的进程驻留集，含前一场景可能尚未回收的对象。CPU 时间取进程用户态与内核态总和。单次计时受电源、温度、垃圾回收和后台负载影响。','',
 '| 场景 | Hz | 刚体数 | 步数 | 均值 ms | P95 ms | RTF | CPU ms | RSS MiB |','|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...rows.map(r=>'| '+[r.name,r.hz,r.bodies,r.steps,r.meanMs.toFixed(4),r.p95Ms.toFixed(4),r.rtf.toFixed(2),r.cpuMs.toFixed(1),r.rssMiB.toFixed(1)].join(' | ')+' |')]
mkdirSync('reports',{recursive:true})
const path='reports/bench'+(select.length?'-'+select.join('-'):'')
writeFileSync(path+'.md',lines.join('\n')+'\n')
writeFileSync(path+'.json',JSON.stringify({info,rows},null,2)+'\n')
