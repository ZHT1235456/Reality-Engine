import {writeFileSync} from 'node:fs'
import {waveCase,capwave} from '../src/experiments/capwave.ts'
import {parameters} from '../src/experiments/lab.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {WaveChannel} from '../src/fluid/wave-channel.ts'
import {phaseField} from '../src/fluid/phase-readout.ts'
import {PolyLiquid} from '../src/geometry/poly-liquid.ts'
import {wetGeometry} from '../src/geometry/wetted.ts'

const runs=[]
for(const [name,o] of conditions.capwave){
 for(const advection of ['youngs','height','edge'] as const){
  const values=parameters(capwave,o)
  const p={...waveCase(values),advection}
  const w=new WaveChannel(p),s=w.flow,span=.012
  const net=new PolyLiquid({lo:[0,0,0],size:[p.length,p.height,span],pitch:w.dx,plic:s.m.spec.cells})
  let max=0,sq=0,peak=0,count=0,phase=0
  const sample=[]
  const step=2*Math.PI*values.frequency/240
  for(let i=0;i<=192;i++){
   if(i){w.step(1/240,values.drive*Math.sin(phase+.5*step));phase+=step}
   const report=phaseField(s)
   net.update(report.scalars.fraction,report.vectors.normal)
   const W=wetGeometry(net),y=w.profile(3)
   const left=y[0],right=y[y.length-1]
   const errors=[]
   for(const [k,t] of [left,right].entries()){
    const d=(t-W.wall[k]/span)*1e6
    max=Math.max(max,Math.abs(d));sq+=d*d;count++
    errors.push(d)
   }
   sample.push([i/240,left,right,...errors,...w.angles(),w.energy().total*span*1e6,w.contactLoss*span*1e6])
   peak=Math.max(peak,s.maxSpeed)
  }
  const row={name,advection,p,max,rms:Math.sqrt(sq/count),peak,end:w.energy().total*span*1e6,line:w.contactLoss*span*1e6,
   inversion:w.maxInversion,drift:s.volume()/s.volume0-1,sample}
  runs.push(row)
  console.log(name,advection,max,row.rms)
 }
}
const data={columns:['t_s','left_m','right_m','left_minus_plic_um','right_minus_plic_um','theta_l_deg','theta_r_deg','energy_uJ','line_loss_uJ'],runs}
writeFileSync('reports/wave-normals.json',JSON.stringify(data)+'\n')
const names=['镜像梯度','水柱斜率','端壁角度']
const doc=['# 端壁接触线的几何一致性','',
 '同一波槽，8 类初值、3 种法线、每种 193 帧。计算连续水柱曲线的端点高度与同一组体积分数按逐格平面求交得到的垂直湿润长度之差。两侧合并统计。μm 为微米，能量包括 12 mm 的厚度。','',
 '| 工况 | 输运法线 | RMS μm | 峰值 μm | 末帧机械能 μJ | 接触线耗散 μJ | 最大面速 m/s | 体积相对漂移 |',
 '|---|---|---:|---:|---:|---:|---:|---:|',
 ...runs.map((s,i)=>'| '+[s.name,names[i%3],s.rms.toFixed(4),s.max.toFixed(4),s.end.toFixed(6),s.line.toFixed(6),s.peak.toPrecision(4),s.drift.toExponential(3)].join(' | ')+' |'),'',
 '镜像梯度是初版，初值按相邻高度差作中心倾面，壁外复制。另两种以渲染用守恒水柱曲线逐格积分初始化。水柱斜率使用两个水平分格边缘的斜率平均，最外侧斜率满足当前接触角。端壁角度在第一、末列直接用接触处的斜率。差异包括初值求积、几何输运和法线，不是单独曲率公式的误差。','',
 '默认选用水柱斜率，以降低非中性边界的几何不一致，并保留镜像梯度和端壁角度供用户复算。中性壁不保证误差更小。逐格切面都严格保留各格水量，连续曲线只逐列守恒。两者均未标定为真实动态接触线。','',
 '用 `node scripts/wave-normals.ts` 生成[时序](wave-normals.json)。']
writeFileSync('reports/wave-normals.md',doc.join('\n')+'\n')
