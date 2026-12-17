import {writeFileSync,readFileSync} from 'node:fs'
import type {testPack} from '../reference/energy.ts'
const rows:ReturnType<typeof testPack>[]=JSON.parse(readFileSync('reports/energy.json','utf8')).table
const call=(label:string)=>rows.find(x=>x.label===label)!
const f=(x:number|undefined|null,n=3)=>x!=null?x.toFixed(n):'—'
const t=(x:number)=>x<0?'—':f(x,4)
const lines=[
 '# 4S-33 供电与热场试验','','共 '+rows.length+' 次计算。运行 `node scripts/energy.ts`，再运行 `node scripts/energy-report.ts`。保留[输入和时序](energy.json)及两个工作台的重放配方。超过界面时长的试验只允许命令行重算。数值设计试验，未做整组实验标定。热场为 331 g 匀质化夹层，电荷以单片独立的可用容量定义。极耳故障和容量变化分别设定。','',
 '## 条件与输出','','[LiPo 回归论文](https://www.mdpi.com/2076-3417/10/22/8080) 的式 34 用 3.7 V 乘容量，图 13 则将横轴标为 Wh。默认按图轴代入每片 12.21 Wh，对照按额定 3.3 Ah 代入。两种解释给出约 2.80 或 8.03 mΩ，均另加极耳电阻和工况修正。报告单独对照这项输入歧义。其余假设见[模型说明](../PHYSICS_THEORY.md#四片串联电池与三维导热)。','',
 '限制指受电量、片压、热保护或电流上限影响而无法满足请求。取首次受限步的结束时刻。接地记录实际求解的首次正接触冲量时刻。未出现的事件记为 —。化学电能变化、RC 储能、端口电功、内部蓄热、已排热和待处理热源一起结算。残差仅涵盖电池，不含飞行器机械能。','',
 '| 工况 | 时长 s | 首限 s | 触地 s | 最高 °C | 最低片压 V | 剩余均值 % | 电能 Wh | 发热 J | 能量残差峰值 J |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for(const a of rows)lines.push('| '+[a.label,f(a.elapsed,2),t(a.restricted),t(a.contact),f(a.peak),f(a.minV,5),f(a.remaining,2),f(a.Wh),f(a.heat,1),a.balance.toExponential(2)].join(' | ')+' |')
const wh=call('耗尽试验 · Wh 读法'),ah=call('耗尽试验 · Ah 读法'),depleted=call('耗尽试验 · 2 号剩 63%')
const ref=call('接触高阻 · 4 倍网格 · 1 Hz')
const time=call('接触高阻 · 1 倍网格 · 8 Hz')
const high=call('弱片 · 960 Hz')
const steady=call('额定供电'),uncorrected=call('自由悬停 · 关闭地效前馈')
lines.push('','## 长时悬停','','从平均 85% 初始电量启动，采用 240 Hz 刚体和供电步。到首次接地后再计算 1 s，最长 1,500 s。积分过程无预设失电时刻或轨迹。以两种内阻读法得到首限时刻 '+t(wh.restricted)+' s、'+t(ah.restricted)+' s，差 '+f(ah.restricted-wh.restricted)+' s。2 号片可用容量为 63% 时首限时刻 '+t(depleted.restricted)+' s，届时其他片可能仍有剩余电量。','',
 '未受限期间的离地悬停高度 RMSE，启用或关闭基于导航结果的地面效应前馈时，24 s 窗口分别为 '+f(steady.flight!.altitudeRMSE!*1000)+' 和 '+f(uncorrected.flight!.altitudeRMSE!*1000)+' mm。前馈和环境使用同一地面模型，不能据此推断实物性能。','',
 '## 时间与网格敏感性','','接触高阻 72 s 算例。空间加密时保持 1 Hz，最大网格作比较基准。时间加密时保持原空间网格，以 8 Hz 为基准。各网格均精确覆盖相同总极耳面积。热点为体心温度离散最大值，随网格改变取样点。传感器的可用采样时刻也受步长限制。','',
 '| 设计 | 体元 | 峰温 °C | 与对照峰差 K | 净电能差 Wh | 单步 ms |','|---|---:|---:|---:|---:|---:|')
for(const a of rows.filter(a=>a.label.startsWith('接触高阻 · '))){
 const other=a.hz===1?ref:time
 lines.push('| '+[a.label,384*a.recipe.values.resolution**3,f(a.peak,5),f(a.peak-other.peak,5),f(a.Wh-other.Wh,6),f(a.ms/a.steps)].join(' | ')+' |')
}
const coarse=call('接触高阻 · 1 倍网格 · 1 Hz')
lines.push('','原网格 1 Hz 相对 8 Hz 峰温差 '+f(coarse.peak-time.peak,5)+' K。弱片耗尽后触地时刻以 960 Hz 为对照。','',
 '| Hz | 首限 s | 触地 s | 触地时差 ms |','|---:|---:|---:|---:|')
for(const a of [call('2 号电量偏低'),call('弱片 · 480 Hz'),high])lines.push('| '+[a.hz,t(a.restricted),t(a.contact),f(1000*(a.contact-high.contact),4)].join(' | ')+' |')
lines.push('','电源保护逻辑与负载工况均供敏感性研究。电量截止采用单片下界，电压限值用于保守预测。热保护只接受滞后的极耳温度读数。飞控电子负载有优先权，供电不足时电调增益归零。没有模拟处理器重启、实际 BMS 固件、电池滥用、故障电弧或热失控。仿真阈值不用于设定真实设备保护参数。热传导算例与[独立仪器对照](pouch.md)属于不同电芯。')
const before: {source:string;checks:{peak:number;probe:number;restricted:number}[]}=JSON.parse(readFileSync('data/energy-center.json','utf8'))
lines.push('','## 测点定位修正','','[旧版回算](../data/energy-center.json)可在 '+before.source+' 版运行相同的 72 s 工况重现。当时直接使用极耳覆盖范围内、最靠近接触面的体心层。体心到安装面的距离随网格细化改变，影响限流逻辑。现采用上表面半体元的实际热流重建单片侧温度，在相同的极耳面积上求平均。内部峰温是另一项指标。','',
 '| 加密倍率 | 原末读数 °C | 新末读数 °C | 原首限 s | 新首限 s | 原峰温 °C | 新峰温 °C |',
 '|---|---:|---:|---:|---:|---:|---:|')
for(let j=0;j<before.checks.length;j++){
 const was=before.checks[j],now=call('接触高阻 · '+(j+1)+' 倍网格 · 1 Hz')
 lines.push('| '+[j+1,f(was.probe,1),f(now.log.at(-1)!.probeT,1),t(was.restricted),t(now.restricted),f(was.peak),f(now.peak)].join(' | ')+' |')
}
lines.push('','默认 24 × 16 × 8 网格与 48 × 32 × 16 网格的离散峰值仍相差 '+f(Math.abs(ref.peak-call('接触高阻 · 2 倍网格 · 1 Hz').peak))+' K。热源边界与不同网格的对齐方式有变化，误差未必单调。测点信号与内部峰温的差异来自几何位置、有限面积、量化及延迟。')
writeFileSync('reports/energy.md',lines.join('\n')+'\n')
