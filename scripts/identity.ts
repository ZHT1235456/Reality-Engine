import {Lab,type Values} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
type Hash={id:string;n:number;p?:Values;state:string;all:string;count:number}
const base=JSON.parse(readFileSync('reference/rigid-hashes.json','utf8')) as {commit:string;node:string;cpu:string;rows:Hash[]}
const rows=[]
const lines=['# 刚体计算 · 二进制回归','',
 '数值基线为本项目提交 `'+base.commit+'`，Node '+base.node+'，'+base.cpu+'。当前重算环境 Node '+process.version+' / '+process.platform+' '+process.arch+'。命令为 `node scripts/identity.ts`。参考文件 [rigid-hashes.json](../reference/rigid-hashes.json) 仅包含初始化参数、步数、事件点数与两组 SHA-256。','',
 '每步采样世界中所有刚体的 p、q、v、ω、L、a、α，保持原顺序，按 IEEE 754 双精度本机字节序连接，第二组为测量通道与逐点接触事件的紧凑 JSON 序列。基线和此处运行均为小端。位级一致用于检查重构，不能证明物理模型或测量有效。不同运行时的超越函数细节、通道增删与主动模型修订均可能改变摘要。','',
 '| 组 | 场景 | 步数 | 接触行 | 刚体二进制 | 读数与事件 |',
 '|---:|---|---:|---:|---|---|']
let total=0,nEvents=0,ok=0
for(const [i,old] of base.rows.entries()){
 const {id,n,p}=old
 const l=new Lab(getExperiment(id),p??{})
 const state=createHash('sha256'),all=createHash('sha256')
 let count=0
 for(let k=0;k<n;k++){
  l.step()
  const raw=l.w.bodies.flatMap(b=>[...b.p,...b.q,...b.v,...b.w,...b.L,...b.a,...b.alpha])
  state.update(Buffer.from(new Float64Array(raw).buffer))
  all.update(JSON.stringify([l.read(),l.w.events]));count+=l.w.events.length
 }
 const result={id,n,p,count,state:state.digest('hex'),all:all.digest('hex')}
 const first=result.state===old.state,second=result.all===old.all&&count===old.count
 if(first&&second)ok++
 rows.push(result)
 total+=n;nEvents+=count
 lines.push('| '+[i+1,id,n,count,first?'一致':'不同',second?'一致':'不同'].join(' | ')+' |')
 console.log(id,n,first&&second?'一致':'不同')
}
lines.push('',total+' 步，'+nEvents+' 行接触。两类摘要均一致的有 '+ok+' / '+rows.length+' 组。')
writeFileSync('reports/identity.json',JSON.stringify({base:base.commit,node:process.version,rows},null,2)+'\n')
writeFileSync('reports/identity.md',lines.join('\n')+'\n')
if(ok!==rows.length)process.exitCode=1
