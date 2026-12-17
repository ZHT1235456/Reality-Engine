import {experiment,relative} from './harness.ts'
import {Lab,parameters} from '../src/experiments/lab.ts'
import {SpinBench,spin} from '../src/experiments/spin.ts'
import {gridVtk,validField} from '../src/experiments/fields.ts'
import {buildSpin} from '../src/models/spin.ts'
import {ElasticRotor} from '../src/fem/rotor.ts'
import {pipeSection} from '../src/fem/beam.ts'
import {VibrationPickup} from '../src/sensors/vibration.ts'
import {spectrumAt,spectrumCSV,traceIndices,type Trace} from '../src/sensors/trace.ts'
import {transfer} from '../reference/rotor.ts'

export function testSpin(){
 experiment(8,'转子与弹性支承 · 无耗系统能量和双向惯性耦合',check=>{
  const trials=[0,8,36].map(amount=>{
   const u=new ElasticRotor({length:.237,section:pipeSection(.0085,.007,68e9,1600),elements:14,loads:[{x:.237,mass:.085,pitchInertia:.000025}],modes:3,gravity:9.81,inertia:.000065,damping:0,eccentricity:amount*1e-6})
   u.reset(510)
   let drift=0,y=0,v=0,j=0,dw=0
   const z=u.bendY
   for(let i=0;i<20000;i++){
    u.step(1/8000,{shaft:0,thrust:0,drag:0})
    drift=Math.max(drift,Math.abs(u.residual));v=Math.max(v,Math.abs(u.bendZ));j=Math.max(j,u.iterations)
    y=Math.max(y,Math.abs(z-u.bendY));dw=Math.max(dw,Math.abs(u.omega-510))
   }
   return {amount,initial:u.initialEnergy,drift,v,y,j,dw}
  })
  check('最大机械能漂移',Math.max(...trials.map(t=>t.drift)),1e-10,'J')
  check('静态预弯不漂移',Math.max(...trials.map(t=>t.y)),1e-14,'m')
  check('平衡转子不激励弯曲',trials[0].v,0,'m')
  check('不平衡引起转速反馈缺失',Number(!trials.slice(1).every(x=>x.dw>1e-5&&x.v>1e-5)),0)
  check('最大非线性迭代次数',Math.max(...trials.map(t=>t.j)),8)
  return {trials}
 })
 experiment(8,'时间曲线 · 像素分组不丢孤峰和缺测段',check=>{
  const data=Float64Array.from({length:16001},(_,i)=>Math.sin(.13*i))
  data[2011]=12;data[15999]=-7;data.fill(NaN,9000,9009)
  const errors=[30,96,513,1288].map(w=>{
   const row=traceIndices(0,16000,w,i=>data[i])
   const lost=[0,2011,15999,16000].filter(k=>!row.includes(k))
   const gap=row.some(k=>k>=9000&&k<9009)
   return {w,points:row.length,lost:lost.length,gap,order:row.some((x,i)=>i>0&&x<=row[i-1])}
  })
  check('顺序、断线和关键点',errors.filter(x=>x.lost||!x.gap||x.order).length,0)
  return {errors}
 })
 experiment(8,'85 Hz 近共振传递函数 · 定常复幅、相位与时间收敛',check=>{
  const trials=[4000,8000,16000,32000].map(x=>transfer(x))
  const order=trials.slice(1).map((a,i)=>Math.log2(trials[i].relative/a.relative))
  check('与离散解析解最大相对差',Math.max(...trials.map(x=>x.relativeDiscrete)),1e-9)
  check('默认频率下幅值相对差',trials[2].relativeAmplitude,5e-4)
  check('默认频率下相位差',trials[2].phaseError,.006,'rad')
  check('复响应收敛阶偏离 2',Math.max(...order.map(x=>Math.abs(x-2))),.025)
  check('有耗外力能量残差',Math.max(...trials.map(x=>Math.abs(x.energyResidual))),1e-9,'J')
  return {trials,order}
 })
 experiment(8,'试重、机臂与表面应变 · 参数映射和空间收敛',check=>{
  const blank=buildSpin(.25,0,65e9,.02)
  const grids=[6,14,28,42].map(n=>{
   const a=buildSpin(.25,4e-6,65e9,.02,3,n)
   return {n,tubeMass:a.solver.spec.section.rho*a.solver.spec.section.area*.25,mass:a.mass,modes:a.solver.modes.map(x=>x.hz!)}
  })
  check('试重质量变化',Math.abs(grids[1].mass-blank.mass-4e-6/.078),1e-12,'kg')
  check('前两阶网格差',Math.max(...grids[1].modes.slice(0,2).map((f,i)=>relative(f,grids[3].modes[i]))),5e-5)
  check('第三阶网格差',relative(grids[1].modes[2],grids[3].modes[2]),.005)
  const bench=new SpinBench(parameters(spin),.001),s=bench.design.solver
  for(let i=0;i<2400;i++)bench.rig.before!(.001)
  const f=bench.field(),g=bench.rig.grid!
  validField(g,f)
  const z=f.scalars.stress
  check('两侧轴向应力反号',Math.abs(z[0]+z[10])+Math.abs(z[5]+z[15]),.001,'Pa')
  check('截面纤维合成峰值',relative(Math.hypot(z[0],z[5]),s.fiberStress),1e-6)
  check('拉压弹性关系',Math.max(...Array.from(z,(x,i)=>Math.abs(x-f.scalars.strain[i]*s.spec.section.E))),4,'Pa')
  check('表面网格与纹理坐标',Number(!gridVtk(g,f,2.4).includes('SCALARS strain double')||g.skin!.uv.length!==2*g.count),0)
  return {grids}
 })
 experiment(8,'振动传感器 · 抗混叠滤波器与量化',check=>{
  const captures=[124,310,900,1540].map(f=>{
   const fast=8000,p=new VibrationPickup(fast,1000,310,10,0)
   p.sample(0)
   let ss=0
   for(let i=1;i<=fast*4;i++){
    p.filter(10*Math.cos(2*Math.PI*f*i/fast))
    if(i%8===0)p.sample(i/fast)
    if(i>fast*2)ss+=p.filtered*p.filtered/(fast*2)
   }
   const theory=(1+(Math.tan(Math.PI*f/fast)/Math.tan(Math.PI*310/fast))**8)**(-.5)*Math.sqrt(50)
   const folded=Math.abs(f-1000*Math.round(f/1000))
   return {f,theory,filtered:Math.sqrt(ss),adc:p.rms,peak:p.peakHz,folded,arrivals:p.count}
  })
  check('四阶低通解析差值',Math.max(...captures.map(a=>Math.abs(a.theory-a.filtered))),1e-9,'m/s²')
  check('转换后幅值差',Math.max(...captures.map(a=>Math.abs(a.theory-a.adc))),10*9.80665/32767,'m/s²')
  check('混叠及通带频率偏差',Math.max(...captures.map(a=>Math.abs(a.folded-a.peak))),500/1024,'Hz')
  check('900 Hz 残余幅值比例',captures[2].adc/Math.sqrt(50),.015)
  return {captures}
 })
 experiment(8,'闭环调速、滑行与超量程 · 历史频谱和数据重演',check=>{
  const measured=spin.channels.find(c=>c.key==='measured')!
  const l=new Lab(spin,{range:8},2000)
  const frames:Trace[]=[]
  const mark=()=>frames.push({tick:l.w.tick,time:l.w.time,values:l.read()})
  mark()
  for(let i=0;i<9200;i++){l.step();mark()}
  const a=l.read(),t=spectrumAt(frames,9200,measured)!,ref=spectrumAt(frames,9200,measured,true)!
  const residual=Math.abs(a.balance)
  check('尚未收到完整窗口却输出峰值',Number(!!spectrumAt(frames,4097,measured)),0)
  check('实际 1 kHz 采样数',Math.abs(a.samples-4599),0)
  check('采样时刻对齐',Math.abs(t.time1-ref.time1)+Math.abs(t.time1-(Math.floor(a.samples/128)*128-1)/1000),1e-9,'s')
  check('回看不受未来样本影响',Math.abs(spectrumAt(frames,4220,measured)!.stats.rms-frames[4220].values.rms),1e-10)
  check('仪器读数与图谱',Math.abs(a.spectrum-t.stats.peak)+Math.abs(a.rms-t.stats.rms),1e-10)
  check('频率落点',Math.abs(a.spectrum-85),.5,'Hz')
  check('过载检测与幅值失真识别',Number(t.clips<100||ref.stats.rms<=2*t.stats.rms),0)
  check('转轴能量结算',residual,1e-8,'J')
  check('导出 513 个频率点',Math.abs(spectrumCSV([{name:'test',data:t}]).trim().split('\n').length-514),0)
  l.act('cutoff',1)
  for(let i=0;i<400;i++)l.step()
  const off=l.read()
  check('自由滑转时无电流',Math.abs(off.current),0,'A')
  check('转子按物理负载降速',Number(off.rpm>=a.rpm||off.rpm<=0),0)
  l.act('cutoff',0);l.act('rpm',3600)
  for(let i=0;i<700;i++)l.step()
  check('调速斜率',Math.abs(l.read().target-(5100-2700*.35)),1e-7,'rpm')
  for(let i=0;i<1000;i++)l.step()
  const end=l.read()
  check('调速恢复',Math.abs(end.rpm-3600),20,'rpm')
  check('全量状态配方重演不一致',Number(JSON.stringify(Lab.restore(spin,l.recipe()).frame())!==JSON.stringify(l.frame())),0)
  return {before:a,off,end,measured:t.stats,truth:ref.stats,clipCount:t.clips}
 })
}
