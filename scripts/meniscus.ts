import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {capillaryData as source,comparePlates} from '../src/diagnostics/capillary.ts'
import {Meniscus,capillaryWater,farFieldRise,plateMean,type WetLoad} from '../src/fluid/meniscus.ts'
import {wetting} from '../src/experiments/wetting.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {MeniscusSurface} from '../src/geometry/meniscus-surface.ts'
import {MeniscusPath} from '../src/geometry/meniscus-path.ts'
import {captureWater,sectionOfWater,probeColumn} from '../src/geometry/water-section.ts'
import {wetGeometry,WettedPatch} from '../src/geometry/wetted.ts'

const benchmark=process.argv.includes('--cycles')
const ui=process.argv.indexOf('--ui')
if(ui!==-1){
 const specimen=JSON.parse(readFileSync(process.argv[ui+1],'utf8')) as ReturnType<typeof comparePlates>&{source:typeof source;boundary:string}
 assert.deepEqual(specimen.source,source)
 assert.equal(specimen.boundary,'bath')
 const repeated=comparePlates(specimen.left,specimen.right,specimen.nx)
 assert.equal(specimen.rows.length,source.points.length)
 let peak=0
 for(const [i,row] of repeated.rows.entries()){
  for(const k of ['mean_mm','min_mm','max_mm','error_mm','gap_mm','rise_mm','exact_mm'] as const)
   peak=Math.max(peak,Math.abs(specimen.rows[i][k]-row[k]))
 }
 for(const s of ['all','within'] as const)for(const k of Object.keys(repeated[s]) as (keyof typeof repeated.all)[])
  assert.ok(Math.abs(specimen[s][k]-repeated[s][k])<1e-10)
 assert.ok(peak<1e-10)
 console.log('UI / Node max height discrepancy',peak,'mm')
}
const plate=comparePlates(),{all,within}=plate
const sensitivity=[[-1,-1],[0,0],[1,1],[1,0],[0,1]].map(([a,b])=>{
 const s=comparePlates(plate.left+a,plate.right+b)
 return {angles:[s.left,s.right],results:s.all,means:s.rows.map(r=>r.mean_mm)}
})
const single=[14,34,55,125,166].flatMap(theta=>[45,90,180,360].map(nx=>{
 const p:WetLoad={...capillaryWater(20),bath:true,angles:[theta,90,90,90]}
 const m=new Meniscus({L:.036,D:.0015,nx,nz:1})
 const a=m.solve(p),h=m.y[0],exact=farFieldRise(p,theta)
 return {theta,nx,h,exact,um:1e6*(h-exact),residual:a.residual}
}))
const profiles=[[.110035,14,110],[.550,14,110],[2.5,14,14],[2.5,165,130],[10,14,135],[36,28,122],[36,14,90],[36,90,90]].map(([width,left,right])=>{
 const L=width*.001,D=L*.15,nx=180
 const p:WetLoad={...capillaryWater(27),bath:true,angles:[left,right,90,90]}
 const m=new Meniscus({L,D,nx,nz:1})
 const s=m.solve(p)
 return {L,D,nx,left,right,mean:s.mean,analytic:plateMean(p,L,D),residual:s.residual,x:Array.from(m.xs),h:Array.from(m.xs,(_,i)=>m.y[m.id(i,0)])}
})
const presets=conditions.wetting.map(([name,p])=>{
 const lab=new Lab(wetting,p),grid=lab.rig.grid!,spec=grid.liquid!,f=lab.frame().field!
 const n=new MeniscusSurface(spec);n.update(f.x)
 const w=wetGeometry(n),state=lab.read()
 const patch=new WettedPatch();patch.update(n,0)
 const c=new MeniscusPath(n);c.load(n)
 const snap=captureWater(n,'meniscus','FEM')
 const [L,,D]=spec.size,nx=192,nz=64
 let vol=0,pathError=0,sectionError=0
 for(let k=0;k<nz;k++){
  const z=D*(k+.5)/nz
  const section=sectionOfWater(snap,z)
  for(let i=0;i<nx;i++){
   const x=L*(i+.5)/nx
   const path=c.path([spec.lo[0]+x,spec.lo[1],spec.lo[2]+z],[0,1,0])
   const h=n.height(x,z)
   pathError=Math.max(pathError,Math.abs(h-path))
   const probe=probeColumn(section,x)
   assert.ok(probe.crest!==null&&probe.gap===0)
   sectionError=Math.max(sectionError,Math.abs(h-probe.crest))
   vol+=path
  }
 }
 const dv_nL=(w.volume-state.volume*1e-6)*1e12
 const da_mm2=w.free*1e6-state.area
 const path_ppm=(vol*L*D/nx/nz*1e6/state.volume-1)*1e6
 const coverage=patch.area/patch.total
 assert.ok(Math.abs(dv_nL)<.4&&pathError<1e-8&&sectionError<1e-8)
 return {name,recipe:lab.recipe(),state,dv_nL,da_mm2,path_ppm,pathError,sectionError,coverage,free:w.free,walls:w.wall}
})
const doc=['# 玻璃端壁与定容弯月面','',
 '## 与公开数据的对照','',
 '水温 27 °C，气相 101325 Pa、相对湿度 50%，重力 9.81 m/s²。后两项为计算设定。水面张力 '+(plate.fluid.sigma*1000).toFixed(4)+' mN/m，水气密度差 '+plate.fluid.delta.toFixed(4)+' kg/m³。外部大水浴规定液气压差零点，前后壁 90°，网格 64 × 1。两端使用独立液滴试验的 14° 和 110° 前进角。五个高度均未参与参数拟合。','',
 '图中星号由 [Bullard 和 Garboczi Fig. 7]('+source.source+') 转录，来自 [O’Brien 等人 Fig. 5c]('+source.original+') 的楔形两板实验。文中给出的 <1 mm 仅指作者从原图插值的不确定度。这里再从 PDF 矢量图提取，坐标保留小数供复算，不代表实验分辨率。原文说明的上限约 0.5 mm，图中最后一点位于约 0.55 mm，因此单列前四点。','',
 '| 间隙 mm | 图读 mm | 平均 mm | 最低 mm | 最高 mm | 平均减图读 mm | 平均减力平衡 μm |',
 '|---:|---:|---:|---:|---:|---:|---:|',
 ...plate.rows.map(r=>'| '+[r.gap_mm.toFixed(5),...[r.rise_mm,r.mean_mm,r.min_mm,r.max_mm,r.error_mm].map(x=>x.toFixed(4)),r.numerical_um.toExponential(2)].join(' | ')+' |'),'',
 '| 样本 | MAE mm | RMSE mm | 最大绝对差 mm | MAPE % |','|---|---:|---:|---:|---:|',
 ...[all,within].map(m=>'| '+m.n+' 点 | '+[m.mae_mm,m.rmse_mm,m.peak_mm,m.mape_percent].map(x=>x.toFixed(4)).join(' | ')+' |'),'',
 '五点都高估，最大偏差来自最窄间隙。实验中壁面会聚，实际液柱前进角也可能偏离倾斜液滴试验。此对照不支持宣称实物接触线已校准。平行板平均值由壁面合力决定，不能独自检验剖面形状。另用 [独立边值计算](meniscus-reference.md) 核查形状。','',
 '### 接触角灵敏度','',
 '下表改变给定角度 1°，仅为条件扰动。没有接触角的实测置信区间，也没有利用高度反推角度。','',
 '| 左 ° | 右 ° | 最窄板缝平均高度 mm | 五点 MAE mm |','|---:|---:|---:|---:|',
 ...sensitivity.map(s=>'| '+s.angles.join(' | ')+' | '+s.means[0].toFixed(4)+' | '+s.results.mae_mm.toFixed(4)+' |'),'',
 '## 网格加密与单壁解析解','',
 '20 °C，左端给定角度，右端为 36 mm 外中性壁，前后亦中性。外接水浴，高度取左壁。与 [半无限单板一阶积分](https://ecec.me.psu.edu/Pubs/2004-Lim-Acta.pdf#page=3) 比较，误差含有限右边界与节点离散。','',
 '| 左壁 ° | 解析高度 mm | 45 格差 μm | 90 格差 μm | 180 格差 μm | 360 格差 μm |','|---:|---:|---:|---:|---:|---:|',
 ...single.filter(t=>t.nx===45).map(t=>'| '+t.theta+' | '+(t.exact*1e3).toFixed(6)+' | '+single.filter(s=>s.theta===t.theta).map(s=>s.um.toFixed(4)).join(' | ')+' |'),'',
 '## 开口量槽','',
 '36 × 12 mm，平均深度 10 mm，封存水量 4.32 mL。每行取各预设的首帧。相对液位取端壁中点。贴壁率含底和四面竖壁。网格差是单精度闭合网格体积减规定体积。光路与剖面差分别在 192 × 64 个采样点比较底板竖直射线、剖面交点和有限元图上的三角插值。','',
 '| 工况 | 左 mm | 右 mm | 贴壁率 % | 网格差 nL | 光路最大差 μm | 剖面最大差 μm |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ...presets.map(s=>'| '+s.name+' | '+[s.state.upLeft,s.state.upRight,s.coverage*100,s.dv_nL,1e6*s.pathError,1e6*s.sectionError].map(x=>x.toFixed(5)).join(' | ')+' |'),'',
 '使用 `node scripts/meniscus.ts` 重算[逐点数据](meniscus.json)，`python reference/capillary.py` 独立核查。另用 `node scripts/meniscus.ts --cycles` 检查[完整激励周期](meniscus-cycles.md)。三维交互入口为 `#wetting`。定容量槽与外接水浴的质量边界不同，不能把两表的高度直接比较。']
