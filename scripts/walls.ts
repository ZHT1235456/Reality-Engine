import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {wetGeometry} from '../src/geometry/wetted.ts'
import {LiquidSurface} from '../src/geometry/liquid-surface.ts'
import {tank} from '../src/experiments/tank.ts'
import {Lab} from '../src/experiments/lab.ts'
const kernel=(file:string)=>createHash('sha256').update(readFileSync(file,'utf8').replaceAll('\r\n','\n')).digest('hex')
function sample(method:number,n:number,seed:number){
 const l=new Lab(tank,{n,method,seed,kernel:0}),net=new LiquidSurface(l.rig.grid!.liquid!)
 const last=seed?0:120
 const hash=createHash('sha256')
 const rows=[]
 for(let i=0;i<=last;i++){
  if(i)l.step()
  const f=l.frame(),x=f.field!.x
  hash.update(Buffer.from(x.buffer,x.byteOffset,x.byteLength)).update(JSON.stringify(f.values))
  const t=performance.now()
  net.update(x)
  const ms=performance.now()-t
  rows.push({tick:i,ms,triangles:net.length/3,physical:f.values.volume*.001,...wetGeometry(net)})
 }
 return {method,n,seed,pitch:net.spec.pitch,spacing:net.spacing,hash:hash.digest('hex'),rows}
}
const fixed=[0,3].flatMap(method=>[5,6,7,8].map(n=>sample(method,n,1)))
const move=sample(0,6,0)
const run={code:kernel('src/geometry/liquid-surface.ts'),fixed,move}
const baseline='reports/walls-original.json'
if(process.argv.includes('--baseline')){
 writeFileSync(baseline,JSON.stringify(run,null,2)+'\n',{flag:'wx'})
 console.log('Baseline',run.code)
 process.exit()
}
const old=JSON.parse(readFileSync(baseline,'utf8')) as typeof run
assert.equal(old.move.hash,move.hash)
fixed.forEach((x,i)=>assert.equal(x.hash,old.fixed[i].hash))
const f=(x:number)=>x.toFixed(5)
const table=(record:typeof fixed[number])=>{
 const a=record.rows[0]
 return [record.method?'DFSPH':'APIC',record.n,(1000*record.spacing).toFixed(3),f(1000*Math.max(...a.edge)),f(1000*Math.max(...a.corner)),f(a.wall[2]),f(a.wet),f(100*(a.volume/a.physical-1))]
}
const cases=[['基线',old],['当前',run]] as const
const doc=['# 水槽内壁与液体网格','',
 '尺寸 1.50 × 0.90 × 0.30 m，底面高程 0.06 m。静水深 0.30 m，解析液体体积 0.135 m³，底面 0.45 m²，四侧浸没面积合计 1.08 m²。初始润湿总面积 1.53 m²。静水采用初始均匀点阵。','',
 '边距列取四条底边分别到最近网格顶点的距离的最大值，角距列同理对四个底角测量。以三顶点均在内壁平面上来累计壁面面积，允许 0.2 µm 的坐标舍入。几何体积由有向三角面求和，与粒子核算体积比较。','',
 '| 版本 | 方法 | 分格 | 显示间距 mm | 边距 mm | 角距 mm | 贴底 m² | 全壁 m² | 体积偏差 % |',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|',
 ...cases.flatMap(([label,r])=>r.fixed.map(record=>'| '+[label,...table(record)].join(' | ')+' |')),'',
 '## 动态水柱','',
 '默认单侧溃流，APIC，60 Hz，共 121 帧。两版粒子位置及测量通道按帧组合的 SHA-256 相同，几何误差单列。瞬态润湿面积为当前重建估计，缺乏实验真值。','',
 '| 版本 | 步 | 重建三角数 | 贴底 m² | 右壁 m² | 顶盖 m² | 体积偏差 % |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ...cases.flatMap(([label,r])=>[0,12,24,39,53,54,60,90,120].map(t=>{
  const a=r.move.rows[t]
  return '| '+[label,t,a.triangles,f(a.wall[2]),f(a.wall[1]),f(a.wall[3]),f(100*(a.volume/a.physical-1))].join(' | ')+' |'
 })),'',
 ...cases.map(([label,r])=>{
  const a=r.move.rows,e=a.map(b=>Math.abs(b.volume/b.physical-1))
  return label+'最大越界 '+f(Math.max(...a.map(b=>b.outside))*1e6)+' µm，体积平均绝对相对偏差 '+f(100*e.reduce((s,x)=>s+x,0)/a.length)+'%，峰值 '+f(100*Math.max(...e))+'%。'
 }),'',
 '运行 `node scripts/walls.ts` 复算[当前数据](walls.json)并和[旧网格记录](walls-original.json)核对输入。旧数据由 d868448 的 liquid-surface.ts 生成。数值时间与几何重建分开，几何不用于求解。']
writeFileSync('reports/walls.md',doc.join('\n')+'\n')
writeFileSync('reports/walls.json',JSON.stringify(run,null,2)+'\n')
console.log(doc.slice(-4))
