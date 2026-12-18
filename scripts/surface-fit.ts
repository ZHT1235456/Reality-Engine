/** Quantify what a water surface reconstruction changes and what it
 * cannot repair. Always solve from the stored initial conditions. */
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {cpus} from 'node:os'
import {Lab} from '../src/experiments/lab.ts'
import {tank} from '../src/experiments/tank.ts'
import {VolumeSurface} from '../src/geometry/water-fit.ts'
import {wetGeometry} from '../src/geometry/wetted.ts'
import {compareSurface,gapChecks,inspectWall} from '../tests/fit.ts'
import {digest} from '../src/native/surface-image.ts'

function series(method:number,n:number){
 const lab=new Lab(tank,{method,n}),spec=lab.rig.grid!.liquid!
 const raw=new VolumeSurface(spec),ts=new VolumeSurface(spec),wasm=new VolumeSurface(spec,undefined,true)
 raw.fit=false
 const frames:import('../src/experiments/fields.ts').GridArray[]=[],hash=createHash('sha256')
 for(let tick=0;tick<=120;tick++){
  if(tick)lab.step()
  const f=lab.frame(),x=f.field!.x
  hash.update(Buffer.from(x.buffer,x.byteOffset,x.byteLength)).update(JSON.stringify(f.values))
  frames.push(x)
 }
 const input=hash.digest('hex')
 if(method===0&&n===6)assert.equal(input,JSON.parse(readFileSync('reports/walls-original.json','utf8')).move.hash)
 const measure=(net:VolumeSurface,tick:number)=>{
  const t=performance.now()
  net.update(frames[tick])
  return performance.now()-t
 }
 for(const i of [0,35,69,101])for(const net of [raw,ts,wasm])measure(net,i)
 const read=(net:VolumeSurface)=>{
  const geom=wetGeometry(net),a=net.stats!
  assert.ok(Math.abs(geom.volume-a.volume)<1e-10)
  const orientation=inspectWall(net)
  assert.equal(orientation.backward,0)
  assert.ok(orientation.residual<1e-16)
  return {orientation,tri:net.length/3,outside:geom.outside,wall:geom.wall,relative:a.relative,offset:a.centroidError}
 }
 const rows=[]
 let bytes=0
 for(let i=0;i<frames.length;i++){
  const base=measure(raw,i)
  let native,script
  if(i%2){native=measure(wasm,i);script=measure(ts,i)}
  else{script=measure(ts,i);native=measure(wasm,i)}
  bytes+=compareSurface(ts,wasm)
  const v=wasm.stats!
  rows.push({tick:i,base,script,native,raw:read(raw),fit:read(wasm),iterations:v.iterations,
   initialRelative:v.initialRelative,initialOffset:v.initialOffset,limiting:v.limiting,parts:wasm.support.count})
 }
 const label=['APIC','FLIP 95%','PIC','DFSPH','WCSPH'][method]
 console.log(label,n,'OK',bytes,'bytes',rows[54].fit.wall[2])
 return {label,method,n,input,spec,points:frames[0].length/3,passes:ts.passes,wasmMemory:wasm.wasmBytes,bytes,rows}
}
const all=[[0,6],[0,5],[0,8],[1,6],[2,6],[3,6],[4,6]].map(([m,n])=>series(m,n))
const gaps=gapChecks(),device=cpus()[0].model
const count=all.reduce((q,r)=>q+r.rows.length,0),bytes=all.reduce((q,r)=>q+r.bytes,0)
writeFileSync('reports/surface-fit.json',JSON.stringify({device,node:process.version,digest,count,bytes,gaps,all})+'\n')
const summary=(x:number[])=>{
 const y=x.map(Math.abs).sort((a,b)=>a-b)
 return {mean:y.reduce((a,b)=>a+b,0)/y.length,p95:y[Math.ceil(.95*y.length)-1],peak:y.at(-1)!}
}
const fmt=(x:number)=>x.toFixed(3)
const errorTable=(r:typeof all[number],k:'raw'|'fit')=>{
 const vr=summary(r.rows.map(s=>100*s[k].relative)),cr=summary(r.rows.map(s=>1000*s[k].offset))
 return [fmt(vr.mean),fmt(vr.peak),fmt(cr.mean),fmt(cr.peak),fmt(100*r.rows[54][k].wall[2]/.45)]
}
const row=(s:(string|number)[])=>'| '+s.join(' | ')+' |'
function checks(k:'fit'|'raw'){
 const list=all.flatMap(r=>r.rows.map(s=>s[k].orientation)),step=all[0].rows[54][k].orientation
 const sum=(name:'triangles'|'legacyBackward'|'diagonals'|'backward'|'flat')=>list.reduce((n,r)=>n+r[name],0)
 return row([k==='fit'?'体积与质心':'原始核',sum('triangles'),sum('legacyBackward'),sum('diagonals'),sum('backward'),sum('flat'),
  Math.max(...list.map(t=>t.residual)).toExponential(2),step.legacyBackward,fmt(1e6*step.bias.reduce((a,b)=>a+b,0)),fmt(1e6*step.bias[2])])
}
const md=['# 水槽自由液面重建 · 体积与一阶矩','',
 '单侧溃流，初始 54 L，0 至 2 秒，每 1/60 秒独立重建。粒子坐标来自同一次仿真，不跨帧平滑。体积目标由质量与密度给定，质心目标为等质量粒子坐标平均值。误差按三角面片封闭体积分，表中统计绝对值。底板面积 0.45 m²，覆盖率取第 54 步即 0.900 秒。','',
 '覆盖率没有实测真值。体积和质心是拟合约束，不能据此认定自由液面形状或压力已得到实验验证。分离判断用标记点初始立方单元的外接球，不能分辨所有亚粒距气膜。','',
 '| 方法 | 槽宽分格 | 重建 | 平均 ΔV % | 峰值 ΔV % | 平均质心距 mm | 峰值质心距 mm | 0.9 s 贴底 % |',
 '|---|---:|---|---:|---:|---:|---:|---:|',
 ...all.flatMap(r=>[row([r.label,r.n,'原始核',...errorTable(r,'raw')]),row([r.label,r.n,'体积与质心',...errorTable(r,'fit')])]),'',
 '最大越界量 '+fmt(Math.max(...all.flatMap(s=>s.rows.map(r=>r.fit.outside*1e6))))+' µm。默认 APIC 六分格的全程粒子和观测量摘要已与首次修复前的 [原始记录](walls-original.json) 对照。','',
 '## 内壁三角形朝向','',
 '对每个贴壁四边形独立检查共面性，用同一圈顶点重建原固定对角线与当前剖分。原剖分在凹面上会产生方向相反的重叠，绝对面积重复相加，即使有向体积正确。只换对角线，保留四条边与全部顶点。前七列误差统计覆盖每种重建的全部 '+count+' 帧，末三列为 APIC 六分格 0.9 s 的原剖分反面数和原面积多计量。退化面单列。','',
 '| 重建 | 总贴壁三角形 | 原反面 | 换线数 | 现反面 | 现零面积 | 最大有向面积差 m² | 原反面 | 六壁多计 mm² | 底板多计 mm² |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',checks('raw'),checks('fit'),'',
 '## 反例与局限','',
 '均匀中心采样，粒距 25 mm。水平气层将铺满底板的液层整体上移，离壁液块再缩小平面范围。竖缝移除中部若干列，测量下方 135 mm 内从缝中线到最近顶点距离的两倍。几何规则仅参与检验，重建器只接收粒子与槽体尺寸。','',
 '| 构型 | 间隙 mm | 重建 mm | 贴底 m² | 组分 |',
 '|---|---:|---:|---:|---:|',
 ...gaps.map(g=>row([g.geometry==='vertical'?'竖缝':g.geometry==='block'?'离壁液块':'水平气层',fmt(1e3*g.width),fmt(1e3*g.gap),g.floor.toFixed(5),g.parts])),'',
 '## 可复现性与成本','',
 device+' · Node '+process.version+' · 每个网格预热四帧，TS 与 Rust/WASM 交错测量。耗时包含粒子连通、体积核、边界镜像、平滑、牛顿迭代、光学场复制与法线拆分，不含物理推进、光线步进或渲染。内存列为 WASM 实例线性内存。','',
 '| 方法 | 分格 | 点数 | 平滑轮次 | 原始核 ms | TS 均值 ms | WASM 均值 ms | WASM P95 ms | 加速比 | WASM MiB |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...all.map(r=>{
  const base=summary(r.rows.map(s=>s.base)),ts=summary(r.rows.map(s=>s.script)),w=summary(r.rows.map(s=>s.native))
  return row([r.label,r.n,r.points,r.passes,...[base.mean,ts.mean,w.mean,w.p95,ts.mean/w.mean,r.wasmMemory/1048576].map(fmt)])
 }),'',
 '逐字节核对 '+count+' 帧，共 '+bytes+' 字节。包括顶点、绘制法线、两套索引、墙面编号、分离上限、密度与传递给光程计算的标量。各帧拟合统计与粒子组数也须完全相同。仅代表本次设备及构建。','',
 '用 `node scripts/surface-fit.ts` 重新积分并生成[逐步记录](surface-fit.json)。未收敛帧保留受限迭代的最小误差解，原始偏差、迭代次数与限幅标记均可查。']
writeFileSync('reports/surface-fit.md',md.join('\n')+'\n')