writeFileSync('reports/meniscus.json',JSON.stringify({source,plate,sensitivity,single,profiles,presets},null,2)+'\n')
writeFileSync('reports/meniscus.md',doc.join('\n')+'\n')
console.log({all,single:single.slice(0,4).map(s=>s.um),n:presets.length})

if(benchmark){
 const variants:[string,Values][]=[['28° / 122°',{}],['14° / 110°',{left:14,right:110}],['四面 55°',{walls:1,angle:55}],['四面 49°',{walls:1,angle:49}],['四面 131°',{walls:1,angle:131}],['12° / 168°',{left:12,right:168}],['静水 90°',{left:90,right:90,amplitude:0}]]
 const rows=[]
 for(const mesh of [0,1,2])for(const [name,q] of variants){
  const p={g:8,amplitude:1,mesh,...q}
  const l=new Lab(wetting,p),y0=l.frame().field!.x
  const {nx,nz}=l.rig.grid!.liquid!.capillary!
  const ms:number[]=[]
  let low=Infinity,top=-Infinity,maxR=0,maxV=0,it=0
  for(let i=0;i<=240;i++){
   if(i){const t=performance.now();l.step();ms.push(performance.now()-t)}
   const r=l.read()
   low=Math.min(low,r.low);top=Math.max(top,r.top);maxR=Math.max(maxR,r.convergence)
   maxV=Math.max(maxV,Math.abs(r.massError));it+=r.newton
  }
  const x=l.frame().field!.x
  const loop_um=1e6*Math.max(...x.map((v,i)=>Math.abs(v-y0[i])))
  ms.sort((a,b)=>a-b)
  const rec={name,nx,nz,recipe:l.recipe(),low,top,maxR,maxV,iterations:it/241,loop_um,ms:ms.reduce((a,b)=>a+b,0)/ms.length,p95:ms[Math.ceil(.95*ms.length)-1]}
  console.log(name,nx,loop_um,maxR,rec.ms,rec.p95)
  rows.push(rec)
  assert.ok(loop_um<.01&&low>0&&top<23&&maxR<.001&&maxV<1e-5)
 }
 const doc=['# 弯月面准静态循环与成本','',
  '本机 '+process.platform+' '+process.arch+'，Node '+process.version+'。重力 8 m/s²，液深 10 mm，20 °C。除静水外，横向均匀体加速度幅值均为 1 m/s²、频率 0.125 Hz。每组从静止到一个整周期共 241 帧，计 240 次 Lab.step()，不含建网、读数、通信和绘制。耗时受系统负载与预热影响。','',
  '| 网格 | 角度 | 最小深度 mm | 最大深度 mm | 最大残余力 nN | 最大体积差 nL | 首尾最大差 μm | 迭代/帧 | 平均 ms | P95 ms |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...rows.map(x=>'| '+x.nx+' × '+x.nz+' | '+x.name+' | '+[x.low.toFixed(4),x.top.toFixed(4),x.maxR.toExponential(3),x.maxV.toExponential(3),x.loop_um.toExponential(3),x.iterations.toFixed(2),x.ms.toFixed(3),x.p95.toFixed(3)].join(' | ')+' |'),'',
  '首尾差对全部顶点取最大坐标差，含消元单元中心。未求解流速、黏性或接触线迟滞，故循环无记忆。这项测试检查同一平衡条件能否恢复。 [每组参数](meniscus-cycles.json)']
 writeFileSync('reports/meniscus-cycles.json',JSON.stringify(rows,null,2)+'\n')
 writeFileSync('reports/meniscus-cycles.md',doc.join('\n')+'\n')
}
