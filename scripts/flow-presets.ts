import {writeFileSync} from 'node:fs'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {validField} from '../src/experiments/fields.ts'
const out=[]
for(const id of ['vof','gate']){
 const exp=getExperiment(id)
 for(const [name,p] of conditions[id]){
  const l=new Lab(exp,p)
  let peak=0,drift=0,div=0,cfl=0
  const start=performance.now()
  for(let i=0;i<exp.duration*exp.hz;i++){
   l.step()
   const a=l.read()
   peak=Math.max(peak,a.speed);drift=Math.max(drift,Math.abs(a.loss));div=Math.max(div,Math.abs(a.div));cfl=Math.max(cfl,a.courant??0)
   if(Object.values(a).some(x=>!Number.isFinite(x)))throw Error('Nonfinite output '+name)
  }
  const final=l.frame()
  validField(l.rig.grid!,final.field!)
  if(!(drift<.002&&div<1e-5&&cfl<=l.p.cfl+1e-12))throw Error('Conservation or incompressibility limit '+name)
  const item={id,name,params:l.recipe().values,seconds:final.time,peak,drift,div,steps:final.values.steps,ms:performance.now()-start}
  console.log(id,name,drift,div,item.ms)
  out.push(item)
 }
}
writeFileSync('reports/flow-presets.json',JSON.stringify(out,null,2)+'\n')
const table=['# 气液与湿底工况运行检查','',
 '运行 `node scripts/flow-presets.ts`，以各实验默认输出频率复算完整时段，检查通道有限性、末帧数据、体积和散度。体积阈值 0.002 ppm，散度 ≤ 10⁻⁵ s⁻¹。只测积分与读数，不含绘图。求解器稳定性检查不等同于实物验证。','',
 '| 工况 | 累计内部步数 | 体积漂移 ppm | 峰值散度 s⁻¹ | 峰值水速 m/s | 积分 ms |',
 '|---|---:|---:|---:|---:|---:|',
 ...out.map(a=>'| '+[a.id+' '+a.name,a.steps,a.drift.toExponential(2),a.div.toExponential(2),a.peak.toPrecision(5),a.ms.toFixed(1)].join(' | ')+' |'),'']
writeFileSync('reports/flow-presets.md',table.join('\n'))
