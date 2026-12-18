import {mkdirSync,writeFileSync} from 'node:fs'
import {evaluate} from '../reference/dry-sand.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {vehicle} from '../src/experiments/vehicle.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {entryParameters} from '../src/experiments/trials.ts'

const base='reports/sand/'
mkdirSync(base,{recursive:true})
const f=(v:number)=>v.toFixed(3)
const row=(values:(string|number)[])=>'| '+values.join(' | ')+' |'
const r=evaluate()
writeFileSync(base+'bench.json',JSON.stringify({...r,pairs:undefined},null,2)+'\n')
const header='wheel,mat_row,fit,N_N,v_m_s,rim_m_s,beta_rad,depth_m,fx_N,lat_N,prior_depth_m,prior_fx_N,prior_lat_N,estimate_depth_m,estimate_fx_N,estimate_lat_N'
writeFileSync(base+'bench.csv',[header,...r.pairs.map(({sample:s,prior:p,estimated:e})=>
 [s.wheel,s.row,+s.fit,s.N,s.v,s.rim,s.beta,s.h,s.fx,s.fz,p.h,p.fx,p.fz,e.h,e.fx,e.fz].join(','))].join('\n')+'\n')
const lines=['# 砂土试验与数值检查','','## 独立台架对照','',
 '来源、分组和坐标见 [试验协议](../../data/sand/README.md)。本表第一行为拟合子集。其余分组互有重叠，合计留出 '+r.groups[1].prior.count+' 条。仅估计一个压力系数，从 '+f(r.prior*.001)+' 改为 '+f(r.estimated*.001)+' kN/mⁿ⁺²。未写入整车默认值。','',
 '| 工况 | 条数 | 文献先验沉陷 MAE / mm | 拟合后沉陷 MAE / mm | 纵向 RMSE / N | 侧向 RMSE / N | 平面力误差范数与轮载比的平均值 |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ...r.groups.map(g=>row([g.name,g.prior.count,f(g.prior.depth_mm.mae),f(g.estimated.depth_mm.mae),f(g.estimated.long_N.rmse),f(g.estimated.lat_N.rmse),f(g.estimated.inPlane_normalized.mae)])),
 '','[逐条结果](bench.csv) · [偏差、MAE、RMSE 和最大绝对偏差](bench.json)','',
 '固定载荷下的浅层半弦近似在深陷和大侧滑时系统性低估阻力与沉陷。实测有 '+r.pairs.filter(x=>x.sample.h>.0625).length+' 条超过轮缘半径，保留在误差统计中。半弦模型缺少侧壁推土、堆积回流与轮齿剪切破坏，不能据此认定整车参数已获实物验证。']
function run(name:string,params:Values,seconds:number){
 const l=new Lab(vehicle,{...entryParameters('ugv'),...params,dust:0}),n=Math.round(seconds/l.dt)
 const log:Values[]=[]
 const start=performance.now()
 let lane=0,max=0,min=4,contacts=0,bearing=0,first=-1
 for(let tick=0;tick<=n;tick++){
  if(tick)l.step()
  const z=l.read()
  if(!Object.values(z).every(Number.isFinite))throw Error('非有限输出 '+name)
  lane=Math.max(lane,Math.abs(z.lane))
  max=Math.max(max,Math.abs(z.residual))
  min=Math.min(min,z.gripCount)
  bearing=Math.max(bearing,z.bearingError)
  for(const e of l.w.events)if(e.a==='survey'||e.b==='survey'){
   if(first<0)first=e.time
   contacts++
  }
  if(tick%12===0||tick===n)log.push({time_s:l.w.time,vx_mps:z.vx,arc_m:z.distance,lane_m:z.lane,
   slip_percent:z.maxSlip,rut_mm:z.rut,litres:z.compaction,load_N:z.normal,tilt_deg:z.tilt,
   soil_J:z.soilWork,drive_J:z.driveWork,residual_J:z.residual,bearing_mm:z.bearingError,peak_lug_kPa:z.lugPeak})
 }
 const elapsed=(performance.now()-start)/1000
 const cols=Object.keys(log[0])
 writeFileSync(base+name+'.csv',[cols.join(','),...log.map(s=>cols.map(k=>s[k]).join(','))].join('\n')+'\n')
 console.log(name,n,elapsed.toFixed(2)+'s',log.at(-1)!.arc_m.toFixed(3)+' m')
 return {name,seconds,n,elapsed,rtf:seconds/elapsed,params:l.p,end:log.at(-1)!,lane,min,bearing,contacts,first,peakEnergyGap_J:max}
}
function scenario(tag:string){
 const found=conditions.ugv.find(([s])=>s.includes(tag))
 if(!found)throw Error('场景不存在 '+tag)
 return found[1]
}
const fine=scenario('胎齿压痕')
const runs=[run('dunes',{},7),run('dunes2',{rate:1920},7),run('dunes4',{rate:3840},7),
 run('grade',scenario('砂坡爬升'),7),run('marker',scenario('标杆碰撞'),7),
 run('uniform',{...fine,tread:0},1.5),run('uniform2',{...fine,tread:0,rate:3840},1.5),
 run('coarse',{...fine,rutGrid:0},1.5),run('medium',{...fine,rutGrid:1},1.5),
 run('tread',fine,1.5),run('tread2',{...fine,rate:3840},1.5),run('tread4',{...fine,rate:7680},1.5),
 run('fineBed',{...fine,rutGrid:3},1.5),run('doubleTread',{...fine,tread:2},1.5),
 run('fineBoth',{...fine,rutGrid:3,tread:2},1.5)]
writeFileSync(base+'runs.json',JSON.stringify({node:process.version,platform:process.platform,runs},null,2)+'\n')
lines.push('','## R-620 整车','',
 '同一固定步长程序运行，采用 240 Hz 控制与观测。表中 Hz 是内部频率下限，接近障碍物时自动加密。轨迹文件每 0.05 s 保存一行。耗时包含步进、测量和少量采样，不含构造、画面、文件写入和线程传输。','',
 '| 轨迹 | 仿真 s | 下限 Hz | 格距 mm | 末速 m/s | 弧长 m | 最大车辙 mm | 压密功 J | 驱动功 J | 能量账差额 J | 最大偏离 m | 耗时 s |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...runs.map(({name,seconds,params:p,end:z,lane,elapsed})=>row(['['+name+']('+name+'.csv)',seconds,p.rate,25/2**p.rutGrid,
  ...[z.vx_mps,z.arc_m,z.rut_mm,z.soil_J,z.drive_J,z.residual_J,lane,elapsed].map(f)])),
 '','[完整参数与接触统计](runs.json)。dunes、grade 和 marker 对应默认沙丘、14% 纵坡和转向碰杆。uniform 使用标称均压胎印，coarse、medium、tread 和 fineBed 采用同一 5376 点胎齿求积，改变床面分辨率。doubleTread 与 fineBoth 分别在 tread 和 fineBed 的床面上将每轮材料点增至 21504。数字后缀 2 与 4 表示该组时间分辨率倍率。','',
 '对照差值是本文离散设置下的敏感性，不能外推到任意地形和实车。载荷响应受砂土剪切与压密先验、轮廓采样、接触模式和差速器控制律共同影响。')
writeFileSync(base+'README.md',lines.join('\n')+'\n')
