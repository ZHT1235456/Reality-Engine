import {experiment} from './harness.ts'
import {FourierPlan} from '../src/math/fft.ts'
import {band,Welch} from '../src/sensors/spectrum.ts'
import {thrustTransfer} from '../reference/propulsion.ts'
export function testSpectra(){
 experiment(8,'复变换与单边振动频谱 · Parseval 和分段边界',check=>{
  const n=4096,fs=1024
  const r=Float64Array.from({length:n},(_,i)=>Math.sin(.31*i))
  const k=r.map((x,i)=>x+.2*Math.cos(i*.62))
  const p=new FourierPlan(n),a=r.slice(),b=k.slice()
  p.line(a,b,0,1,true);p.line(a,b)
  check('复数往返',Math.max(...r.map((x,i)=>Math.hypot(x-a[i]/n,k[i]-b[i]/n))),1e-13)
  const wave=Float64Array.from({length:25000},(_,i)=>3+4*Math.sin(2*Math.PI*i*67/fs)+2*Math.cos(2*Math.PI*i*147/fs))
  const s=new Welch(fs,n).append(wave).append(wave.map(x=>x-150)).read()
  const stats=band(s,20,480)
  check('分段拼接不生成额外窗口',Math.abs(s.windows-22),0)
  check('离散主谱线',Math.abs(stats.peak-67),0,'Hz')
  check('时频域有效值',Math.abs(stats.rms-Math.sqrt(10)),1e-11)
  const z=new Welch(fs,n).append(wave.map((_,i)=>i%2?1:-1))
  check('Nyquist 箱仅一次',Math.abs(band(z.read()).rms-1),1e-12)
  check('恒值偏置消除',band(z.reset().append(wave.fill(123)).read()).rms,1e-10)
  return {windows:s.windows,...stats}
 })
 experiment(8,'9450 静推力对照 · 分组隔离和误差复算',check=>{
  const r=thrustTransfer()
  check('开发与留出交叠',r.held.filter(s=>s.curve.startsWith('R1')).length,0)
  check('跨组留出数量',Math.abs(r.held.length-40),0)
  check('局部校准与计分交叠',r.local.filter(s=>s.pct===40||s.pct===80).length,0)
  check('稀疏校准计分数量',Math.abs(r.local.length-24),0)
  check('健康参考复用的唯一曲线数',Math.abs(Object.keys(r.curves).filter(k=>k.startsWith('REF/')).length-1),0)
  check('同配置外推采用同一比例',Math.max(...r.held.map(a=>Math.abs(a.ratio-r.pilot.find(p=>p.curve.split('/')[1]===a.curve.split('/')[1])!.ratio))),0)
  return r.summary
 })
}
