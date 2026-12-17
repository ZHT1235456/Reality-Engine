import {writeFileSync} from 'node:fs'
import {parameters,type Values} from '../src/experiments/lab.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {SpinBench,spin} from '../src/experiments/spin.ts'
import {transfer} from '../reference/rotor.ts'
import {buildSpin} from '../src/models/spin.ts'

const jobs:[string,Values][]=[...conditions.spin]
for(const offset of [1,4,8])for(const rpm of [2400,3600,4200,4650,4900,5000,5060,5100,5140,5200,5350,5550,6000,6400])jobs.push(['调速 · '+offset+' g·mm · '+rpm+' rpm',{rpm,offset}])
for(const internal of [8000,16000,32000])for(const modes of [1,2,3,4])jobs.push(['分辨率 · '+internal+' Hz · '+modes+' 阶',{internal,modes}])
const results=jobs.map(([name,input],id)=>{
 const p=parameters(spin,input),start=performance.now(),b=new SpinBench(p,.001)
 const initMs=performance.now()-start
 let z=0,zz=0,rpm=0,balance=0,slope=0,vrms=0,stressPeak=0,tPeak=0
 const t0=performance.now()
 for(let j=1;j<=8000;j++){
  b.rig.before!(.001)
  const r=b.values()
  if(j>6000){z+=r.tipZ/2000;zz+=r.tipZ**2/2000;rpm+=r.rpm/2000;vrms+=r.signal**2/2000}
  if(r.maxStress>stressPeak){stressPeak=r.maxStress;tPeak=j/1000}
  slope=Math.max(slope,r.slopeMax);balance=Math.max(balance,Math.abs(r.balance))
 }
 const ms=performance.now()-t0
 const final=b.values()
 console.log(id,name,'t',ms.toFixed(1),'peak',b.peak.toFixed(5),'RMS',final.rms.toFixed(2))
 return {id,name,input:p,initMs,ms,rpm,zMean:z,zRms:Math.sqrt(zz),zAC:Math.sqrt(Math.max(0,zz-z*z)),accelRMS:Math.sqrt(vrms),balance,slope,tPeak,final}
})
const harmonic=[4000,8000,16000,32000].map(x=>transfer(x))
const meshes=[6,10,14,22,28,42,56].map(n=>{
 const d=buildSpin(.25,4e-6,65e9,.02,3,n)
 return {n,hz:d.solver.modes.map(m=>m.hz!),mass:d.mass}
})
writeFileSync('reports/spin.json',JSON.stringify({harmonic,meshes,results})+'\n')

const max=(a:number[])=>Math.max(...a)
const ms=results.map(x=>x.ms).sort((a,b)=>a-b)
const lines=[
 '# 弹性臂与不平衡转子',
 '',
 '以 `node scripts/spin.ts` 运行 '+results.length+' 次 8 s 台架计算，另做受迫响应、空间收敛检查。详见[原始结果](spin.json)和[模型公式](../PHYSICS_THEORY.md#转子台架)。以 SI 计算，表内按列换算。主梁有效模量、阻尼和端部装配为设计参数，尚无同件实验标定。',
 '',
 '## 数值先验',
 '',
 '在不加试重、无电机力矩的支承模型上，端点施加 85 Hz、1 N 的余弦横力。用第 4 秒末的整周期相干解调量检查幅值与相角。连续解和含中点频率扭曲的离散解均独立求取。前者评价时间离散误差，后者检查代码是否实现预期方程。',
 '',
 '| 积分 Hz | 峰幅 mm | 幅值误差 % | 相位差 ° | 复频响相对差 % | 离散解相对差 |',
 '|---:|---:|---:|---:|---:|---:|',
 ...harmonic.map(t=>'| '+[t.fs,(1e3*t.amplitude).toFixed(6),(100*t.relativeAmplitude).toFixed(6),(180/Math.PI*t.phaseError).toFixed(5),(100*t.relative).toFixed(6),t.relativeDiscrete.toExponential(2)].join(' | ')+' |'),
 '',
 '推荐台架机械步 16 kHz，记录与传感器均为 1 kHz。提高输出率时传感器仍按 1 kHz 采样。低于 16 kHz 时应注意近共振区相位偏差。这里的收敛阶只适用于该光滑周期载荷，不能外推到调速限幅过程。',
 '',
 '| 单元 | 一阶 Hz | 二阶 Hz | 三阶 Hz |',
 '|---:|---:|---:|---:|',
 ...meshes.map(m=>'| '+[m.n,...m.hz.map(x=>x.toFixed(6))].join(' | ')+' |'),
 '',
 '## 电机耦合试验',
 '',
 '控制目标沿斜坡改变，转速由角动量更新。下列平均转速和横移交流有效值统计 6 ～ 8 s 的 2,000 个输出点。最大横移取完整机械子步的绝对峰值。应力为管根外纤维值。仪表值来自最后一个完整 2,048 点窗口内 20 ～ 480 Hz 的积分。削顶为全程累计。仪表频率表示最大谱线位置，平衡组也会有噪声峰。表内越界标记代表超过小挠度筛查线，不作强度预测。',
 '',
 '| 工况 | 平均 rpm | 横移 AC mm | 峰横移 mm | 峰应力 MPa | 仪表 RMS m/s² | 峰 Hz | 削顶 | 越界 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...results.map(x=>{
  const a=x.final
  return '| '+[x.name,x.rpm.toFixed(2),x.zAC.toFixed(6),a.amplitude.toFixed(5),a.maxStress.toFixed(4),a.rms.toFixed(4),a.spectrum.toFixed(3),a.clips,a.invalid?'是':'—'].join(' | ')+' |'
 }),
 '',
 '最大机械能残差 '+max(results.map(x=>x.balance)).toExponential(3)+' J。仅结算台架模态机械能、转子动能、力矩功、气动功及结构耗散。固定夹具无位移。电源模型中的损耗不参加机械子系统残差。',
 '',
 '本机 Node '+process.version+' 单进程，8 s 算例实耗中位 '+ms[Math.floor(ms.length/2)].toFixed(1)+' ms，P95 '+ms[Math.ceil(ms.length*.95)-1].toFixed(1)+' ms。含转子、梁、控制、传感和 1 kHz 标量读数，混合 8 ～ 32 kHz 机械子步，不含构建、场采样、渲染、序列化或磁盘。',
 '',
 '[另一款桨叶的公开台架数据](propulsion.md)只检查信号处理与推力外推，不能作为本机臂加速度、应变或结构失效的验证。'
]
writeFileSync('reports/spin.md',lines.join('\n')+'\n')
