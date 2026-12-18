import {writeFileSync} from 'node:fs'
import {capwave,waveCase} from '../src/experiments/capwave.ts'
import {Lab} from '../src/experiments/lab.ts'
import {strict as assert} from 'node:assert'

const rows=[]
const hz=240,steps=192
for(const mesh of [0,1,2])
 for(const [left,right,drag] of [[45,45,0],[135,135,120],[45,135,120],[90,90,0]])
 for(const [height,amplitude,harmonic,drive,frequency] of [[8,1,4,0,.5],[14,1,1,.9,4],[10,0,1,.9,4.35],[12,1,3,.9,10.2]]){
  const params={mesh,left,right,drag,height,amplitude,harmonic,drive,frequency,g:8,relaxed:0}
  const lab=new Lab(capwave,params,hz)
  let step=0,min=Infinity,max=-Infinity,peak=0,inversion=0,drift=0,residual=0,error=''
  let valid=lab.read()
  for(let i=0;i<=steps;i++){
   if(i)try{lab.step()}catch(e){error=(e as Error).message;break}
   valid=lab.read()
   assert.ok(Object.values(valid).every(Number.isFinite))
   step=i
   min=Math.min(min,valid.bottom);max=Math.max(max,valid.crest)
   peak=Math.max(peak,valid.speed)
   inversion=Math.max(inversion,valid.inversion);drift=Math.max(drift,Math.abs(valid.drift))
   residual=Math.max(residual,valid.columnError)
  }
  assert.ok(step===steps||/量槽范围|超出单一水柱|顶盖/.test(error),error)
  assert.ok(min>0&&max<24&&drift<.001&&inversion<=5&&residual<.001)
  const {nx}=waveCase(lab.p)
  rows.push({params,nx,step,min,max,peak,drift,residual,inversion,internal:valid.steps,limited:valid.limited,error})
  console.log(rows.length,nx,step,min.toFixed(3),max.toFixed(3),peak.toFixed(3),error)
 }
const limited=rows.filter(r=>r.limited>0).length
const stopped=rows.filter(r=>r.error)
const overturn=stopped.filter(r=>r.error.includes('单一水柱')).length
const drift=Math.max(...rows.map(r=>r.drift))
const residual=Math.max(...rows.map(r=>r.residual))
const summary={stopped:stopped.length,overturn,limited,drift,residual}
writeFileSync('reports/wave-limit.json',JSON.stringify({hz,steps,summary,rows},null,2)+'\n')
writeFileSync('reports/wave-limit.md',`# 毛细波的数值适用域试验

执行 \`node scripts/wave-stress.ts\`。36 × 24 mm 截面、沿深度均匀 12 mm、20 °C、8 m/s²、等深初态叠加表列扰动。每组目标 192 步、240 Hz。水柱斜率输运，正弦加速度在输出步中点求值。全部组合为极端输入筛查，无实验标定。

共 ${rows.length} 组，${rows.length-stopped.length} 组走完 0.8 s，${overturn} 组因液相分数沿高度倒置超过 5 个百分点而中止，${stopped.length-overturn} 组抵达槽边适用界限。${limited} 组触发过动态接触角限幅。中止说明单值高度和当前网格已不适合继续外推，不能据此判定实际发生破波、撞顶或干涸。表中所有极值和计数均止于最后有效帧。最大体积漂移 ${drift.toExponential(3)} ppm，最大单列水量重建差 ${residual.toExponential(3)} pL。各算例完整参数与停止原文见 [数据](wave-limit.json)。

|水平格数|两端角 °|线阻尼 mPa·s|液深 / 波幅 mm|阶数|激励 m/s² @ Hz|完成步|液深范围 mm|最高液速 mm/s|最大倒置 %|限幅次数|结果|
|---:|:---|---:|:---|---:|:---|---:|:---|---:|---:|---:|---|
${rows.map(r=>{
 const p=r.params
 return '|'+[r.nx,p.left+' / '+p.right,p.drag,p.height+' / '+p.amplitude,p.harmonic,p.drive?p.drive+' @ '+p.frequency:'无',r.step,r.min.toFixed(3)+' – '+r.max.toFixed(3),r.peak.toFixed(2),r.inversion.toFixed(3),r.limited,!r.error?'完成':r.error.includes('单一水柱')?'倒置':'槽边'].join('|')+'|'
}).join('\n')}
`)
console.log(summary)
