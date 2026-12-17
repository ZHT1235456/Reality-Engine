import {writeFileSync} from 'node:fs'
import {compareWelch,thrustTransfer} from '../reference/propulsion.ts'
const thrust=thrustTransfer(),signals=compareWelch(),ss=thrust.summary
writeFileSync('reports/propulsion.json',JSON.stringify({thrust,signals})+'\n')
const f=(n:number)=>n.toFixed(4)
const lines=['# 动力台架观测与计算对照','','[原始归档](https://doi.org/10.5281/zenodo.24144742)由 M. S. Albaraj、S. Ahmed 和 S. S. A. Ali 以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 提供。已将 gf 转换为 N，并对振动原始电压计算分段功率谱。[事先固定的比较方法](../reference/PROPULSION_PROTOCOL.md)及[逐点统计](propulsion.json)。运行 `python reference/propulsion.py` 后运行 `node scripts/propulsion.ts`。','',
 '## 静推力迁移','','将同一油门下的健康参考推力乘等效比例。开发组仅 R1。推力观测独立于频谱计算。不尝试建立跨时段因果关系。偏差为预测减实测。','',
 '| 评估 | n | MAE / N | RMSE / N | 最大差 / N | MAPE / % | 偏差 / N |','|---|---:|---:|---:|---:|---:|---:|']
for(const [name,r] of Object.entries({'R1 拟合':ss.pilot,'R2 至 R5 整组外推':ss.held,'同 40 点直接用 REF':ss.sameReference,'每件 40%、80% 校准后的留点':ss.sparse,'同 24 点直接用 REF':ss.partialReference}))
 lines.push('| '+[name,r.n,...[r.mae,r.rmse,r.max,r.mape,r.bias].map(f)].join(' | ')+' |')
lines.push('','| 试验与配置 | R1 比例 | 整组 RMSE / N | 未修正 RMSE / N | 同件比例 | 三点 RMSE / N | 未修正 RMSE / N |','|---|---:|---:|---:|---:|---:|---:|')
for(const r of thrust.settings)lines.push('| '+[r.curve,...[r.ratio,r.held.rmse,r.heldReference.rmse,r.localGain,r.partial.rmse,r.partialReference.rmse].map(f)].join(' | ')+' |')
const n=thrust.settings.filter(x=>x.held.rmse<x.heldReference.rmse).length
lines.push('','整组外推有 '+n+' / 8 条曲线优于直接使用健康参考。观测共享同一 REF，试验配置和运行负荷不同，不能将各点视作独立同分布。稀疏校准与整组外推的计分点不同。只考察等效输出变化，未分解轴承摩擦、叶片变化和绕组效应。','',
 '## 加速度计电压频谱','','共有 '+signals.sourceSamples.toLocaleString('en-US')+' 个原始采样值，各 25 秒块分别使用 '+signals.nfft+' 点 Hann 窗。读取所有质量标记，不插值跨越时间缺口。谱峰与均方根均限于 20 至 480 Hz。各行范围按该试验所有片段的最小和最大值给出。','',
 '| 试验 | 片段 | 带标记片段 | 主峰范围 Hz | 带内 RMS 范围 V |','|---|---:|---:|---|---|')
for(const g of signals.groups)lines.push('| '+[g.run,g.n,g.flagged,g.peak.map(f).join(' 至 '),g.rms.map(f).join(' 至 ')].join(' | ')+' |')
lines.push('','引擎与 SciPy 比较 '+signals.referenceBins+' 个频率箱，功率谱密度最大绝对差为 '+signals.psdError.toExponential(4)+' V²/Hz，RMSE '+signals.psdRMSE.toExponential(4)+' V²/Hz，谱峰频率最大差 '+signals.peakError+' Hz，带内 RMS 最大差 '+signals.rmsError.toExponential(4)+' V。该项只检查信号处理。未验证电机转速、结构振动传递率或加速度绝对标定。','',
 '任何分析都保留间歇采样、单一健康参考、无真实故障终点、传感器校准不明等限制。Q-470 没有使用这批记录替代其桨叶静推力表。')
writeFileSync('reports/propulsion.md',lines.join('\n')+'\n')
console.log(lines.slice(9,14),signals.psdError,signals.peakError,signals.rmsError)
if(signals.psdError>1e-12||signals.peakError!==0||signals.rmsError>1e-10)throw Error('Unexpected spectrum discrepancy')
