import {writeFileSync} from 'node:fs'
import {modalTrial,compareResponse,ringdown,observed,curve} from '../reference/absorber.ts'
import {errorStats} from '../tests/harness.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {Lab} from '../src/experiments/lab.ts'
import {absorber} from '../src/experiments/absorber.ts'

const reference=compareResponse(),plain=modalTrial(false),frozen=modalTrial(true)
const unsplit=errorStats(frozen.target.map(()=>plain.hz[0]),frozen.target)
const sensitivity=[
 ...[0,30,50,60,80,90,120,150].map(x=>modalTrial(true,x)),
 ...[0,80].flatMap(x=>[100,50,20,10].map(k=>modalTrial(true,x,k))),
 ...[180,195,205,215,225].map(E=>modalTrial(true,0,0,E)),
 ...[210,230,240].map(arm=>modalTrial(true,0,0,210,arm))
]
const conv=[6,12,18,24].map(n=>modalTrial(true,0,0,210,250,n))
const decay=ringdown(),rates=[480,960,1920,3840].map(fs=>ringdown(fs))
const frf=[curve(false),curve(true),curve(true,80)]
const scenarios=conditions.absorber.map(([name,input])=>{
 const start=performance.now(),lab=new Lab(absorber,input),init=performance.now()-start
 let tip=0,end=0,max=0,limit=false
 const t0=performance.now()
 for(let i=1;i<=2880;i++){
  lab.step()
  const a=lab.read()
  max=Math.max(max,Math.abs(a.energyBalance))
  limit||=!!a.invalid
  if(i>2400){tip+=a.dynamic**2/480;end+=a.absorber**2/480}
 }
 return {name,input:lab.initial,init,ms:performance.now()-t0,tipRMS:Math.sqrt(tip),weightRMS:Math.sqrt(end),residual:max,limit,values:lab.read()}
})
const verified=frozen.percent.every(x=>Math.abs(x)<=5)
const output={observed,plain,frozen,verified,unsplit,reference,sensitivity,conv,decay,rates,frf,scenarios}
writeFileSync('reports/absorber.json',JSON.stringify(output)+'\n')
const max=(a:number[])=>Math.max(...a).toExponential(3)
const f=(x:number)=>x.toFixed(4),pair=(a:number[])=>a.map(f).join(' / ')
const report=[
 '# T-380 双臂吸振器 · 计算验证和台架对照','',
 '**双峰实测对照'+(verified?'达到':'未达到')+'预定 5% 目标。** 参见[预测与提取协议](../reference/ABSORBER_PROTOCOL.md)和[重算原始数据](absorber.json)。测量源为 [Özer 等 2015 年实验的图 6、图 8](https://doi.org/10.1155/2015/154892)。CC BY。提取图线数据后重新缩放、读峰和估算包络。原图为电压测量，未作为绝对位移使用。','',
 '## 固定预测','',
 '先记录双峰预测，提交 8500459。之后从论文矢量绘图路径提取峰位，按 5 s 采集期的 0.2 Hz 对齐。原图网格刻度拟合的最大横轴偏差约 '+f(observed.twin.rulerMaxErrorHz)+' Hz，频率箱宽是更主要的分辨率限制。图 6 中的单峰近似值在计算前已知。','',
 '| 试验 | 图线坐标 Hz | 比较基准 Hz | 引擎 Hz | 差 Hz | 差 % |',
 '|---|---:|---:|---:|---:|---:|',
 ...[plain,frozen].flatMap(row=>row.hz.map((x,j)=>'| '+[row.twin?'双臂 · '+(j+1):'单梁',f((row.twin?observed.twin:observed.primary).tracedHz[j]),row.target[j].toFixed(1),f(x),f(row.diff[j]),f(row.percent[j])].join(' | ')+' |')),
 '',
 '双峰 MAE '+f(frozen.metrics.mae)+' Hz，RMSE '+f(frozen.metrics.rmse)+' Hz，最大绝对差 '+f(frozen.metrics.max)+' Hz，峰距偏大 '+f(frozen.widthError!)+' Hz。把两个峰都预测成单梁频率，RMSE 为 '+f(unsplit.rmse)+' Hz。只有两个峰，没有足够样本作统计泛化。','',
 '## 数值验证','',
 '独立 Python 路径按端点插值条件构造多项式并做 4 点 Gauss 积分，显式装配两条独立横臂。SciPy 计算广义特征值，按主梁端部参与度剔除反对称模式。另解静力和 8 Hz 复数线性方程。引擎通过对称性消元，采用解析一致质量、块逆迭代、复动态刚度和 Newmark。比较 '+reference.length+' 个网格、配重与支点组合。','',
 '| 比较项 | 最大误差 |','|---|---:|',
 '| 前两阶频率相对差 | '+max(reference.map(x=>x.frequencyError))+' |',
 '| 静挠度差 m | '+max(reference.map(x=>x.staticError))+' |',
 '| 复响应相对差 | '+max(reference.map(x=>x.dynamicError))+' |',
 '| 动态线性系统相对残差 | '+max(reference.map(x=>x.residual))+' |',
 '',
 '| 每跨单元数 | 两阶频率 Hz | 最大特征残差 |','|---:|---:|---:|',
 ...conv.map(t=>'| '+[t.n,pair(t.hz),t.residual.toExponential(2)].join(' | ')+' |'),
 '',
 '## 单梁记录的时间外推','',
 '图 6(a) 中每 1/8 s 取一次电压极差的一半，前 16 段拟合包络的起幅与衰减率，所得阻尼比约 '+f(observed.ringdown.estimatedDamping*100)+'%。引擎释放端部静力形状，以初始挠度归一后乘拟合起幅。后 24 段的包络 MAE 为 '+f(decay.holdout.mae*1000)+' mV，RMSE 为 '+f(decay.holdout.rmse*1000)+' mV，最大差 '+f(decay.holdout.max*1000)+' mV。若延续第 16 段的值，RMSE '+f(decay.constant.rmse*1000)+' mV。相同试件同次记录的时间外推，不能确认绝对加速度或其他材料阻尼。','',
 '| 机械步 Hz | 留出 RMSE mV | 机械能残差 J |','|---:|---:|---:|',
 ...rates.map(t=>'| '+[t.fs,f(t.holdout.rmse*1000),t.residual.toExponential(2)].join(' | ')+' |'),
 '',
 '## 后验敏感性','',
 '连接位置和夹持刚度没有可追溯实测值。下表为一次一项或指定组合的探索，未替换固定预测。图 11(c) 为作者数值模型示意，显示接头可能内移。侧臂相对于主梁的偏置与图 1 的对称简图也有差别。不能按图 11 认定实体几何。','',
 '| 向内 mm | 接头 kN/m | E GPa | 配重臂长 mm | 峰 Hz | 误差 % | RMSE Hz |','|---:|---:|---:|---:|---:|---:|---:|',
 ...sensitivity.map(t=>'| '+[t.inset,t.k||'刚接',t.E,t.arm,pair(t.hz),pair(t.percent),f(t.metrics.rmse)].join(' | ')+' |'),
 '',
 '频率随位置、质量、局部连接柔度和有效刚度共同变化。靠两条频率无法独立识别这些参数。需要量取夹持边缘到接头及配重中心距离、端部转动惯量，复测含相位的多测点频响。','',
 '## 交互场景复算','',
 '主梁集中质量包括简化的加载设施。对照工况以外载力代替特定电机偏心激励。每例 12 s，刚度矩阵不随位移改变。幅值与频率作用于力源，初始挠度通过受预载后的自由释放给出。均方根取最后两秒，此时可能仍有暂态。计时包含积分和标量输出，未含三维场采样与渲染。','',
 '| 工况 | 主梁端 RMS mm | 配重 RMS mm | 主梁峰 mm | 能量残差 J | 耗时 ms | 越界 |',
 '|---|---:|---:|---:|---:|---:|---:|',
 ...scenarios.map(x=>'| '+[x.name,f(x.tipRMS),x.input.twin?f(x.weightRMS):'—',f(x.values.peak),x.residual.toExponential(2),x.ms.toFixed(1),x.limit?'是':'—'].join(' | ')+' |'),
 '',
 '复现方式见[协议](../reference/ABSORBER_PROTOCOL.md)。各频率的直接复解收在 JSON 的 frf。测量和计算的幅度标尺不同，不比较二者绝对大小。'
]
writeFileSync('reports/absorber.md',report.join('\n')+'\n')
console.log(frozen.metrics,verified,decay.holdout)
